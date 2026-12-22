import assert from 'node:assert/strict';
import test from 'node:test';
import { APPROVED_CHANGED_FIELDS, MAPPING_TEMPLATE_COLUMNS, SCHEMA_VERSION, TOOL_NAMES } from '../src/constants.js';
import { encodeCursor } from '../src/cursor.js';
import {
  changeListSchema,
  contractGetSchema,
  contractListSchema,
  customerGetSchema,
  customerListSchema,
  dealGetSchema,
  dealListSchema,
  healthSchema,
  implementationGetSchema,
  implementationListSchema,
  mappingListSchema,
  metadataSchema
} from '../src/schemas.js';
import { parseUtcTimestamp } from '../src/validation.js';
import { callErr, callOk, makeService } from './helpers.js';

const SENSITIVE_FIXTURE_VALUES = [
  'synthetic-secret-1',
  'synthetic-secret-2',
  'synthetic internal sensitive note one',
  'synthetic internal sensitive note two',
  'synthetic internal sensitive note five',
  'other entity sensitive note',
  'Synthetic Person One',
  'Synthetic Person Two',
  '000-0000-0001',
  'synthetic1@example.invalid',
  'synthetic.manager',
  'synthetic.staff',
  'synthetic.creator',
  'synthetic.updater'
];

function validate(schema, value) {
  const parsed = schema.safeParse(value);
  assert.equal(parsed.success, true, parsed.success ? '' : `schema validation failed: ${JSON.stringify(parsed.error.issues)}`);
  return parsed.data;
}

function assertNoSensitiveData(result) {
  const json = JSON.stringify(result);
  for (const needle of SENSITIVE_FIXTURE_VALUES) {
    assert.equal(json.includes(needle), false, `output leaked fixture-only sensitive value: ${needle}`);
  }
  for (const key of [
    '"PASSWORD/PASSPHRASE":',
    '"EMAIL ID MAIN":',
    '"INFO":',
    '"old_data":',
    '"new_data":',
    '"changed_by":',
    '"service_by":'
  ]) {
    assert.equal(json.includes(key), false, `output leaked excluded key: ${key}`);
  }
}

test('parseUtcTimestamp normalizes offsets and rejects impossible dates', () => {
  assert.equal(parseUtcTimestamp('2026-01-20T18:00:00+08:00'), '2026-01-20T10:00:00.000Z');
  assert.equal(parseUtcTimestamp('2026-01-20T10:00:00Z'), '2026-01-20T10:00:00.000Z');
  assert.equal(parseUtcTimestamp('2026-01-20T05:00:00-05:00'), '2026-01-20T10:00:00.000Z');
  assert.equal(parseUtcTimestamp('2026-01-20T10:00:00.123456Z'), '2026-01-20T10:00:00.123Z');
  assert.equal(parseUtcTimestamp('2026-02-30T10:00:00Z'), null);
  assert.equal(parseUtcTimestamp('2026-01-20'), null);
  assert.equal(parseUtcTimestamp('2026-01-20T10:00:00'), null);
  assert.equal(parseUtcTimestamp('not-a-date'), null);
});

test('metadata tool returns versions, semantics, capabilities and freshness without secrets', async () => {
  const { service, logs } = makeService();
  const result = await callOk(service, TOOL_NAMES.METADATA, {});
  validate(metadataSchema, result);
  assert.equal(result.schema_version, SCHEMA_VERSION);
  assert.equal(result.approved_entity, 'Medexone');
  assert.equal(result.source_status.reachable, true);
  assert.equal(result.source_status.read_only_verified, true);
  assert.equal(result.source_as_of, '2026-03-15T00:00:00.000Z');
  assert.equal(result.source_status.source_as_of, '2026-03-15T00:00:00.000Z');
  assert.equal(result.source_timezone.includes('UTC'), true);
  assert.equal(result.xero_mapping.available, false);
  assert.equal(result.xero_mapping.status, 'no_mapping_source');
  assert.deepEqual(result.xero_mapping.template_columns, [...MAPPING_TEMPLATE_COLUMNS]);
  assert.equal(result.monetary_semantics.currency, null);
  assert.equal(result.monetary_semantics.tax_basis, null);
  assert.equal(Object.hasOwn(result.field_definitions, 'customer'), true);
  assert.equal(Object.hasOwn(result.field_definitions, 'contract'), true);
  assert.equal(Object.hasOwn(result.field_definitions, 'deal'), true);
  assert.equal(Object.hasOwn(result.field_definitions, 'implementation'), true);
  assert.equal(Object.hasOwn(result.field_definitions, 'change'), true);
  assert.equal(Object.hasOwn(result.field_definitions, 'mapping_template'), true);
  for (const name of Object.values(TOOL_NAMES)) {
    assert.ok(result.tool_capabilities.some((t) => t.tool === name), `metadata missing capability ${name}`);
  }
  assert.equal(result.tool_capabilities.every((t) => t.read_only === true), true);
  assert.equal(result.available_history.unavailable.length > 0, true);
  assert.equal(result.snapshot.limitations.length > 0, true);
  assert.equal(result.warnings.length, 0);
  assert.equal(logs.length, 1);
  assert.equal(logs[0].outcome, 'success');
  assertNoSensitiveData(result);
  assert.equal(JSON.stringify(result).includes('postgresql://'), false);
});

test('metadata accepts no filters and rejects unexpected input keys', async () => {
  const { service } = makeService();
  const error = await callErr(service, TOOL_NAMES.METADATA, { extra: true });
  assert.equal(error.error.code, 'INVALID_FILTER');
});

test('health tool reports read-only source status with no secrets', async () => {
  const { service } = makeService();
  const result = await callOk(service, TOOL_NAMES.HEALTH, {});
  validate(healthSchema, result);
  assert.equal(result.status, 'ok');
  assert.equal(result.mode, 'fixture');
  assert.equal(result.scope, 'Medexone');
  assert.equal(result.source_reachable, true);
  assert.equal(result.read_only_verified, true);
  assert.equal(result.error_code, null);
  assert.equal(result.source_as_of, '2026-03-15T00:00:00.000Z');
  assert.equal(result.latency_ms >= 0, true);
  assertNoSensitiveData(result);
});

test('list_customers returns complete typed envelope with explicit nulls for absent fields', async () => {
  const { service } = makeService();
  const result = await callOk(service, TOOL_NAMES.LIST_CUSTOMERS, {});
  validate(customerListSchema, result);
  assert.equal(result.schema_version, SCHEMA_VERSION);
  assert.equal(typeof result.request_id, 'string');
  assert.equal(typeof result.retrieved_at, 'string');
  assert.equal(result.source_as_of, '2026-03-15T00:00:00.000Z');
  assert.equal(result.filters_applied.limit, 100);
  assert.equal(result.filters_applied.after_record_id, null);
  assert.equal(result.total_count, 14);
  assert.equal(result.records.length, 14);
  assert.equal(result.has_more, false);
  assert.equal(result.next_cursor, null);
  assert.equal(result.truncated, false);
  assert.equal(result.warnings.length, 2);
  assert.deepEqual(result.records.map((r) => r.record_id), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);

  const one = result.records.find((r) => r.record_id === 1);
  assert.equal(one.customer_id, 'contact:1');
  assert.equal(one.acct_no, 'ACCT-001');
  assert.equal(one.customer_name, 'Acme Clinic Alpha');
  assert.equal(one.legal_name, 'Acme Health Sdn Bhd');
  assert.equal(one.entity_id, 'REG-ALPHA');
  assert.equal(one.is_archived, false);
  assert.equal(one.is_deleted, false);
  assert.equal(one.parent_billing_customer_id, null);
  assert.equal(one.xero_contact_id, null);
  assert.equal(one.xero_mapping_status, 'no_mapping_source');
  assert.equal(one.source_record_url, null);
  assert.equal(one.created_at, '2024-01-15T08:00:00.000Z');
  assert.equal(one.updated_at, '2026-01-10T09:30:00.000Z');

  const archived = result.records.find((r) => r.record_id === 3);
  assert.equal(archived.is_archived, true);
  const nullRow = result.records.find((r) => r.record_id === 4);
  assert.equal(nullRow.customer_status, null);
  assert.equal(nullRow.is_archived, null);
  assert.equal(nullRow.legal_name, null);
  assert.equal(nullRow.created_at, null);
  assert.equal(nullRow.updated_at, '2026-02-10T00:00:00.000Z');
  assert.equal(result.records.some((r) => r.record_id >= 9000), false);
  assertNoSensitiveData(result);
});

test('customer filters search, acct_no, status, group and case-insensitivity work', async () => {
  const { service } = makeService();
  const search = await callOk(service, TOOL_NAMES.LIST_CUSTOMERS, { search: 'acme' });
  assert.deepEqual(search.records.map((r) => r.record_id), [1, 2, 6]);
  assert.equal(search.total_count, 3);
  assert.equal(search.filters_applied.search, 'acme');

  const acct = await callOk(service, TOOL_NAMES.LIST_CUSTOMERS, { acct_no: 'DELTA-001' });
  assert.deepEqual(acct.records.map((r) => r.record_id), [5]);
  assert.equal(acct.records[0].legal_name, 'Delta Health; DROP TABLE synthetic; --');

  const active = await callOk(service, TOOL_NAMES.LIST_CUSTOMERS, { status: 'active' });
  assert.deepEqual(active.records.map((r) => r.record_id), [1, 2, 5, 6, 7, 8, 10, 11, 12, 13]);

  const group = await callOk(service, TOOL_NAMES.LIST_CUSTOMERS, { group: 'ACME GROUP' });
  assert.deepEqual(group.records.map((r) => r.record_id), [1, 2, 6]);

  const otherEntitySearch = await callOk(service, TOOL_NAMES.LIST_CUSTOMERS, { search: 'Other Entity' });
  assert.equal(otherEntitySearch.total_count, 0);
  assert.equal(otherEntitySearch.records.length, 0);
});

test('timezone boundaries are inclusive at updated_since and exclusive at updated_before', async () => {
  const { service } = makeService();
  const sinceBoundary = await callOk(service, TOOL_NAMES.LIST_CUSTOMERS, {
    updated_since: '2026-01-20T18:00:00+08:00',
    limit: 100
  });
  assert.equal(sinceBoundary.filters_applied.updated_since, '2026-01-20T10:00:00.000Z');
  assert.equal(sinceBoundary.records.some((r) => r.record_id === 2), true, 'exact lower bound must be inclusive');
  assert.equal(sinceBoundary.records.some((r) => r.record_id === 8), false);
  assert.equal(sinceBoundary.records.some((r) => r.record_id === 1), false);

  const beforeBoundary = await callOk(service, TOOL_NAMES.LIST_CUSTOMERS, {
    updated_before: '2026-01-20T10:00:00Z',
    limit: 100
  });
  assert.equal(beforeBoundary.records.some((r) => r.record_id === 2), false, 'exact upper bound must be exclusive');
  assert.equal(beforeBoundary.records.some((r) => r.record_id === 8), true);
  assert.equal(beforeBoundary.records.some((r) => r.record_id === 1), true);

  const both = await callOk(service, TOOL_NAMES.LIST_CUSTOMERS, {
    updated_since: '2026-01-20T09:59:59.999Z',
    updated_before: '2026-01-20T10:00:00.000Z',
    limit: 100
  });
  assert.deepEqual(both.records.map((r) => r.record_id), [8]);
  assert.equal(both.total_count, 1);
});

test('get_customer returns one record, not found and invalid IDs produce structured errors', async () => {
  const { service } = makeService();
  const got = await callOk(service, TOOL_NAMES.GET_CUSTOMER, { customer_id: 'contact:5' });
  validate(customerGetSchema, got);
  assert.equal(got.customer.customer_id, 'contact:5');
  assert.equal(got.customer.acct_no, 'DELTA-001');
  assert.equal(got.filters_applied.record_id, 5);
  assert.equal(got.source_as_of, '2026-03-15T00:00:00.000Z');
  assertNoSensitiveData(got);

  const missing = await callErr(service, TOOL_NAMES.GET_CUSTOMER, { customer_id: 'contact:9999' });
  assert.equal(missing.ok, false);
  assert.equal(missing.error.code, 'NOT_FOUND');
  assert.equal(typeof missing.request_id, 'string');

  const otherEntity = await callErr(service, TOOL_NAMES.GET_CUSTOMER, { customer_id: 'contact:9001' });
  assert.equal(otherEntity.error.code, 'NOT_FOUND');

  for (const bad of ['1', 'contact:0', 'contact:-1', 'contact:abc', 'deal:1', '', 'contact:01']) {
    const error = await callErr(service, TOOL_NAMES.GET_CUSTOMER, { customer_id: bad });
    assert.equal(error.error.code, 'INVALID_FILTER', `expected INVALID_FILTER for ${bad}`);
  }
  const extra = await callErr(service, TOOL_NAMES.GET_CUSTOMER, { customer_id: 'contact:1', extra: 'x' });
  assert.equal(extra.error.code, 'INVALID_FILTER');
});

test('list_contracts projects raw fields and reports absent structured contract fields as null/empty', async () => {
  const { service } = makeService();
  const result = await callOk(service, TOOL_NAMES.LIST_CONTRACTS, {});
  validate(contractListSchema, result);
  assert.equal(result.total_count, 14);
  assert.equal(result.records.length, 14);
  assert.equal(result.warnings.length, 3);
  assert.equal(result.records.every((r) => r.is_deleted === undefined), true);

  const one = result.records.find((r) => r.record_id === 1);
  assert.equal(one.contract_id, 'contract:contact:1');
  assert.equal(one.customer_id, 'contact:1');
  assert.equal(one.deal_id, 'deal:15');
  assert.equal(one.product, 'CMS');
  assert.equal(one.product_type, 'Cloud');
  assert.deepEqual(one.product_line_items, [{ product: 'CMS', product_type: 'Cloud', dealer_case: 'M1G-01', quantity_raw: '5' }]);
  assert.equal(one.version, null);
  assert.deepEqual(one.amendment_refs, []);
  assert.equal(one.billing_start_date, null);
  assert.equal(one.billing_frequency, null);
  assert.equal(one.unit_price, null);
  assert.equal(one.discounts, null);
  assert.equal(one.tax_treatment, null);
  assert.equal(one.currency, null);
  assert.equal(one.monthly_value, null);
  assert.equal(one.annual_value, null);
  assert.equal(one.total_value, null);
  assert.equal(one.cancellation_effective_date, null);
  assert.equal(one.quantity_raw, '5');
  assert.equal(one.renewal_rate_raw, 'RM 1200/quarter (synthetic)');
  assert.equal(one.mtn_start_date_raw, '01/03/2025');
  assert.equal(one.mtn_end_date_raw, '31/03/2026');
  assert.equal(one.invoice_no, 'INV-001');
  assert.equal(one.source_record_url, null);
  assert.equal(one.created_at, '2024-01-15T08:00:00.000Z');
  assert.equal(one.updated_at, '2026-01-10T09:30:00.000Z');

  const noDeal = result.records.find((r) => r.record_id === 4);
  assert.equal(noDeal.deal_id, null);
  assert.deepEqual(noDeal.product_line_items, []);
  assert.equal(noDeal.invoice_no, null);
  assertNoSensitiveData(result);
});

test('contract filters customer_id, customer_status, renewal_status and mtn_end_month work', async () => {
  const { service } = makeService();
  const byCustomer = await callOk(service, TOOL_NAMES.LIST_CONTRACTS, { customer_id: 'contact:2' });
  assert.deepEqual(byCustomer.records.map((r) => r.record_id), [2]);
  assert.equal(byCustomer.filters_applied.customer_id, 'contact:2');

  const archived = await callOk(service, TOOL_NAMES.LIST_CONTRACTS, { customer_status: 'archived' });
  assert.deepEqual(archived.records.map((r) => r.record_id), [3, 14]);

  const renewed = await callOk(service, TOOL_NAMES.LIST_CONTRACTS, { renewal_status: 'renewed' });
  assert.deepEqual(renewed.records.map((r) => r.record_id), [1, 5, 8, 10, 12]);

  const march = await callOk(service, TOOL_NAMES.LIST_CONTRACTS, { mtn_end_month: '2026-03' });
  assert.deepEqual(march.records.map((r) => r.record_id), [1, 2, 3, 6]);
  assert.equal(march.total_count, 4);
  assert.equal(march.filters_applied.mtn_end_month, '2026-03');
});

test('get_contract returns one projection and structured NOT_FOUND / INVALID_FILTER errors', async () => {
  const { service } = makeService();
  const got = await callOk(service, TOOL_NAMES.GET_CONTRACT, { contract_id: 'contract:contact:1' });
  validate(contractGetSchema, got);
  assert.equal(got.contract.contract_id, 'contract:contact:1');
  assert.equal(got.contract.deal_id, 'deal:15');
  const missing = await callErr(service, TOOL_NAMES.GET_CONTRACT, { contract_id: 'contract:contact:9999' });
  assert.equal(missing.error.code, 'NOT_FOUND');
  for (const bad of ['contract:1', 'contract:contact:0', 'contact:1']) {
    const error = await callErr(service, TOOL_NAMES.GET_CONTRACT, { contract_id: bad });
    assert.equal(error.error.code, 'INVALID_FILTER');
  }
});

test('list_deals uses latest pipeline stage per customer and reports missing deal fields as null', async () => {
  const { service } = makeService();
  const result = await callOk(service, TOOL_NAMES.LIST_DEALS, {});
  validate(dealListSchema, result);
  assert.deepEqual(result.records.map((r) => r.pipeline_id), [11, 12, 13, 14, 15, 18]);
  assert.deepEqual(result.records.map((r) => r.deal_id), ['deal:11', 'deal:12', 'deal:13', 'deal:14', 'deal:15', 'deal:18']);
  assert.equal(result.total_count, 6);
  assert.equal(result.warnings.length, 3);

  const wonByContact1 = result.records.find((r) => r.record_id === 1);
  assert.equal(wonByContact1.pipeline_id, 15);
  assert.equal(wonByContact1.current_stage, 'Won');
  const tieBreak = result.records.find((r) => r.record_id === 7);
  assert.equal(tieBreak.pipeline_id, 18, 'equal updated_at must break tie by highest id');
  assert.equal(tieBreak.current_stage, 'Won');
  assert.equal(result.records.some((r) => r.record_id === 4), false);

  assert.equal(wonByContact1.owner_id, null);
  assert.equal(wonByContact1.stage_history, null);
  assert.equal(wonByContact1.expected_close_date, null);
  assert.equal(wonByContact1.actual_close_date, null);
  assert.equal(wonByContact1.won_lost_reason, null);
  assert.equal(wonByContact1.amount_expected, null);
  assert.equal(wonByContact1.amount_contracted, null);
  assert.equal(wonByContact1.currency, null);
  assert.equal(wonByContact1.amount_type, null);
  assert.equal(wonByContact1.created_at, null);
  assert.equal(wonByContact1.stage_updated_at, '2026-01-10T09:30:00.000Z');
  assert.equal(wonByContact1.updated_at, '2026-01-10T09:30:00.000Z');
  assert.equal(wonByContact1.source_record_url, null);
  assertNoSensitiveData(result);
});

test('deal filters stage, customer_id and updated range work; get_deal handles invalid/missing', async () => {
  const { service } = makeService();
  const won = await callOk(service, TOOL_NAMES.LIST_DEALS, { stage: 'won' });
  assert.deepEqual(won.records.map((r) => r.pipeline_id), [15, 18]);
  const byCustomer = await callOk(service, TOOL_NAMES.LIST_DEALS, { customer_id: 'contact:2' });
  assert.deepEqual(byCustomer.records.map((r) => r.pipeline_id), [11]);
  const range = await callOk(service, TOOL_NAMES.LIST_DEALS, {
    updated_since: '2026-02-01T00:00:00Z',
    updated_before: '2026-03-05T00:00:00Z'
  });
  assert.deepEqual(range.records.map((r) => r.pipeline_id), [12, 13, 14]);

  const got = await callOk(service, TOOL_NAMES.GET_DEAL, { deal_id: 'deal:18' });
  validate(dealGetSchema, got);
  assert.equal(got.deal.customer_id, 'contact:7');
  assert.equal(got.deal.current_stage, 'Won');
  const missing = await callErr(service, TOOL_NAMES.GET_DEAL, { deal_id: 'deal:10' });
  assert.equal(missing.error.code, 'NOT_FOUND', 'superseded stage row is not the current deal');
  for (const bad of ['18', 'deal:0', 'win:1']) {
    const error = await callErr(service, TOOL_NAMES.GET_DEAL, { deal_id: bad });
    assert.equal(error.error.code, 'INVALID_FILTER');
  }
});

test('list_implementations exposes MTN service tracking with explicit absent go-live/acceptance fields', async () => {
  const { service } = makeService();
  const result = await callOk(service, TOOL_NAMES.LIST_IMPLEMENTATIONS, {});
  validate(implementationListSchema, result);
  assert.deepEqual(result.records.map((r) => r.service_id), [201, 202, 203, 204]);
  assert.equal(result.total_count, 4);
  assert.equal(result.warnings.length, 3);

  const first = result.records.find((r) => r.service_id === 201);
  assert.equal(first.implementation_id, 'mtn-service:201');
  assert.equal(first.customer_id, 'contact:1');
  assert.equal(first.contract_id, 'contract:contact:1');
  assert.equal(first.deal_id, 'deal:15');
  assert.equal(first.owner_id, null);
  assert.equal(first.status, 'completed');
  assert.equal(first.service_type, 'onsite');
  assert.equal(first.total_required, 4);
  assert.equal(first.completed_count, 4);
  assert.equal(first.service_start_date, '2025-03-01');
  assert.equal(first.service_end_date, '2026-03-31');
  assert.equal(first.target_go_live_date, null);
  assert.equal(first.actual_go_live_date, null);
  assert.equal(first.acceptance_status, null);
  assert.equal(first.acceptance_evidence_ref, null);
  assert.equal(first.last_updated_date_raw, '2026-01-05T10:00:00');
  assert.equal(first.milestones.length, 1);
  assert.equal(first.milestones[0].required_count, 4);
  assert.equal(first.milestones[0].actual_completion_date, null);
  assert.equal(result.records.some((r) => r.service_id === 205), false);
  assertNoSensitiveData(result);
});

test('implementation filters and get_implementation work', async () => {
  const { service } = makeService();
  const pending = await callOk(service, TOOL_NAMES.LIST_IMPLEMENTATIONS, { status: 'pending' });
  assert.deepEqual(pending.records.map((r) => r.service_id), [202]);
  const remote = await callOk(service, TOOL_NAMES.LIST_IMPLEMENTATIONS, { service_type: 'remote' });
  assert.deepEqual(remote.records.map((r) => r.service_id), [202, 204]);
  const byCustomer = await callOk(service, TOOL_NAMES.LIST_IMPLEMENTATIONS, { customer_id: 'contact:5' });
  assert.deepEqual(byCustomer.records.map((r) => r.service_id), [204]);
  assert.equal(byCustomer.records[0].total_required, null);
  assert.equal(byCustomer.records[0].completed_count, null);
  const invalid = await callErr(service, TOOL_NAMES.LIST_IMPLEMENTATIONS, { status: 'accepted' });
  assert.equal(invalid.error.code, 'INVALID_FILTER');

  const got = await callOk(service, TOOL_NAMES.GET_IMPLEMENTATION, { implementation_id: 'mtn-service:202' });
  validate(implementationGetSchema, got);
  assert.equal(got.implementation.status, 'pending');
  assert.equal(got.implementation.deal_id, 'deal:11');
  const missing = await callErr(service, TOOL_NAMES.GET_IMPLEMENTATION, { implementation_id: 'mtn-service:205' });
  assert.equal(missing.error.code, 'NOT_FOUND');
  const bad = await callErr(service, TOOL_NAMES.GET_IMPLEMENTATION, { implementation_id: 'mtn-service:x' });
  assert.equal(bad.error.code, 'INVALID_FILTER');
});

test('list_changes returns audit metadata only with allowlisted changed fields and null-record deletions', async () => {
  const { service } = makeService();
  const result = await callOk(service, TOOL_NAMES.LIST_CHANGES, {});
  validate(changeListSchema, result);
  assert.deepEqual(result.records.map((r) => r.event_id), [301, 302, 303, 304, 306, 307]);
  assert.equal(result.total_count, 6);
  assert.equal(result.warnings.length, 2);

  const created = result.records.find((r) => r.event_id === 301);
  assert.equal(created.change_id, 'change:301');
  assert.equal(created.customer_id, 'contact:1');
  assert.equal(created.action, 'CREATE');
  assert.deepEqual(created.changed_fields, ['ACCT NO', 'CLINIC NAME']);
  assert.equal(created.history_scope, 'audit_metadata_only');
  assert.equal(created.source_payloads_excluded, true);

  const updated = result.records.find((r) => r.event_id === 302);
  assert.deepEqual(updated.changed_fields, ['CUSTOMER STATUS 2']);
  const renewal = result.records.find((r) => r.event_id === 303);
  assert.deepEqual(renewal.changed_fields, ['RENEWAL STATUS 2']);
  const deletion = result.records.find((r) => r.event_id === 304);
  assert.equal(deletion.record_id, null);
  assert.equal(deletion.customer_id, null);
  assert.equal(deletion.action, 'DELETE');
  assert.deepEqual(deletion.changed_fields, []);
  assert.equal(result.records.some((r) => r.event_id === 305), false);
  for (const field of APPROVED_CHANGED_FIELDS) {
    assert.equal(typeof field, 'string');
  }
  assertNoSensitiveData(result);
});

test('change filters action, customer_id and occurred range work', async () => {
  const { service } = makeService();
  const deleted = await callOk(service, TOOL_NAMES.LIST_CHANGES, { action: 'DELETE' });
  assert.deepEqual(deleted.records.map((r) => r.event_id), [304]);
  const customer = await callOk(service, TOOL_NAMES.LIST_CHANGES, { customer_id: 'contact:1' });
  assert.deepEqual(customer.records.map((r) => r.event_id), [301, 302]);
  const since = await callOk(service, TOOL_NAMES.LIST_CHANGES, {
    occurred_since: '2026-01-20T18:00:00+08:00',
    occurred_before: '2026-02-21T00:00:00Z'
  });
  assert.deepEqual(since.records.map((r) => r.event_id), [303, 304, 306]);
  const invalidAction = await callErr(service, TOOL_NAMES.LIST_CHANGES, { action: 'ARCHIVE' });
  assert.equal(invalidAction.error.code, 'INVALID_FILTER');
});

test('export mapping template paginates customers with blank Xero columns and explicit status', async () => {
  const { service } = makeService();
  const result = await callOk(service, TOOL_NAMES.EXPORT_MAPPING_TEMPLATE, {});
  validate(mappingListSchema, result);
  assert.equal(result.template_version, '1.0');
  assert.deepEqual(result.template_columns, [...MAPPING_TEMPLATE_COLUMNS]);
  assert.equal(result.total_count, 14);
  assert.equal(result.records.length, 14);
  assert.equal(result.warnings.length, 2);
  for (const row of result.records) {
    assert.match(row.customer_id, /^contact:\d+$/);
    assert.equal(row.xero_contact_id, null);
    assert.equal(row.xero_tenant_id, null);
    assert.equal(row.mapping_status, 'unmatched');
    assert.equal(row.effective_from, null);
    assert.equal(row.effective_to, null);
    assert.equal(row.evidence_reference, null);
    assert.equal(row.confirmed_by, null);
    assert.equal(row.confirmed_at, null);
    assert.equal(row.notes, null);
  }
  assert.equal(result.records.some((r) => r.record_id === 9001), false);
  const filtered = await callOk(service, TOOL_NAMES.EXPORT_MAPPING_TEMPLATE, { group: 'Acme Group' });
  assert.deepEqual(filtered.records.map((r) => r.record_id), [1, 2, 6]);
});

test('invalid filters are rejected for every list tool without echoing raw values', async () => {
  const { service } = makeService();
  const cases = [
    [TOOL_NAMES.LIST_CUSTOMERS, { unknown_filter: 'x' }],
    [TOOL_NAMES.LIST_CUSTOMERS, { limit: 0 }],
    [TOOL_NAMES.LIST_CUSTOMERS, { limit: 501 }],
    [TOOL_NAMES.LIST_CUSTOMERS, { limit: '10' }],
    [TOOL_NAMES.LIST_CUSTOMERS, { search: '' }],
    [TOOL_NAMES.LIST_CUSTOMERS, { updated_since: '20/01/2026' }],
    [TOOL_NAMES.LIST_CUSTOMERS, { updated_since: '2026-02-30T00:00:00Z' }],
    [TOOL_NAMES.LIST_CUSTOMERS, { updated_since: '2026-02-01T00:00:00Z', updated_before: '2026-02-01T00:00:00Z' }],
    [TOOL_NAMES.LIST_CUSTOMERS, { updated_since: '2026-02-02T00:00:00Z', updated_before: '2026-02-01T00:00:00Z' }],
    [TOOL_NAMES.LIST_CUSTOMERS, { cursor: 'not-a-valid-cursor' }],
    [TOOL_NAMES.LIST_CUSTOMERS, { cursor: encodeCursor('deals', 5) }],
    [TOOL_NAMES.LIST_CUSTOMERS, { customer_id: 'contact:1' }],
    [TOOL_NAMES.LIST_CONTRACTS, { mtn_end_month: '2026-13' }],
    [TOOL_NAMES.LIST_CONTRACTS, { mtn_end_month: '2026-3' }],
    [TOOL_NAMES.LIST_CONTRACTS, { customer_id: '42' }],
    [TOOL_NAMES.LIST_CONTRACTS, { status: 'Active' }],
    [TOOL_NAMES.LIST_DEALS, { stage: '' }],
    [TOOL_NAMES.LIST_DEALS, { customer_id: 'contact:0' }],
    [TOOL_NAMES.LIST_DEALS, { occurred_since: '2026-01-01T00:00:00Z' }],
    [TOOL_NAMES.LIST_IMPLEMENTATIONS, { status: 'completed ' }],
    [TOOL_NAMES.LIST_IMPLEMENTATIONS, { service_type: 'hybrid' }],
    [TOOL_NAMES.LIST_CHANGES, { action: 'create' }],
    [TOOL_NAMES.LIST_CHANGES, { updated_since: '2026-01-01T00:00:00Z' }],
    [TOOL_NAMES.EXPORT_MAPPING_TEMPLATE, { xero_contact_id: 'abc' }],
    [TOOL_NAMES.LIST_CUSTOMERS, []],
    [TOOL_NAMES.LIST_DEALS, 'not-an-object']
  ];
  for (const [tool, args] of cases) {
    const error = await callErr(service, tool, args);
    assert.equal(error.ok, false);
    assert.equal(error.error.code, 'INVALID_FILTER', `expected INVALID_FILTER for ${tool} ${JSON.stringify(args)} got ${JSON.stringify(error)}`);
    assert.equal(typeof error.error.message, 'string');
    assert.equal(error.error.request_id, error.request_id);
    assert.equal(JSON.stringify(error).includes('not-a-valid-cursor'), false);
  }
});

test('invalid cursor payload shapes and tampered versions are rejected', async () => {
  const { service } = makeService();
  const badCursors = [
    Buffer.from(JSON.stringify({ v: 2, k: 'customers', a: 5 })).toString('base64url'),
    Buffer.from(JSON.stringify({ v: 1, k: 'customers', a: 0 })).toString('base64url'),
    Buffer.from(JSON.stringify({ v: 1, k: 'customers', a: -1 })).toString('base64url'),
    Buffer.from(JSON.stringify({ v: 1, k: 'customers', a: '5' })).toString('base64url'),
    Buffer.from(JSON.stringify({ v: 1, k: 'customers', a: 1.5 })).toString('base64url'),
    Buffer.from('not json').toString('base64url')
  ];
  for (const cursor of badCursors) {
    const error = await callErr(service, TOOL_NAMES.LIST_CUSTOMERS, { cursor });
    assert.equal(error.error.code, 'INVALID_FILTER');
  }
});

test('unknown tool and audit logging do not leak raw filter values or secrets', async () => {
  const { service, logs } = makeService();
  const error = await callErr(service, 'crm_execute_sql', { sql: 'DROP TABLE contacts' });
  assert.equal(error.error.code, 'INVALID_FILTER');
  const ok = await callOk(service, TOOL_NAMES.LIST_CUSTOMERS, { search: 'acme', status: 'Active', limit: 5 });
  assert.equal(ok.records.length, 3, 'fixture rows 1, 2 and 6 match acme + Active');
  const failed = await callErr(service, TOOL_NAMES.LIST_CONTRACTS, { mtn_end_month: '2026-13' });
  assert.equal(failed.error.code, 'INVALID_FILTER');
  assert.equal(logs.length, 3);
  const serialized = JSON.stringify(logs);
  assert.equal(serialized.includes('DROP TABLE'), false);
  assert.equal(serialized.includes('acme'), false);
  assert.equal(serialized.includes('2026-13'), false);
  for (const log of logs) {
    assert.equal(log.entity, 'Medexone');
    assert.equal(typeof log.actor, 'string');
    assert.equal(typeof log.tool, 'string');
    assert.equal(typeof log.request_id, 'string');
    assert.equal(typeof log.duration_ms, 'number');
    assert.ok(['success', 'error'].includes(log.outcome));
  }
  assert.equal(logs[0].outcome, 'error');
  assert.equal(logs[0].error_code, 'INVALID_FILTER');
  assert.equal(logs[1].outcome, 'success');
  assert.equal(logs[1].record_count, 3);
  assert.equal(logs[2].outcome, 'error');
});
