import crypto from 'node:crypto';
import { performance } from 'node:perf_hooks';
import {
  APPROVED_ENTITY,
  AVAILABLE_HISTORY,
  CONNECTOR_NAME,
  CONNECTOR_VERSION,
  FIELD_DEFINITIONS,
  MAPPING_TEMPLATE_COLUMNS,
  MAX_PAGE_SIZE,
  MONETARY_SEMANTICS,
  PAGINATION_SEMANTICS,
  SCHEMA_VERSION,
  SNAPSHOT_STRATEGY,
  SOURCE_INFO,
  STATUS_SEMANTICS,
  TOOL_NAMES,
  TZ_NOTE,
  WARNINGS_CHANGES,
  WARNINGS_CONTRACTS,
  WARNINGS_CUSTOMERS,
  WARNINGS_DEALS,
  WARNINGS_IMPLEMENTATIONS,
  WARNINGS_MAPPING,
  WARNINGS_METADATA_DEGRADED
} from './constants.js';
import { summarizeFilterScope } from './audit.js';
import { encodeCursor } from './cursor.js';
import { ConnectorError, delay, isAutoRetryable, mapSourceError, publicErrorEnvelope, withTimeout } from './errors.js';
import { mapMappingRow } from './mappers.js';
import {
  emptyInputSchema,
  exportMappingInputSchema,
  getContractInputSchema,
  getCustomerInputSchema,
  getDealInputSchema,
  getImplementationInputSchema,
  normalizeChangeFilters,
  normalizeContractFilters,
  normalizeCustomerFilters,
  normalizeDealFilters,
  normalizeImplementationFilters,
  normalizeMappingFilters,
  parseContactRecordId,
  parseContractRecordId,
  parseDealPipelineId,
  parseImplementationServiceId,
  parseInput
} from './validation.js';

const SUPPORTED_FILTERS = Object.freeze({
  [TOOL_NAMES.LIST_CUSTOMERS]: ['search', 'acct_no', 'status', 'group', 'updated_since', 'updated_before', 'limit', 'cursor'],
  [TOOL_NAMES.GET_CUSTOMER]: ['customer_id'],
  [TOOL_NAMES.LIST_CONTRACTS]: ['search', 'acct_no', 'customer_id', 'customer_status', 'renewal_status', 'mtn_end_month', 'updated_since', 'updated_before', 'limit', 'cursor'],
  [TOOL_NAMES.GET_CONTRACT]: ['contract_id'],
  [TOOL_NAMES.LIST_DEALS]: ['stage', 'customer_id', 'updated_since', 'updated_before', 'limit', 'cursor'],
  [TOOL_NAMES.GET_DEAL]: ['deal_id'],
  [TOOL_NAMES.LIST_IMPLEMENTATIONS]: ['status', 'service_type', 'customer_id', 'updated_since', 'updated_before', 'limit', 'cursor'],
  [TOOL_NAMES.GET_IMPLEMENTATION]: ['implementation_id'],
  [TOOL_NAMES.LIST_CHANGES]: ['action', 'customer_id', 'occurred_since', 'occurred_before', 'limit', 'cursor'],
  [TOOL_NAMES.EXPORT_MAPPING_TEMPLATE]: ['search', 'acct_no', 'status', 'group', 'updated_since', 'updated_before', 'limit', 'cursor']
});

const TOOL_CAPABILITIES = Object.freeze([
  { tool: TOOL_NAMES.METADATA, kind: 'metadata', read_only: true, paginated: false, supports_date_filter: false, supports_updated_since: false, filters: [], returns: 'Connector/schema metadata, field definitions, semantics, freshness and capabilities.' },
  { tool: TOOL_NAMES.HEALTH, kind: 'health', read_only: true, paginated: false, supports_date_filter: false, supports_updated_since: false, filters: [], returns: 'Secret-free health and read-only verification status.' },
  { tool: TOOL_NAMES.LIST_CUSTOMERS, kind: 'list', read_only: true, paginated: true, supports_date_filter: true, supports_updated_since: true, filters: SUPPORTED_FILTERS[TOOL_NAMES.LIST_CUSTOMERS], returns: 'Customers projected from approved contacts rows.' },
  { tool: TOOL_NAMES.GET_CUSTOMER, kind: 'get', read_only: true, paginated: false, supports_date_filter: false, supports_updated_since: false, filters: SUPPORTED_FILTERS[TOOL_NAMES.GET_CUSTOMER], returns: 'One customer by logical ID contact:<record_id>.' },
  { tool: TOOL_NAMES.LIST_CONTRACTS, kind: 'list', read_only: true, paginated: true, supports_date_filter: true, supports_updated_since: true, filters: SUPPORTED_FILTERS[TOOL_NAMES.LIST_CONTRACTS], returns: 'Contracts projected from approved customer rows.' },
  { tool: TOOL_NAMES.GET_CONTRACT, kind: 'get', read_only: true, paginated: false, supports_date_filter: false, supports_updated_since: false, filters: SUPPORTED_FILTERS[TOOL_NAMES.GET_CONTRACT], returns: 'One contract projection by contract:contact:<record_id>.' },
  { tool: TOOL_NAMES.LIST_DEALS, kind: 'list', read_only: true, paginated: true, supports_date_filter: true, supports_updated_since: true, filters: SUPPORTED_FILTERS[TOOL_NAMES.LIST_DEALS], returns: 'Deals from the latest pipeline_stages row per customer.' },
  { tool: TOOL_NAMES.GET_DEAL, kind: 'get', read_only: true, paginated: false, supports_date_filter: false, supports_updated_since: false, filters: SUPPORTED_FILTERS[TOOL_NAMES.GET_DEAL], returns: 'One deal by deal:<pipeline_id>.' },
  { tool: TOOL_NAMES.LIST_IMPLEMENTATIONS, kind: 'list', read_only: true, paginated: true, supports_date_filter: true, supports_updated_since: true, filters: SUPPORTED_FILTERS[TOOL_NAMES.LIST_IMPLEMENTATIONS], returns: 'MTN service-tracking records used as the implementation projection.' },
  { tool: TOOL_NAMES.GET_IMPLEMENTATION, kind: 'get', read_only: true, paginated: false, supports_date_filter: false, supports_updated_since: false, filters: SUPPORTED_FILTERS[TOOL_NAMES.GET_IMPLEMENTATION], returns: 'One MTN service-tracking record by mtn-service:<service_id>.' },
  { tool: TOOL_NAMES.LIST_CHANGES, kind: 'list', read_only: true, paginated: true, supports_date_filter: true, supports_updated_since: false, filters: SUPPORTED_FILTERS[TOOL_NAMES.LIST_CHANGES], returns: 'Audit metadata events; changed field names only, no payload values.' },
  { tool: TOOL_NAMES.EXPORT_MAPPING_TEMPLATE, kind: 'list', read_only: true, paginated: true, supports_date_filter: true, supports_updated_since: true, filters: SUPPORTED_FILTERS[TOOL_NAMES.EXPORT_MAPPING_TEMPLATE], returns: 'Unresolved customer worksheet for manual Xero mapping.' }
]);

/**
 * Bounded concurrency gate. Excess callers wait in a bounded queue; when the
 * queue is full the call fails fast with a structured RATE_LIMITED error.
 */
export class ConcurrencyGate {
  constructor({ maxConcurrency, maxQueue }) {
    this.maxConcurrency = maxConcurrency;
    this.maxQueue = maxQueue;
    this.active = 0;
    this.queue = [];
  }

  run(fn) {
    if (this.active < this.maxConcurrency) {
      this.active += 1;
      return this._execute(fn);
    }
    if (this.queue.length >= this.maxQueue) {
      return Promise.reject(
        new ConnectorError('RATE_LIMITED', 'Connector concurrency limit reached; retry later.', { retryable: true })
      );
    }
    return new Promise((resolve, reject) => {
      this.queue.push({ fn, resolve, reject });
    });
  }

  async _execute(fn) {
    try {
      return await fn();
    } finally {
      const next = this.queue.shift();
      if (next) {
        // Hand the active slot straight to the next waiter.
        this._execute(next.fn).then(next.resolve, next.reject);
      } else {
        this.active -= 1;
      }
    }
  }
}

export class CrmService {
  constructor({
    repository,
    config,
    audit,
    gate = null,
    now = () => new Date(),
    newRequestId = () => crypto.randomUUID()
  }) {
    if (!repository) throw new ConnectorError('CONFIG_ERROR', 'A source repository is required.');
    if (!config) throw new ConnectorError('CONFIG_ERROR', 'Connector configuration is required.');
    this.repository = repository;
    this.config = config;
    this.audit = audit ?? { log() {} };
    this.gate =
      gate ??
      new ConcurrencyGate({
        maxConcurrency: config.maxConcurrency ?? 2,
        maxQueue: config.maxQueue ?? 10
      });
    this.now = now;
    this.newRequestId = newRequestId;
  }

  async close() {
    if (this.repository && typeof this.repository.close === 'function') {
      await this.repository.close();
    }
  }

  /**
   * Execute one tool call. Never throws: returns either {ok:true,result} or
   * {ok:false,error} with a structured, secret-free error envelope.
   */
  async callTool(toolName, args = {}) {
    const requestId = this.newRequestId();
    const retrievedAt = this.now().toISOString();
    const started = performance.now();
    const filterScope = summarizeFilterScope(args);
    const handler = this._resolveHandler(toolName);

    // The outer guard sits above the per-attempt source probe/query timeouts
    // (two bounded attempts plus retry delay) so inner timeouts resolve to
    // structured degraded/error results instead of racing the outer timer.
    const queryTimeoutMs = this.config.queryTimeoutMs ?? 15000;
    const retryDelayMs = this.config.retryDelayMs ?? 150;
    const guardTimeoutMs = queryTimeoutMs * 2 + retryDelayMs + Math.max(250, retryDelayMs);
    const attemptOnce = () =>
      this.gate.run(() =>
        withTimeout(
          Promise.resolve().then(() => handler.call(this, args, requestId, retrievedAt)),
          guardTimeoutMs
        )
      );

    try {
      if (!handler) throw new ConnectorError('INVALID_FILTER', 'Unknown tool.');
      let result;
      let lastError = null;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          result = await attemptOnce();
          lastError = null;
          break;
        } catch (err) {
          const mapped = mapSourceError(err);
          lastError = mapped;
          if (attempt === 0 && isAutoRetryable(mapped)) {
            await delay(this.config.retryDelayMs ?? 150);
            continue;
          }
          break;
        }
      }
      if (lastError) throw lastError;
      this.audit.log({
        request_id: requestId,
        tool: toolName,
        filter_scope: filterScope,
        outcome: 'success',
        error_code: null,
        duration_ms: Math.round(performance.now() - started),
        record_count: this._resultRecordCount(result)
      });
      return { ok: true, result };
    } catch (err) {
      const envelope = publicErrorEnvelope(err, requestId);
      this.audit.log({
        request_id: requestId,
        tool: toolName,
        filter_scope: filterScope,
        outcome: 'error',
        error_code: envelope.error.code,
        duration_ms: Math.round(performance.now() - started),
        record_count: null
      });
      return { ok: false, error: envelope };
    }
  }

  _resultRecordCount(result) {
    if (!result || typeof result !== 'object') return null;
    if (Array.isArray(result.records)) return result.records.length;
    if (typeof result.total_count === 'number') return result.total_count;
    return null;
  }

  _resolveHandler(toolName) {
    switch (toolName) {
      case TOOL_NAMES.METADATA:
        return this._metadata;
      case TOOL_NAMES.HEALTH:
        return this._health;
      case TOOL_NAMES.LIST_CUSTOMERS:
        return this._listCustomers;
      case TOOL_NAMES.GET_CUSTOMER:
        return this._getCustomer;
      case TOOL_NAMES.LIST_CONTRACTS:
        return this._listContracts;
      case TOOL_NAMES.GET_CONTRACT:
        return this._getContract;
      case TOOL_NAMES.LIST_DEALS:
        return this._listDeals;
      case TOOL_NAMES.GET_DEAL:
        return this._getDeal;
      case TOOL_NAMES.LIST_IMPLEMENTATIONS:
        return this._listImplementations;
      case TOOL_NAMES.GET_IMPLEMENTATION:
        return this._getImplementation;
      case TOOL_NAMES.LIST_CHANGES:
        return this._listChanges;
      case TOOL_NAMES.EXPORT_MAPPING_TEMPLATE:
        return this._exportMappingTemplate;
      default:
        return null;
    }
  }

  async _probeSource() {
    let lastError = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const health = await withTimeout(
          Promise.resolve().then(() => this.repository.health()),
          this.config.queryTimeoutMs ?? 15000
        );
        return { ok: true, health: health ?? {} };
      } catch (err) {
        const mapped = mapSourceError(err);
        lastError = mapped;
        if (attempt === 0 && isAutoRetryable(mapped)) {
          await delay(this.config.retryDelayMs ?? 150);
          continue;
        }
        break;
      }
    }
    return { ok: false, error: lastError };
  }

  async _metadata(args, requestId, retrievedAt) {
    parseInput(emptyInputSchema, args, 'metadata input');
    const probe = await this._probeSource();
    const warnings = [];
    if (!probe.ok) warnings.push(WARNINGS_METADATA_DEGRADED);
    const sourceAsOf = probe.ok ? probe.health.source_as_of ?? null : null;
    return {
      schema_version: SCHEMA_VERSION,
      connector_version: CONNECTOR_VERSION,
      connector_name: CONNECTOR_NAME,
      request_id: requestId,
      retrieved_at: retrievedAt,
      source_as_of: sourceAsOf,
      approved_entity: APPROVED_ENTITY,
      connector_mode: this.config.mode,
      source: SOURCE_INFO,
      source_timezone: SOURCE_INFO.source_timezone,
      timezone_filter_note: TZ_NOTE,
      available_history: AVAILABLE_HISTORY,
      freshness: {
        retrieved_at: retrievedAt,
        source_as_of: sourceAsOf,
        semantics:
          'source_as_of is MAX(contacts.updated_at) across visible approved-entity rows in the call snapshot; it is a watermark, not a transaction commit timestamp, and is null when unavailable.'
      },
      source_status: {
        reachable: probe.ok,
        read_only_verified: probe.ok ? Boolean(probe.health.read_only_verified) : false,
        source_as_of: sourceAsOf,
        error_code: probe.ok ? null : probe.error.code
      },
      supported_filters: SUPPORTED_FILTERS,
      tool_capabilities: TOOL_CAPABILITIES,
      field_definitions: FIELD_DEFINITIONS,
      monetary_semantics: MONETARY_SEMANTICS,
      status_semantics: STATUS_SEMANTICS,
      pagination: PAGINATION_SEMANTICS,
      snapshot: SNAPSHOT_STRATEGY,
      xero_mapping: {
        available: false,
        status: 'no_mapping_source',
        source: 'No Xero contact ID field or mapping table exists in the CRM source.',
        template_tool: TOOL_NAMES.EXPORT_MAPPING_TEMPLATE,
        template_file: 'templates/xero_contact_mapping_template.csv',
        template_columns: MAPPING_TEMPLATE_COLUMNS,
        auto_confirm_by_name: false,
        note: 'Mappings must be confirmed manually with evidence; one payer may cover many clinics with effective dates.'
      },
      security: {
        read_only_enforced: [
          'Dedicated PostgreSQL role medexone_crm_mcp_ro (default_transaction_read_only=on, no admin attributes)',
          'Read-only reporting views in schema medexone_mcp only; no base-table grants',
          'Per-call REPEATABLE READ READ ONLY transaction with role/read-only assertion',
          'Connector SQL guard rejecting non-SELECT statements',
          'Narrow retrieval tools only; no SQL or shell tools'
        ],
        entity_restriction:
          'Views expose only the approved Medexone CRM dataset via the dedicated role. The source has no entity column; scoping is by approved dataset and view/role grants.',
        excluded_data: [
          'patient and clinical data',
          'contact names, phone numbers, emails and addresses',
          'staff usernames/identifiers',
          'secrets, passwords and account numbers',
          'free-text notes, remarks and INFO',
          'raw audit old_data/new_data payloads'
        ],
        transport:
          this.config.mode === 'postgres'
            ? 'Local STDIO MCP process with direct TLS PostgreSQL connection to read-only views; database is not exposed publicly by this connector.'
            : 'Synthetic local fixture mode for tests/smoke; no database connection.'
      },
      warnings
    };
  }

  async _health(args, requestId, retrievedAt) {
    parseInput(emptyInputSchema, args, 'health input');
    const started = performance.now();
    const probe = await this._probeSource();
    return {
      schema_version: SCHEMA_VERSION,
      connector_version: CONNECTOR_VERSION,
      request_id: requestId,
      checked_at: retrievedAt,
      status: probe.ok ? 'ok' : 'degraded',
      mode: this.config.mode,
      scope: APPROVED_ENTITY,
      source_reachable: probe.ok,
      read_only_verified: probe.ok ? Boolean(probe.health.read_only_verified) : false,
      source_as_of: probe.ok ? probe.health.source_as_of ?? null : null,
      latency_ms: Math.max(0, Math.round(performance.now() - started)),
      error_code: probe.ok ? null : probe.error.code,
      warnings: probe.ok ? [] : ['Source health check failed; sensitive details withheld.']
    };
  }

  _listEnvelope({ requestId, retrievedAt, filters, result, mapRecord = null, warnings, extra = {} }) {
    const hasMore = Boolean(result?.hasMore);
    const lastId = result?.lastSourceId;
    if (hasMore && (lastId === null || lastId === undefined)) {
      throw new ConnectorError('INTERNAL_ERROR', 'Connector could not construct a pagination cursor.');
    }
    const records = Array.isArray(result?.records)
      ? mapRecord
        ? result.records.map(mapRecord)
        : result.records
      : [];
    return {
      schema_version: SCHEMA_VERSION,
      request_id: requestId,
      retrieved_at: retrievedAt,
      source_as_of: result?.sourceAsOf ?? null,
      filters_applied: filters.applied,
      total_count: typeof result?.totalCount === 'number' ? result.totalCount : records.length,
      total_count_scope: PAGINATION_SEMANTICS.total_count_scope,
      ...extra,
      records,
      has_more: hasMore,
      next_cursor: hasMore ? encodeCursor(filters.kind, lastId) : null,
      truncated: false,
      warnings: [...warnings]
    };
  }

  _recordEnvelope({ requestId, retrievedAt, key, record, sourceAsOf, filtersApplied, warnings }) {
    return {
      schema_version: SCHEMA_VERSION,
      request_id: requestId,
      retrieved_at: retrievedAt,
      source_as_of: sourceAsOf ?? null,
      filters_applied: filtersApplied,
      [key]: record,
      warnings: [...warnings]
    };
  }

  async _listCustomers(args, requestId, retrievedAt) {
    const filters = normalizeCustomerFilters(args);
    const result = await this.repository.listCustomers(filters);
    return this._listEnvelope({ requestId, retrievedAt, filters, result, warnings: WARNINGS_CUSTOMERS });
  }

  async _getCustomer(args, requestId, retrievedAt) {
    const parsed = parseInput(getCustomerInputSchema, args, 'customer id');
    const recordId = parseContactRecordId(parsed.customer_id);
    const { record, sourceAsOf } = await this.repository.getCustomer(recordId);
    if (!record) throw new ConnectorError('NOT_FOUND', 'Customer not found in approved Medexone scope.');
    return this._recordEnvelope({
      requestId,
      retrievedAt,
      key: 'customer',
      record,
      sourceAsOf,
      filtersApplied: { customer_id: `contact:${recordId}`, record_id: recordId },
      warnings: WARNINGS_CUSTOMERS
    });
  }

  async _listContracts(args, requestId, retrievedAt) {
    const filters = normalizeContractFilters(args);
    const result = await this.repository.listContracts(filters);
    return this._listEnvelope({ requestId, retrievedAt, filters, result, warnings: WARNINGS_CONTRACTS });
  }

  async _getContract(args, requestId, retrievedAt) {
    const parsed = parseInput(getContractInputSchema, args, 'contract id');
    const recordId = parseContractRecordId(parsed.contract_id);
    const { record, sourceAsOf } = await this.repository.getContract(recordId);
    if (!record) throw new ConnectorError('NOT_FOUND', 'Contract not found in approved Medexone scope.');
    return this._recordEnvelope({
      requestId,
      retrievedAt,
      key: 'contract',
      record,
      sourceAsOf,
      filtersApplied: { contract_id: `contract:contact:${recordId}`, record_id: recordId },
      warnings: WARNINGS_CONTRACTS
    });
  }

  async _listDeals(args, requestId, retrievedAt) {
    const filters = normalizeDealFilters(args);
    const result = await this.repository.listDeals(filters);
    return this._listEnvelope({ requestId, retrievedAt, filters, result, warnings: WARNINGS_DEALS });
  }

  async _getDeal(args, requestId, retrievedAt) {
    const parsed = parseInput(getDealInputSchema, args, 'deal id');
    const pipelineId = parseDealPipelineId(parsed.deal_id);
    const { record, sourceAsOf } = await this.repository.getDeal(pipelineId);
    if (!record) throw new ConnectorError('NOT_FOUND', 'Deal not found in approved Medexone scope.');
    return this._recordEnvelope({
      requestId,
      retrievedAt,
      key: 'deal',
      record,
      sourceAsOf,
      filtersApplied: { deal_id: `deal:${pipelineId}`, pipeline_id: pipelineId },
      warnings: WARNINGS_DEALS
    });
  }

  async _listImplementations(args, requestId, retrievedAt) {
    const filters = normalizeImplementationFilters(args);
    const result = await this.repository.listImplementations(filters);
    return this._listEnvelope({ requestId, retrievedAt, filters, result, warnings: WARNINGS_IMPLEMENTATIONS });
  }

  async _getImplementation(args, requestId, retrievedAt) {
    const parsed = parseInput(getImplementationInputSchema, args, 'implementation id');
    const serviceId = parseImplementationServiceId(parsed.implementation_id);
    const { record, sourceAsOf } = await this.repository.getImplementation(serviceId);
    if (!record) throw new ConnectorError('NOT_FOUND', 'Implementation record not found in approved Medexone scope.');
    return this._recordEnvelope({
      requestId,
      retrievedAt,
      key: 'implementation',
      record,
      sourceAsOf,
      filtersApplied: { implementation_id: `mtn-service:${serviceId}`, service_id: serviceId },
      warnings: WARNINGS_IMPLEMENTATIONS
    });
  }

  async _listChanges(args, requestId, retrievedAt) {
    const filters = normalizeChangeFilters(args);
    const result = await this.repository.listChanges(filters);
    return this._listEnvelope({ requestId, retrievedAt, filters, result, warnings: WARNINGS_CHANGES });
  }

  async _exportMappingTemplate(args, requestId, retrievedAt) {
    const filters = normalizeMappingFilters(args);
    const result = await this.repository.listCustomers(filters);
    return this._listEnvelope({
      requestId,
      retrievedAt,
      filters,
      result,
      mapRecord: mapMappingRow,
      warnings: WARNINGS_MAPPING,
      extra: {
        template_version: '1.0',
        template_columns: MAPPING_TEMPLATE_COLUMNS
      }
    });
  }
}
