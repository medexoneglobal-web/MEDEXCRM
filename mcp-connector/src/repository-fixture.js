import fs from 'node:fs';
import path from 'node:path';
import { APPROVED_ENTITY } from './constants.js';
import { ConnectorError } from './errors.js';
import {
  mapChangeRow,
  mapContractRow,
  mapCustomerRow,
  mapDealRow,
  mapImplementationRow,
  optionalText,
  toIsoOrNull
} from './mappers.js';

function tsMs(value) {
  if (value === null || value === undefined || value === '') return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

function passesRange(value, since, before) {
  const ms = tsMs(value);
  if (since && !(ms !== null && ms >= Date.parse(since))) return false;
  if (before && !(ms !== null && ms < Date.parse(before))) return false;
  return true;
}

function cmpLower(a, b) {
  const x = optionalText(a);
  const y = optionalText(b);
  if (x === null || y === null) return false;
  return x.toLowerCase() === y.toLowerCase();
}

function rawMonthFromDdMmYyyy(raw) {
  if (typeof raw !== 'string') return null;
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(raw.trim());
  return m ? `${m[3]}-${m[2]}` : null;
}

function compareStageRows(a, b) {
  const ta = tsMs(a.updated_at);
  const tb = tsMs(b.updated_at);
  if (ta !== tb) {
    if (ta === null) return -1;
    if (tb === null) return 1;
    return ta - tb;
  }
  return Number(a.id) - Number(b.id);
}

function matchesSearch(row, search) {
  if (!search) return true;
  const needle = search.toLowerCase();
  return [row.acct_no, row.customer_name, row.legal_name, row.entity_id, row.certificate_no, row.group_name]
    .some((v) => typeof v === 'string' && v.toLowerCase().includes(needle));
}

function countAndPage(rows, idField, afterId, limit) {
  const sorted = [...rows].sort((a, b) => Number(a[idField]) - Number(b[idField]));
  const totalCount = sorted.length;
  const remaining = sorted.filter((r) => Number(r[idField]) > Number(afterId ?? 0));
  const fetched = remaining.slice(0, limit + 1);
  const hasMore = fetched.length > limit;
  const page = fetched.slice(0, limit);
  const lastSourceId = page.length ? Number(page[page.length - 1][idField]) : null;
  return { page, hasMore, totalCount, lastSourceId };
}

/**
 * Synthetic-fixture repository used by tests and smoke runs. It is read-only:
 * no write methods exist. Source write denial for the PostgreSQL path is
 * enforced by SQL privileges, read-only transactions and the SQL guard.
 */
export class FixtureRepository {
  constructor({ fixturePath, fixture = null }) {
    this.mode = 'fixture';
    if (fixture) {
      this.fixture = fixture;
    } else {
      if (!fixturePath || !fs.existsSync(fixturePath)) {
        throw new ConnectorError('CONFIG_ERROR', 'Fixture data file was not found.');
      }
      try {
        this.fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
      } catch {
        throw new ConnectorError('CONFIG_ERROR', 'Fixture data file could not be parsed as JSON.');
      }
    }
    this.fixture.customers = Array.isArray(this.fixture.customers) ? this.fixture.customers : [];
    this.fixture.pipeline_stages = Array.isArray(this.fixture.pipeline_stages) ? this.fixture.pipeline_stages : [];
    this.fixture.mtn_services = Array.isArray(this.fixture.mtn_services) ? this.fixture.mtn_services : [];
    this.fixture.audit_log = Array.isArray(this.fixture.audit_log) ? this.fixture.audit_log : [];
  }

  _isVisibleEntity(row) {
    const entity = optionalText(row._entity) ?? optionalText(this.fixture.entity) ?? APPROVED_ENTITY;
    return entity.toUpperCase() === APPROVED_ENTITY.toUpperCase();
  }

  _visibleCustomers() {
    return this.fixture.customers.filter((r) => this._isVisibleEntity(r));
  }

  _watermark() {
    let max = null;
    for (const c of this._visibleCustomers()) {
      const iso = toIsoOrNull(c.source_updated_at);
      if (iso && (max === null || iso > max)) max = iso;
    }
    return max;
  }

  _latestStages() {
    const latest = new Map();
    for (const ps of this.fixture.pipeline_stages) {
      const existing = latest.get(Number(ps.contact_id));
      if (!existing || compareStageRows(ps, existing) > 0) latest.set(Number(ps.contact_id), ps);
    }
    return [...latest.values()];
  }

  _dealRows() {
    const customers = new Map(this._visibleCustomers().map((c) => [Number(c.record_id), c]));
    const rows = [];
    for (const ps of this._latestStages()) {
      const c = customers.get(Number(ps.contact_id));
      if (!c) continue;
      rows.push({
        pipeline_id: Number(ps.id),
        contact_id: Number(ps.contact_id),
        acct_no: c.acct_no,
        customer_name: c.customer_name,
        legal_name: c.legal_name,
        group_name: c.group_name,
        product: c.product,
        product_type: c.product_type,
        current_stage: ps.stage,
        source_renewal_status: c.renewal_status,
        renewal_rate_raw: c.renewal_rate_raw,
        stage_updated_at: ps.updated_at
      });
    }
    return rows.sort((a, b) => a.pipeline_id - b.pipeline_id);
  }

  _dealIdByContact() {
    const map = new Map();
    for (const d of this._dealRows()) map.set(Number(d.contact_id), d.pipeline_id);
    return map;
  }

  _visibleMtnRows() {
    const all = new Map(this.fixture.customers.map((c) => [Number(c.record_id), c]));
    return this.fixture.mtn_services.filter((r) => {
      const c = all.get(Number(r.contact_id));
      return !c || this._isVisibleEntity(c);
    });
  }

  _visibleChangeRows() {
    const visibleIds = new Set(this._visibleCustomers().map((c) => Number(c.record_id)));
    return this.fixture.audit_log.filter((row) => {
      if (row.record_id === null || row.record_id === undefined) {
        return String(row.action || '').toUpperCase() === 'DELETE';
      }
      return visibleIds.has(Number(row.record_id));
    });
  }

  _filteredCustomers(filters) {
    return this._visibleCustomers().filter((row) => {
      if (!matchesSearch(row, filters.search)) return false;
      if (filters.acct_no && row.acct_no !== filters.acct_no) return false;
      if (filters.status && !cmpLower(row.customer_status, filters.status)) return false;
      if (filters.group && !cmpLower(row.group_name, filters.group)) return false;
      if (filters.customerRecordId && Number(row.record_id) !== filters.customerRecordId) return false;
      if (filters.customer_status && !cmpLower(row.customer_status, filters.customer_status)) return false;
      if (filters.renewal_status && !cmpLower(row.renewal_status, filters.renewal_status)) return false;
      if (filters.mtn_end_month && rawMonthFromDdMmYyyy(row.mtn_end_date_raw) !== filters.mtn_end_month) return false;
      if (!passesRange(row.source_updated_at, filters.updated_since, filters.updated_before)) return false;
      return true;
    });
  }

  async health() {
    return {
      reachable: true,
      read_only_verified: true,
      source_as_of: this._watermark(),
      role: null
    };
  }

  async listCustomers(filters) {
    const rows = this._filteredCustomers(filters);
    const { page, hasMore, totalCount, lastSourceId } = countAndPage(rows, 'record_id', filters.afterId, filters.limit);
    return {
      records: page.map(mapCustomerRow),
      hasMore,
      totalCount,
      sourceAsOf: this._watermark(),
      lastSourceId
    };
  }

  async getCustomer(recordId) {
    const row = this._visibleCustomers().find((r) => Number(r.record_id) === recordId);
    return { record: row ? mapCustomerRow(row) : null, sourceAsOf: this._watermark() };
  }

  async listContracts(filters) {
    const rows = this._filteredCustomers(filters);
    const dealMap = this._dealIdByContact();
    const { page, hasMore, totalCount, lastSourceId } = countAndPage(rows, 'record_id', filters.afterId, filters.limit);
    return {
      records: page.map((row) => mapContractRow(row, dealMap.get(Number(row.record_id)) ?? null)),
      hasMore,
      totalCount,
      sourceAsOf: this._watermark(),
      lastSourceId
    };
  }

  async getContract(recordId) {
    const row = this._visibleCustomers().find((r) => Number(r.record_id) === recordId);
    const dealId = this._dealIdByContact().get(recordId) ?? null;
    return { record: row ? mapContractRow(row, dealId) : null, sourceAsOf: this._watermark() };
  }

  async listDeals(filters) {
    const rows = this._dealRows().filter((row) => {
      if (filters.stage && !cmpLower(row.current_stage, filters.stage)) return false;
      if (filters.customerRecordId && Number(row.contact_id) !== filters.customerRecordId) return false;
      if (!passesRange(row.stage_updated_at, filters.updated_since, filters.updated_before)) return false;
      return true;
    });
    const { page, hasMore, totalCount, lastSourceId } = countAndPage(rows, 'pipeline_id', filters.afterId, filters.limit);
    return {
      records: page.map(mapDealRow),
      hasMore,
      totalCount,
      sourceAsOf: this._watermark(),
      lastSourceId
    };
  }

  async getDeal(pipelineId) {
    const row = this._dealRows().find((r) => Number(r.pipeline_id) === pipelineId);
    return { record: row ? mapDealRow(row) : null, sourceAsOf: this._watermark() };
  }

  async listImplementations(filters) {
    const rows = this._visibleMtnRows().filter((row) => {
      if (filters.status && optionalText(row.status) !== filters.status) return false;
      if (filters.service_type && optionalText(row.service_type) !== filters.service_type) return false;
      if (filters.customerRecordId && Number(row.contact_id) !== filters.customerRecordId) return false;
      if (!passesRange(row.updated_at, filters.updated_since, filters.updated_before)) return false;
      return true;
    });
    const deals = this._dealIdByContact();
    const { page, hasMore, totalCount, lastSourceId } = countAndPage(rows, 'service_id', filters.afterId, filters.limit);
    return {
      records: page.map((row) => mapImplementationRow(row, deals.get(Number(row.contact_id)) ?? null)),
      hasMore,
      totalCount,
      sourceAsOf: this._watermark(),
      lastSourceId
    };
  }

  async getImplementation(serviceId) {
    const row = this._visibleMtnRows().find((r) => Number(r.service_id) === serviceId);
    const dealId = row ? this._dealIdByContact().get(Number(row.contact_id)) ?? null : null;
    return { record: row ? mapImplementationRow(row, dealId) : null, sourceAsOf: this._watermark() };
  }

  async listChanges(filters) {
    const rows = this._visibleChangeRows().filter((row) => {
      if (filters.action && String(row.action || '').toUpperCase() !== filters.action) return false;
      if (filters.customerRecordId && Number(row.record_id) !== filters.customerRecordId) return false;
      if (!passesRange(row.occurred_at, filters.occurred_since, filters.occurred_before)) return false;
      return true;
    });
    const { page, hasMore, totalCount, lastSourceId } = countAndPage(rows, 'event_id', filters.afterId, filters.limit);
    return {
      records: page.map(mapChangeRow),
      hasMore,
      totalCount,
      sourceAsOf: this._watermark(),
      lastSourceId
    };
  }

  async close() {
    // Nothing to close for the in-memory fixture repository.
  }
}

export function loadFixture(fixturePath) {
  const resolved = fixturePath || path.join(process.cwd(), 'test', 'fixtures', 'crm-fixture.json');
  return new FixtureRepository({ fixturePath: resolved });
}
