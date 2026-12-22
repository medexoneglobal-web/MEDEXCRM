import * as z from 'zod/v4';
import { decodeCursor } from './cursor.js';
import { ConnectorError } from './errors.js';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from './constants.js';

export const CONTACT_ID_RE = /^contact:[1-9]\d*$/;
export const CONTRACT_ID_RE = /^contract:contact:[1-9]\d*$/;
export const DEAL_ID_RE = /^deal:[1-9]\d*$/;
export const IMPLEMENTATION_ID_RE = /^mtn-service:[1-9]\d*$/;

const ISO_TS_RE = /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?([Zz]|[+-]\d{2}:\d{2})$/;

/**
 * Parse an ISO-8601 timestamp with Z or ±HH:MM offset and normalize to UTC.
 * Returns null for malformed or impossible calendar values (e.g. 2026-02-30).
 */
export function parseUtcTimestamp(value) {
  if (typeof value !== 'string') return null;
  const m = ISO_TS_RE.exec(value.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = Number(m[6]);
  if (year < 1970 || month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return null;
  const dim = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day < 1 || day > dim) return null;
  const fraction = (m[7] || '').slice(0, 3).padEnd(3, '0');
  const millis = Number(fraction);
  const tz = m[8];
  let offsetMinutes = 0;
  if (tz !== 'Z' && tz !== 'z') {
    const sign = tz[0] === '+' ? 1 : -1;
    const offH = Number(tz.slice(1, 3));
    const offM = Number(tz.slice(4, 6));
    if (offH > 23 || offM > 59) return null;
    offsetMinutes = sign * (offH * 60 + offM);
  }
  const base = new Date(0);
  base.setUTCFullYear(year, month - 1, day);
  base.setUTCHours(hour, minute, second, millis);
  const utcMs = base.getTime() - offsetMinutes * 60000;
  if (!Number.isFinite(utcMs)) return null;
  const d = new Date(utcMs);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

const timestampField = z
  .string()
  .trim()
  .min(20)
  .max(40)
  .refine((v) => parseUtcTimestamp(v) !== null, {
    message: 'Expected ISO-8601 timestamp with Z or ±HH:MM offset'
  });

const limitField = z.number().int().min(1).max(MAX_PAGE_SIZE).optional();
const cursorField = z.string().trim().min(1).max(512).optional();
const searchField = z.string().trim().min(1).max(120).optional();
const acctNoField = z.string().trim().min(1).max(80).optional();
const customerIdField = z.string().trim().regex(CONTACT_ID_RE).optional();
const monthField = z.string().trim().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional();

const paginationShape = {
  limit: limitField,
  cursor: cursorField
};

export const emptyInputSchema = z.strictObject({});

export const listCustomersInputSchema = z.strictObject({
  search: searchField,
  acct_no: acctNoField,
  status: z.string().trim().min(1).max(80).optional(),
  group: z.string().trim().min(1).max(120).optional(),
  updated_since: timestampField.optional(),
  updated_before: timestampField.optional(),
  ...paginationShape
});

export const getCustomerInputSchema = z.strictObject({
  customer_id: z.string().trim().regex(CONTACT_ID_RE)
});

export const listContractsInputSchema = z.strictObject({
  search: searchField,
  acct_no: acctNoField,
  customer_id: customerIdField,
  customer_status: z.string().trim().min(1).max(80).optional(),
  renewal_status: z.string().trim().min(1).max(120).optional(),
  mtn_end_month: monthField,
  updated_since: timestampField.optional(),
  updated_before: timestampField.optional(),
  ...paginationShape
});

export const getContractInputSchema = z.strictObject({
  contract_id: z.string().trim().regex(CONTRACT_ID_RE)
});

export const listDealsInputSchema = z.strictObject({
  stage: z.string().trim().min(1).max(40).optional(),
  customer_id: customerIdField,
  updated_since: timestampField.optional(),
  updated_before: timestampField.optional(),
  ...paginationShape
});

export const getDealInputSchema = z.strictObject({
  deal_id: z.string().trim().regex(DEAL_ID_RE)
});

export const listImplementationsInputSchema = z.strictObject({
  status: z.enum(['pending', 'completed', 'postponed', 'rejected']).optional(),
  service_type: z.enum(['remote', 'onsite']).optional(),
  customer_id: customerIdField,
  updated_since: timestampField.optional(),
  updated_before: timestampField.optional(),
  ...paginationShape
});

export const getImplementationInputSchema = z.strictObject({
  implementation_id: z.string().trim().regex(IMPLEMENTATION_ID_RE)
});

export const listChangesInputSchema = z.strictObject({
  action: z.enum(['CREATE', 'UPDATE', 'DELETE']).optional(),
  customer_id: customerIdField,
  occurred_since: timestampField.optional(),
  occurred_before: timestampField.optional(),
  ...paginationShape
});

export const exportMappingInputSchema = z.strictObject({
  search: searchField,
  acct_no: acctNoField,
  status: z.string().trim().min(1).max(80).optional(),
  group: z.string().trim().min(1).max(120).optional(),
  updated_since: timestampField.optional(),
  updated_before: timestampField.optional(),
  ...paginationShape
});

export function parseInput(schema, value, label = 'input') {
  const args = value === undefined || value === null ? {} : value;
  const result = schema.safeParse(args);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.length ? issue.path.join('.') : 'input'}: ${issue.message}`)
      .join('; ');
    throw new ConnectorError('INVALID_FILTER', `Invalid ${label}: ${details}`);
  }
  return result.data;
}

export function parseContactRecordId(customerId) {
  if (typeof customerId !== 'string' || !CONTACT_ID_RE.test(customerId.trim())) {
    throw new ConnectorError('INVALID_FILTER', 'Invalid customer_id; expected contact:<positive integer>.');
  }
  const id = Number(customerId.trim().slice('contact:'.length));
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new ConnectorError('INVALID_FILTER', 'Invalid customer_id; expected contact:<positive integer>.');
  }
  return id;
}

export function parseContractRecordId(contractId) {
  if (typeof contractId !== 'string' || !CONTRACT_ID_RE.test(contractId.trim())) {
    throw new ConnectorError('INVALID_FILTER', 'Invalid contract_id; expected contract:contact:<positive integer>.');
  }
  return parseContactRecordId(contractId.trim().slice('contract:'.length));
}

export function parseDealPipelineId(dealId) {
  if (typeof dealId !== 'string' || !DEAL_ID_RE.test(dealId.trim())) {
    throw new ConnectorError('INVALID_FILTER', 'Invalid deal_id; expected deal:<positive integer>.');
  }
  const id = Number(dealId.trim().slice('deal:'.length));
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new ConnectorError('INVALID_FILTER', 'Invalid deal_id; expected deal:<positive integer>.');
  }
  return id;
}

export function parseImplementationServiceId(implementationId) {
  if (typeof implementationId !== 'string' || !IMPLEMENTATION_ID_RE.test(implementationId.trim())) {
    throw new ConnectorError('INVALID_FILTER', 'Invalid implementation_id; expected mtn-service:<positive integer>.');
  }
  const id = Number(implementationId.trim().slice('mtn-service:'.length));
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new ConnectorError('INVALID_FILTER', 'Invalid implementation_id; expected mtn-service:<positive integer>.');
  }
  return id;
}

function normalizeRange(sinceRaw, beforeRaw, sinceName, beforeName) {
  const since = sinceRaw !== undefined && sinceRaw !== null ? parseUtcTimestamp(sinceRaw) : null;
  const before = beforeRaw !== undefined && beforeRaw !== null ? parseUtcTimestamp(beforeRaw) : null;
  if ((sinceRaw !== undefined && sinceRaw !== null && !since) || (beforeRaw !== undefined && beforeRaw !== null && !before)) {
    throw new ConnectorError('INVALID_FILTER', `Invalid date filter; ${sinceName}/${beforeName} must be ISO-8601 timestamps.`);
  }
  if (since && before && since >= before) {
    throw new ConnectorError('INVALID_FILTER', `Invalid date range: ${sinceName} must be earlier than ${beforeName}.`);
  }
  return { since, before };
}

function normalizeCustomerBase(raw) {
  const { since, before } = normalizeRange(raw.updated_since, raw.updated_before, 'updated_since', 'updated_before');
  const afterId = raw.cursor !== undefined ? decodeCursor(raw.cursor, 'customers') : null;
  const limit = raw.limit ?? DEFAULT_PAGE_SIZE;
  return {
    kind: 'customers',
    limit,
    afterId,
    search: raw.search ?? null,
    acct_no: raw.acct_no ?? null,
    status: raw.status ?? null,
    group: raw.group ?? null,
    updated_since: since,
    updated_before: before,
    applied: {
      limit,
      after_record_id: afterId,
      search: raw.search ?? null,
      acct_no: raw.acct_no ?? null,
      status: raw.status ?? null,
      group: raw.group ?? null,
      updated_since: since,
      updated_before: before
    }
  };
}

export function normalizeCustomerFilters(args) {
  return normalizeCustomerBase(parseInput(listCustomersInputSchema, args, 'customer filters'));
}

export function normalizeMappingFilters(args) {
  return normalizeCustomerBase(parseInput(exportMappingInputSchema, args, 'mapping worksheet filters'));
}

export function normalizeContractFilters(args) {
  const raw = parseInput(listContractsInputSchema, args, 'contract filters');
  const { since, before } = normalizeRange(raw.updated_since, raw.updated_before, 'updated_since', 'updated_before');
  const afterId = raw.cursor !== undefined ? decodeCursor(raw.cursor, 'contracts') : null;
  const limit = raw.limit ?? DEFAULT_PAGE_SIZE;
  const customerRecordId = raw.customer_id !== undefined ? parseContactRecordId(raw.customer_id) : null;
  const customerId = customerRecordId !== null ? `contact:${customerRecordId}` : null;
  return {
    kind: 'contracts',
    limit,
    afterId,
    search: raw.search ?? null,
    acct_no: raw.acct_no ?? null,
    customerRecordId,
    customer_status: raw.customer_status ?? null,
    renewal_status: raw.renewal_status ?? null,
    mtn_end_month: raw.mtn_end_month ?? null,
    updated_since: since,
    updated_before: before,
    applied: {
      limit,
      after_record_id: afterId,
      search: raw.search ?? null,
      acct_no: raw.acct_no ?? null,
      customer_id: customerId,
      customer_status: raw.customer_status ?? null,
      renewal_status: raw.renewal_status ?? null,
      mtn_end_month: raw.mtn_end_month ?? null,
      updated_since: since,
      updated_before: before
    }
  };
}

export function normalizeDealFilters(args) {
  const raw = parseInput(listDealsInputSchema, args, 'deal filters');
  const { since, before } = normalizeRange(raw.updated_since, raw.updated_before, 'updated_since', 'updated_before');
  const afterId = raw.cursor !== undefined ? decodeCursor(raw.cursor, 'deals') : null;
  const limit = raw.limit ?? DEFAULT_PAGE_SIZE;
  const customerRecordId = raw.customer_id !== undefined ? parseContactRecordId(raw.customer_id) : null;
  return {
    kind: 'deals',
    limit,
    afterId,
    stage: raw.stage ?? null,
    customerRecordId,
    updated_since: since,
    updated_before: before,
    applied: {
      limit,
      after_pipeline_id: afterId,
      stage: raw.stage ?? null,
      customer_id: customerRecordId !== null ? `contact:${customerRecordId}` : null,
      updated_since: since,
      updated_before: before
    }
  };
}

export function normalizeImplementationFilters(args) {
  const raw = parseInput(listImplementationsInputSchema, args, 'implementation filters');
  const { since, before } = normalizeRange(raw.updated_since, raw.updated_before, 'updated_since', 'updated_before');
  const afterId = raw.cursor !== undefined ? decodeCursor(raw.cursor, 'implementations') : null;
  const limit = raw.limit ?? DEFAULT_PAGE_SIZE;
  const customerRecordId = raw.customer_id !== undefined ? parseContactRecordId(raw.customer_id) : null;
  return {
    kind: 'implementations',
    limit,
    afterId,
    status: raw.status ?? null,
    service_type: raw.service_type ?? null,
    customerRecordId,
    updated_since: since,
    updated_before: before,
    applied: {
      limit,
      after_service_id: afterId,
      status: raw.status ?? null,
      service_type: raw.service_type ?? null,
      customer_id: customerRecordId !== null ? `contact:${customerRecordId}` : null,
      updated_since: since,
      updated_before: before
    }
  };
}

export function normalizeChangeFilters(args) {
  const raw = parseInput(listChangesInputSchema, args, 'change filters');
  const { since, before } = normalizeRange(raw.occurred_since, raw.occurred_before, 'occurred_since', 'occurred_before');
  const afterId = raw.cursor !== undefined ? decodeCursor(raw.cursor, 'changes') : null;
  const limit = raw.limit ?? DEFAULT_PAGE_SIZE;
  const customerRecordId = raw.customer_id !== undefined ? parseContactRecordId(raw.customer_id) : null;
  return {
    kind: 'changes',
    limit,
    afterId,
    action: raw.action ?? null,
    customerRecordId,
    occurred_since: since,
    occurred_before: before,
    applied: {
      limit,
      after_event_id: afterId,
      action: raw.action ?? null,
      customer_id: customerRecordId !== null ? `contact:${customerRecordId}` : null,
      occurred_since: since,
      occurred_before: before
    }
  };
}

export function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, '\\$&');
}
