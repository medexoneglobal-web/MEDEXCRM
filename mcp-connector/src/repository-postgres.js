import pg from 'pg';
import { ConnectorError, mapSourceError } from './errors.js';
import { escapeLike } from './validation.js';
import {
  mapChangeRow,
  mapContractRow,
  mapCustomerRow,
  mapDealRow,
  mapImplementationRow,
  toIsoOrNull
} from './mappers.js';

export const BEGIN_READ_ONLY_SQL = 'BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY';
export const SESSION_CHECK_SQL = "SELECT current_user AS role, current_setting('transaction_read_only') AS read_only";
export const WATERMARK_SQL = 'SELECT MAX(source_updated_at) AS source_as_of FROM medexone_mcp.customers';

const TX_COMMAND_RE = /^(BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY|COMMIT|ROLLBACK)$/;
const READ_START_RE = /^(SELECT|WITH)\b/i;
const FORBIDDEN_SQL_RE = /\b(INSERT|UPDATE|DELETE|MERGE|DROP|ALTER|CREATE|TRUNCATE|GRANT|REVOKE|COPY|CALL|DO|VACUUM|ANALYZE|SET|RESET)\b/i;

/**
 * Defense-in-depth SQL guard. The PostgreSQL role/views are the primary
 * enforcement; this prevents a connector bug from ever emitting writes.
 */
export function assertReadOnlySql(sql) {
  if (typeof sql !== 'string') {
    throw new ConnectorError('READ_ONLY_GUARD', 'Connector blocked a non-string SQL statement.');
  }
  const trimmed = sql.trim();
  if (TX_COMMAND_RE.test(trimmed)) return trimmed;
  if (!READ_START_RE.test(trimmed) || trimmed.includes(';') || FORBIDDEN_SQL_RE.test(trimmed)) {
    throw new ConnectorError('READ_ONLY_GUARD', 'Connector blocked a non-read-only SQL statement.');
  }
  return trimmed;
}

export function buildPoolConfig(config) {
  return {
    connectionString: config.connectionString,
    ssl: config.ssl,
    max: config.maxConcurrency,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
    query_timeout: config.queryTimeoutMs,
    statement_timeout: config.queryTimeoutMs,
    application_name: 'medexone-crm-mcp-readonly'
  };
}

function addParam(params, value) {
  params.push(value);
  return `$${params.length}`;
}

function col(alias, name) {
  return alias ? `${alias}.${name}` : name;
}

function buildCustomerWhere(filters, alias = '') {
  const conds = [];
  const params = [];
  if (filters.search) {
    const p = addParam(params, `%${escapeLike(filters.search)}%`);
    const fields = ['acct_no', 'customer_name', 'legal_name', 'entity_id', 'certificate_no', 'group_name'];
    conds.push(`(${fields.map((f) => `${col(alias, f)} ILIKE ${p} ESCAPE '\\'`).join(' OR ')})`);
  }
  if (filters.acct_no) {
    conds.push(`${col(alias, 'acct_no')} = ${addParam(params, filters.acct_no)}`);
  }
  if (filters.status) {
    conds.push(`lower(${col(alias, 'customer_status')}) = lower(${addParam(params, filters.status)})`);
  }
  if (filters.group) {
    conds.push(`lower(${col(alias, 'group_name')}) = lower(${addParam(params, filters.group)})`);
  }
  if (filters.customerRecordId) {
    conds.push(`${col(alias, 'record_id')} = ${addParam(params, filters.customerRecordId)}`);
  }
  if (filters.customer_status) {
    conds.push(`lower(${col(alias, 'customer_status')}) = lower(${addParam(params, filters.customer_status)})`);
  }
  if (filters.renewal_status) {
    conds.push(`lower(${col(alias, 'renewal_status')}) = lower(${addParam(params, filters.renewal_status)})`);
  }
  if (filters.mtn_end_month) {
    const raw = col(alias, 'mtn_end_date_raw');
    conds.push(`(${raw} ~ '^[0-9]{2}/[0-9]{2}/[0-9]{4}$' AND (substring(${raw} from 7 for 4) || '-' || substring(${raw} from 4 for 2)) = ${addParam(params, filters.mtn_end_month)})`);
  }
  if (filters.updated_since) {
    conds.push(`${col(alias, 'source_updated_at')} >= ${addParam(params, filters.updated_since)}::timestamptz`);
  }
  if (filters.updated_before) {
    conds.push(`${col(alias, 'source_updated_at')} < ${addParam(params, filters.updated_before)}::timestamptz`);
  }
  return { where: conds.length ? `WHERE ${conds.join(' AND ')}` : '', params };
}

function buildDealWhere(filters) {
  const conds = [];
  const params = [];
  if (filters.stage) {
    conds.push(`lower(current_stage) = lower(${addParam(params, filters.stage)})`);
  }
  if (filters.customerRecordId) {
    conds.push(`contact_id = ${addParam(params, filters.customerRecordId)}`);
  }
  if (filters.updated_since) {
    conds.push(`stage_updated_at >= ${addParam(params, filters.updated_since)}::timestamptz`);
  }
  if (filters.updated_before) {
    conds.push(`stage_updated_at < ${addParam(params, filters.updated_before)}::timestamptz`);
  }
  return { where: conds.length ? `WHERE ${conds.join(' AND ')}` : '', params };
}

function buildImplementationWhere(filters, alias = 's') {
  const conds = [];
  const params = [];
  if (filters.status) {
    conds.push(`${col(alias, 'status')} = ${addParam(params, filters.status)}`);
  }
  if (filters.service_type) {
    conds.push(`${col(alias, 'service_type')} = ${addParam(params, filters.service_type)}`);
  }
  if (filters.customerRecordId) {
    conds.push(`${col(alias, 'contact_id')} = ${addParam(params, filters.customerRecordId)}`);
  }
  if (filters.updated_since) {
    conds.push(`${col(alias, 'updated_at')} >= ${addParam(params, filters.updated_since)}::timestamptz`);
  }
  if (filters.updated_before) {
    conds.push(`${col(alias, 'updated_at')} < ${addParam(params, filters.updated_before)}::timestamptz`);
  }
  return { where: conds.length ? `WHERE ${conds.join(' AND ')}` : '', params };
}

function buildChangeWhere(filters) {
  const conds = [];
  const params = [];
  if (filters.action) {
    conds.push(`upper(action) = upper(${addParam(params, filters.action)})`);
  }
  if (filters.customerRecordId) {
    conds.push(`record_id = ${addParam(params, filters.customerRecordId)}`);
  }
  if (filters.occurred_since) {
    conds.push(`occurred_at >= ${addParam(params, filters.occurred_since)}::timestamptz`);
  }
  if (filters.occurred_before) {
    conds.push(`occurred_at < ${addParam(params, filters.occurred_before)}::timestamptz`);
  }
  return { where: conds.length ? `WHERE ${conds.join(' AND ')}` : '', params };
}

function withCursorAndLimit(where, params, idColumn, afterId, limit) {
  const pageParams = [...params];
  const cursorParam = addParam(pageParams, afterId ?? 0);
  const limitParam = addParam(pageParams, limit + 1);
  const cursorClause = `${idColumn} > ${cursorParam}`;
  const pageWhere = where ? `${where} AND ${cursorClause}` : `WHERE ${cursorClause}`;
  return { pageWhere, pageParams, limitParam };
}

function parseCount(result) {
  const n = Number(result?.rows?.[0]?.total_count ?? 0);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

/**
 * PostgreSQL repository restricted to the four medexone_mcp views through a
 * dedicated read-only role. Every call runs in one REPEATABLE READ READ ONLY
 * transaction and verifies current_user + transaction_read_only before queries.
 */
export class PostgresRepository {
  constructor(config, { PoolClass = pg.Pool } = {}) {
    this.mode = 'postgres';
    this.config = config;
    this.expectedRole = config.expectedRole;
    this.pool = new PoolClass(buildPoolConfig(config));
  }

  async _exec(client, sql, params = []) {
    const safeSql = assertReadOnlySql(sql);
    return client.query(safeSql, params);
  }

  async _withTransaction(fn) {
    let client = null;
    try {
      client = await this.pool.connect();
      await this._exec(client, BEGIN_READ_ONLY_SQL);
      const check = await this._exec(client, SESSION_CHECK_SQL);
      const row = check?.rows?.[0];
      if (!row || row.role !== this.expectedRole || row.read_only !== 'on') {
        throw new ConnectorError('PERMISSION_DENIED', 'Source session is not using the approved read-only role.');
      }
      const result = await fn(client);
      await this._exec(client, 'COMMIT');
      return result;
    } catch (err) {
      if (client) {
        try {
          await this._exec(client, 'ROLLBACK');
        } catch {
          // Connection may already be unusable; never mask the original mapped error.
        }
      }
      throw mapSourceError(err);
    } finally {
      if (client && typeof client.release === 'function') client.release();
    }
  }

  async _watermark(client) {
    const res = await this._exec(client, WATERMARK_SQL);
    return toIsoOrNull(res?.rows?.[0]?.source_as_of ?? null);
  }

  async _listFromCustomers(filters, { contract = false } = {}) {
    const { where, params } = buildCustomerWhere(filters, contract ? 'c' : '');
    return this._withTransaction(async (client) => {
      const fromCount = contract ? 'medexone_mcp.customers c' : 'medexone_mcp.customers';
      const countRes = await this._exec(client, `SELECT COUNT(*)::bigint AS total_count FROM ${fromCount} ${where}`, params);
      const totalCount = parseCount(countRes);
      const idCol = contract ? 'c.record_id' : 'record_id';
      const { pageWhere, pageParams, limitParam } = withCursorAndLimit(where, params, idCol, filters.afterId, filters.limit);
      let rowsRes;
      if (contract) {
        rowsRes = await this._exec(
          client,
          `SELECT c.*, d.pipeline_id AS deal_pipeline_id FROM medexone_mcp.customers c LEFT JOIN medexone_mcp.deals d ON d.contact_id = c.record_id ${pageWhere} ORDER BY c.record_id ASC LIMIT ${limitParam}`,
          pageParams
        );
      } else {
        rowsRes = await this._exec(
          client,
          `SELECT * FROM medexone_mcp.customers ${pageWhere} ORDER BY record_id ASC LIMIT ${limitParam}`,
          pageParams
        );
      }
      const rows = rowsRes?.rows ?? [];
      const hasMore = rows.length > filters.limit;
      const page = rows.slice(0, filters.limit);
      const sourceAsOf = await this._watermark(client);
      const records = contract
        ? page.map((row) => mapContractRow(row, row.deal_pipeline_id ?? null))
        : page.map(mapCustomerRow);
      return {
        records,
        hasMore,
        totalCount,
        sourceAsOf,
        lastSourceId: page.length ? Number(page[page.length - 1].record_id) : null
      };
    });
  }

  async health() {
    return this._withTransaction(async (client) => {
      await this._exec(client, 'SELECT 1 AS ok');
      const sourceAsOf = await this._watermark(client);
      return { reachable: true, read_only_verified: true, source_as_of: sourceAsOf, role: this.expectedRole };
    });
  }

  async listCustomers(filters) {
    return this._listFromCustomers(filters, { contract: false });
  }

  async getCustomer(recordId) {
    return this._withTransaction(async (client) => {
      const res = await this._exec(client, 'SELECT * FROM medexone_mcp.customers WHERE record_id = $1', [recordId]);
      const row = res?.rows?.[0];
      return { record: row ? mapCustomerRow(row) : null, sourceAsOf: await this._watermark(client) };
    });
  }

  async listContracts(filters) {
    return this._listFromCustomers(filters, { contract: true });
  }

  async getContract(recordId) {
    return this._withTransaction(async (client) => {
      const res = await this._exec(
        client,
        'SELECT c.*, d.pipeline_id AS deal_pipeline_id FROM medexone_mcp.customers c LEFT JOIN medexone_mcp.deals d ON d.contact_id = c.record_id WHERE c.record_id = $1',
        [recordId]
      );
      const row = res?.rows?.[0];
      return {
        record: row ? mapContractRow(row, row.deal_pipeline_id ?? null) : null,
        sourceAsOf: await this._watermark(client)
      };
    });
  }

  async listDeals(filters) {
    const { where, params } = buildDealWhere(filters);
    return this._withTransaction(async (client) => {
      const countRes = await this._exec(client, `SELECT COUNT(*)::bigint AS total_count FROM medexone_mcp.deals ${where}`, params);
      const { pageWhere, pageParams, limitParam } = withCursorAndLimit(where, params, 'pipeline_id', filters.afterId, filters.limit);
      const res = await this._exec(
        client,
        `SELECT * FROM medexone_mcp.deals ${pageWhere} ORDER BY pipeline_id ASC LIMIT ${limitParam}`,
        pageParams
      );
      const rows = res?.rows ?? [];
      const hasMore = rows.length > filters.limit;
      const page = rows.slice(0, filters.limit);
      return {
        records: page.map(mapDealRow),
        hasMore,
        totalCount: parseCount(countRes),
        sourceAsOf: await this._watermark(client),
        lastSourceId: page.length ? Number(page[page.length - 1].pipeline_id) : null
      };
    });
  }

  async getDeal(pipelineId) {
    return this._withTransaction(async (client) => {
      const res = await this._exec(client, 'SELECT * FROM medexone_mcp.deals WHERE pipeline_id = $1', [pipelineId]);
      const row = res?.rows?.[0];
      return { record: row ? mapDealRow(row) : null, sourceAsOf: await this._watermark(client) };
    });
  }

  async listImplementations(filters) {
    const { where, params } = buildImplementationWhere(filters, 's');
    return this._withTransaction(async (client) => {
      const countRes = await this._exec(client, `SELECT COUNT(*)::bigint AS total_count FROM medexone_mcp.mtn_services s ${where}`, params);
      const { pageWhere, pageParams, limitParam } = withCursorAndLimit(where, params, 's.service_id', filters.afterId, filters.limit);
      const res = await this._exec(
        client,
        `SELECT s.*, d.pipeline_id AS deal_pipeline_id FROM medexone_mcp.mtn_services s LEFT JOIN medexone_mcp.deals d ON d.contact_id = s.contact_id ${pageWhere} ORDER BY s.service_id ASC LIMIT ${limitParam}`,
        pageParams
      );
      const rows = res?.rows ?? [];
      const hasMore = rows.length > filters.limit;
      const page = rows.slice(0, filters.limit);
      return {
        records: page.map((row) => mapImplementationRow(row, row.deal_pipeline_id ?? null)),
        hasMore,
        totalCount: parseCount(countRes),
        sourceAsOf: await this._watermark(client),
        lastSourceId: page.length ? Number(page[page.length - 1].service_id) : null
      };
    });
  }

  async getImplementation(serviceId) {
    return this._withTransaction(async (client) => {
      const res = await this._exec(
        client,
        'SELECT s.*, d.pipeline_id AS deal_pipeline_id FROM medexone_mcp.mtn_services s LEFT JOIN medexone_mcp.deals d ON d.contact_id = s.contact_id WHERE s.service_id = $1',
        [serviceId]
      );
      const row = res?.rows?.[0];
      return {
        record: row ? mapImplementationRow(row, row.deal_pipeline_id ?? null) : null,
        sourceAsOf: await this._watermark(client)
      };
    });
  }

  async listChanges(filters) {
    const { where, params } = buildChangeWhere(filters);
    return this._withTransaction(async (client) => {
      const countRes = await this._exec(client, `SELECT COUNT(*)::bigint AS total_count FROM medexone_mcp.change_events ${where}`, params);
      const { pageWhere, pageParams, limitParam } = withCursorAndLimit(where, params, 'event_id', filters.afterId, filters.limit);
      const res = await this._exec(
        client,
        `SELECT * FROM medexone_mcp.change_events ${pageWhere} ORDER BY event_id ASC LIMIT ${limitParam}`,
        pageParams
      );
      const rows = res?.rows ?? [];
      const hasMore = rows.length > filters.limit;
      const page = rows.slice(0, filters.limit);
      return {
        records: page.map(mapChangeRow),
        hasMore,
        totalCount: parseCount(countRes),
        sourceAsOf: await this._watermark(client),
        lastSourceId: page.length ? Number(page[page.length - 1].event_id) : null
      };
    });
  }

  async close() {
    if (this.pool && typeof this.pool.end === 'function') {
      await this.pool.end();
    }
  }
}
