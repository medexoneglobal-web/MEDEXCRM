import assert from 'node:assert/strict';
import test from 'node:test';
import { TOOL_NAMES } from '../src/constants.js';
import { callOk, loadRawFixture, makeService } from './helpers.js';

/**
 * Reconciliation and representative-record checks.
 *
 * IMPORTANT: These checks use the synthetic fixture as an independent source
 * (raw fixture JSON computed WITHOUT importing connector repositories/mappers)
 * because the live read-only database credential does not exist yet. Live
 * record checks and live period reconciliation are BLOCKED until the database
 * owner applies sql/001..003 and enables the medexone_crm_mcp_ro login
 * securely. No real customer data or identifiers appear in this file.
 */

const raw = loadRawFixture();
const APPROVED_ENTITY = String(raw.entity ?? 'MEDEXONE').toUpperCase();

function isVisibleCustomerRow(row) {
  const entity = String(row._entity ?? APPROVED_ENTITY).toUpperCase();
  return entity === APPROVED_ENTITY;
}

function visibleRawCustomers() {
  return raw.customers.filter(isVisibleCustomerRow);
}

function rawCustomer(recordId) {
  return visibleRawCustomers().find((c) => Number(c.record_id) === recordId);
}

function rawLatestStages() {
  const latest = new Map();
  for (const ps of raw.pipeline_stages) {
    const key = Number(ps.contact_id);
    const current = latest.get(key);
    if (!current) {
      latest.set(key, ps);
      continue;
    }
    const newTime = Date.parse(ps.updated_at);
    const oldTime = Date.parse(current.updated_at);
    if (newTime > oldTime || (newTime === oldTime && Number(ps.id) > Number(current.id))) {
      latest.set(key, ps);
    }
  }
  return [...latest.values()];
}

function rawDealFor(recordId) {
  const visibleIds = new Set(visibleRawCustomers().map((c) => Number(c.record_id)));
  return rawLatestStages().find((ps) => Number(ps.contact_id) === recordId && visibleIds.has(Number(ps.contact_id)));
}

function rawDdMmYyyyMonth(rawText) {
  if (typeof rawText !== 'string') return null;
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(rawText.trim());
  return m ? `${m[3]}-${m[2]}` : null;
}

test('five representative records match independent raw-fixture derivation (fixture-only; live check blocked)', async () => {
  const { service } = makeService();

  // 1) Customer with normal values and sensitive source keys that must never leak.
  const customer2Raw = rawCustomer(2);
  const customer2 = (await callOk(service, TOOL_NAMES.GET_CUSTOMER, { customer_id: 'contact:2' })).customer;
  assert.equal(customer2.customer_id, `contact:${customer2Raw.record_id}`);
  assert.equal(customer2.record_id, customer2Raw.record_id);
  assert.equal(customer2.acct_no, customer2Raw.acct_no);
  assert.equal(customer2.customer_name, customer2Raw.customer_name);
  assert.equal(customer2.legal_name, customer2Raw.legal_name);
  assert.equal(customer2.entity_id, customer2Raw.entity_id);
  assert.equal(customer2.certificate_no, customer2Raw.certificate_no);
  assert.equal(customer2.group_name, customer2Raw.group_name);
  assert.equal(customer2.state, customer2Raw.state);
  assert.equal(customer2.customer_type, customer2Raw.customer_type);
  assert.equal(customer2.product, customer2Raw.product);
  assert.equal(customer2.product_type, customer2Raw.product_type);
  assert.equal(customer2.dealer_case, customer2Raw.dealer_case);
  assert.equal(customer2.customer_status, customer2Raw.customer_status);
  assert.equal(customer2.renewal_status, customer2Raw.renewal_status);
  assert.equal(customer2.status_renewal, customer2Raw.status_renewal);
  assert.equal(customer2.is_archived, false);
  assert.equal(customer2.is_deleted, false);
  assert.equal(customer2.parent_billing_customer_id, null);
  assert.equal(customer2.xero_contact_id, null);
  assert.equal(customer2.xero_mapping_status, 'no_mapping_source');
  assert.equal(customer2.source_record_url, null);
  assert.equal(customer2.created_at, customer2Raw.source_created_at);
  assert.equal(customer2.updated_at, customer2Raw.source_updated_at);
  const customer2Json = JSON.stringify(customer2);
  for (const key of ['Contact Name', 'PHONE', 'EMAIL ID MAIN', 'PASSWORD/PASSPHRASE', 'INFO']) {
    assert.equal(customer2Json.includes(String(customer2Raw[key])), false, `customer projection leaked raw ${key}`);
  }
  assert.equal(customer2Json.includes('EMAIL ID MAIN'), false);
  assert.equal(customer2Json.includes('PASSWORD/PASSPHRASE'), false);

  // 2) Customer with all-absent optional values (explicit null semantics).
  const customer4Raw = rawCustomer(4);
  const customer4 = (await callOk(service, TOOL_NAMES.GET_CUSTOMER, { customer_id: 'contact:4' })).customer;
  assert.equal(customer4.acct_no, customer4Raw.acct_no);
  assert.equal(customer4.customer_name, customer4Raw.customer_name);
  for (const field of ['legal_name', 'entity_id', 'certificate_no', 'group_name', 'state', 'customer_type', 'product', 'product_type', 'dealer_case', 'customer_status', 'renewal_status', 'status_renewal']) {
    assert.equal(customer4[field], customer4Raw[field] ?? null, `${field} must be null`);
  }
  assert.equal(customer4.is_archived, null);
  assert.equal(customer4.created_at, null);
  assert.equal(customer4.updated_at, customer4Raw.source_updated_at);

  // 3) Deal from the latest pipeline stage row (tie-break by highest id).
  const dealRaw = rawDealFor(7);
  assert.equal(Number(dealRaw.id), 18, 'independent derivation must pick pipeline row 18 for contact 7');
  assert.equal(Number(dealRaw.contact_id), 7);
  const customer7Raw = rawCustomer(7);
  const deal = (await callOk(service, TOOL_NAMES.GET_DEAL, { deal_id: 'deal:18' })).deal;
  assert.equal(deal.deal_id, `deal:${dealRaw.id}`);
  assert.equal(deal.pipeline_id, Number(dealRaw.id));
  assert.equal(deal.customer_id, `contact:${dealRaw.contact_id}`);
  assert.equal(deal.record_id, Number(dealRaw.contact_id));
  assert.equal(deal.acct_no, customer7Raw.acct_no);
  assert.equal(deal.customer_name, customer7Raw.customer_name);
  assert.equal(deal.legal_name, customer7Raw.legal_name);
  assert.equal(deal.group_name, customer7Raw.group_name);
  assert.equal(deal.product, customer7Raw.product ?? null);
  assert.equal(deal.current_stage, dealRaw.stage);
  assert.equal(deal.stage_updated_at, dealRaw.updated_at);
  assert.equal(deal.updated_at, dealRaw.updated_at);
  assert.equal(deal.created_at, null);
  for (const field of ['owner_id', 'stage_history', 'expected_close_date', 'actual_close_date', 'won_lost_reason', 'amount_expected', 'amount_contracted', 'currency', 'amount_type', 'source_record_url']) {
    assert.equal(deal[field], null, `${field} must be null because the source does not store it`);
  }

  // 4) Contract projection for a customer row (no separate contract table exists).
  const contractRaw = rawCustomer(5);
  const contractDeal = rawDealFor(5);
  const contract = (await callOk(service, TOOL_NAMES.GET_CONTRACT, { contract_id: 'contract:contact:5' })).contract;
  assert.equal(contract.contract_id, 'contract:contact:5');
  assert.equal(contract.customer_id, 'contact:5');
  assert.equal(contract.deal_id, `deal:${contractDeal.id}`);
  assert.equal(contract.acct_no, contractRaw.acct_no);
  assert.equal(contract.customer_name, contractRaw.customer_name);
  assert.equal(contract.legal_name, contractRaw.legal_name);
  assert.equal(contract.product, contractRaw.product);
  assert.equal(contract.product_type, contractRaw.product_type);
  assert.equal(contract.dealer_case, contractRaw.dealer_case ?? null);
  assert.equal(contract.quantity_raw, contractRaw.quantity_raw);
  assert.deepEqual(contract.product_line_items, [
    {
      product: contractRaw.product,
      product_type: contractRaw.product_type,
      dealer_case: contractRaw.dealer_case ?? null,
      quantity_raw: contractRaw.quantity_raw
    }
  ]);
  assert.equal(contract.customer_status, contractRaw.customer_status);
  assert.equal(contract.renewal_status, contractRaw.renewal_status);
  assert.equal(contract.is_archived, contractRaw.customer_status.toLowerCase() === 'archived');
  assert.equal(contract.mtn_start_date_raw, contractRaw.mtn_start_date_raw);
  assert.equal(contract.mtn_end_date_raw, contractRaw.mtn_end_date_raw);
  assert.equal(contract.hybrid_end_date_raw, contractRaw.hybrid_end_date_raw);
  assert.equal(contract.cms_install_live_date_raw, contractRaw.cms_install_live_date_raw);
  assert.equal(contract.einvoice_po_rcvd_date_raw, contractRaw.einvoice_po_rcvd_date_raw);
  assert.equal(contract.invoice_no, contractRaw.invoice_no);
  assert.equal(contract.renewal_rate_raw, contractRaw.renewal_rate_raw);
  assert.equal(contract.created_at, contractRaw.source_created_at);
  assert.equal(contract.updated_at, contractRaw.source_updated_at);
  assert.deepEqual(contract.amendment_refs, []);
  for (const field of ['version', 'billing_start_date', 'billing_frequency', 'unit_price', 'discounts', 'tax_treatment', 'currency', 'monthly_value', 'annual_value', 'total_value', 'cancellation_effective_date', 'source_record_url']) {
    assert.equal(contract[field], null, `${field} must be null because the source does not store it`);
  }
  assert.equal(JSON.stringify(contract).includes(String(contractRaw.INFO)), false, 'contract projection leaked raw INFO');

  // 5) Implementation projection derived from an MTN service-tracking row.
  const serviceRaw = raw.mtn_services.find((s) => Number(s.service_id) === 202);
  assert.ok(serviceRaw);
  const implementation = (await callOk(service, TOOL_NAMES.GET_IMPLEMENTATION, { implementation_id: 'mtn-service:202' })).implementation;
  assert.equal(implementation.implementation_id, `mtn-service:${serviceRaw.service_id}`);
  assert.equal(implementation.service_id, Number(serviceRaw.service_id));
  assert.equal(implementation.customer_id, `contact:${serviceRaw.contact_id}`);
  assert.equal(implementation.contract_id, `contract:contact:${serviceRaw.contact_id}`);
  assert.equal(implementation.deal_id, `deal:${rawDealFor(Number(serviceRaw.contact_id)).id}`);
  assert.equal(implementation.acct_no, serviceRaw.acct_no);
  assert.equal(implementation.clinic_name, serviceRaw.clinic_name);
  assert.equal(implementation.service_type, serviceRaw.service_type);
  assert.equal(implementation.status, serviceRaw.status);
  assert.equal(implementation.total_required, serviceRaw.total_mtn_required);
  assert.equal(implementation.completed_count, serviceRaw.mtn_completed_count);
  assert.equal(implementation.service_start_date, serviceRaw.service_start_date);
  assert.equal(implementation.service_end_date, serviceRaw.service_end_date);
  assert.equal(implementation.last_updated_date_raw, serviceRaw.last_updated_date_raw);
  assert.equal(implementation.created_at, serviceRaw.created_at);
  assert.equal(implementation.updated_at, serviceRaw.updated_at);
  assert.deepEqual(implementation.milestones, [
    {
      milestone_id: 'mtn-service-visits',
      name: 'MTN service visits',
      status: serviceRaw.status,
      required_count: serviceRaw.total_mtn_required,
      completed_count: serviceRaw.mtn_completed_count,
      target_start_date: serviceRaw.service_start_date,
      target_end_date: serviceRaw.service_end_date,
      actual_completion_date: null
    }
  ]);
  for (const field of ['owner_id', 'target_go_live_date', 'actual_go_live_date', 'acceptance_status', 'acceptance_evidence_ref', 'source_record_url']) {
    assert.equal(implementation[field], null, `${field} must be null because the source does not store it`);
  }
});

test('fixed-period contract count reconciles to independent source count; monetary totals are unavailable by currency/tax basis', async () => {
  const { service } = makeService();
  const periodMonth = '2026-03';

  // Independent computation directly from raw fixture rows.
  const expectedContracts = visibleRawCustomers()
    .filter((row) => rawDdMmYyyyMonth(row.mtn_end_date_raw) === periodMonth)
    .map((row) => Number(row.record_id))
    .sort((a, b) => a - b);
  assert.deepEqual(expectedContracts, [1, 2, 3, 6]);

  const result = await callOk(service, TOOL_NAMES.LIST_CONTRACTS, { mtn_end_month: periodMonth, limit: 500 });
  const connectorIds = result.records.map((r) => r.record_id);
  assert.deepEqual(connectorIds, expectedContracts);
  assert.equal(result.total_count, expectedContracts.length);
  assert.equal(result.total_count, 4);
  assert.equal(result.filters_applied.mtn_end_month, periodMonth);
  assert.equal(result.has_more, false);

  // Monetary totals by currency and tax basis: source stores no structured
  // amount/currency/tax-basis fields, so totals cannot be computed. Explain the
  // difference instead of inventing values: CRM projection totals are null and
  // must not be treated as Xero posted revenue.
  const totalsByCurrency = {};
  const taxBases = new Set();
  let recordsWithCurrency = 0;
  let recordsWithMonetaryValue = 0;
  for (const record of result.records) {
    assert.equal(record.currency, null);
    assert.equal(record.tax_treatment, null);
    assert.equal(record.unit_price, null);
    assert.equal(record.monthly_value, null);
    assert.equal(record.annual_value, null);
    assert.equal(record.total_value, null);
    assert.equal(typeof record.renewal_rate_raw === 'string' || record.renewal_rate_raw === null, true);
    if (record.currency !== null) recordsWithCurrency += 1;
    if (record.monthly_value !== null || record.annual_value !== null || record.total_value !== null) recordsWithMonetaryValue += 1;
    taxBases.add(record.tax_treatment);
  }
  assert.equal(recordsWithCurrency, 0);
  assert.equal(recordsWithMonetaryValue, 0);
  assert.deepEqual(totalsByCurrency, {});
  assert.deepEqual([...taxBases], [null]);
  assert.ok(result.warnings.some((w) => w.includes('unit_price, discounts, tax_treatment, currency')));
  const metadata = await callOk(service, TOOL_NAMES.METADATA, {});
  assert.equal(metadata.monetary_semantics.currency, null);
  assert.equal(metadata.monetary_semantics.tax_basis, null);
  assert.ok(metadata.monetary_semantics.summary.includes('CRM values are not posted revenue'));
  // Independent source has no monetary columns at all on any visible customer row.
  for (const row of visibleRawCustomers()) {
    for (const key of Object.keys(row)) {
      assert.equal(/amount|currency|price|discount|monthly_value|annual_value|total_value/i.test(key), false, `unexpected raw monetary key ${key}`);
    }
  }
});

test('fixed-period deal counts and stage mix reconcile to independent latest-stage derivation', async () => {
  const { service } = makeService();
  const period = {
    updated_since: '2026-01-01T00:00:00Z',
    updated_before: '2026-04-01T00:00:00Z'
  };
  const startMs = Date.parse(period.updated_since);
  const endMs = Date.parse(period.updated_before);

  const visibleIds = new Set(visibleRawCustomers().map((c) => Number(c.record_id)));
  const expectedInPeriod = rawLatestStages()
    .filter((ps) => visibleIds.has(Number(ps.contact_id)))
    .filter((ps) => {
      const ms = Date.parse(ps.updated_at);
      return ms >= startMs && ms < endMs;
    })
    .map((ps) => ({ pipeline_id: Number(ps.id), stage: ps.stage }))
    .sort((a, b) => a.pipeline_id - b.pipeline_id);
  assert.equal(expectedInPeriod.length, 6);

  const expectedByStage = {};
  for (const deal of expectedInPeriod) {
    expectedByStage[deal.stage] = (expectedByStage[deal.stage] ?? 0) + 1;
  }
  assert.deepEqual(expectedByStage, { Demo: 1, Lead: 1, Lost: 1, Quotation: 1, Won: 2 });

  const result = await callOk(service, TOOL_NAMES.LIST_DEALS, { ...period, limit: 500 });
  assert.deepEqual(result.records.map((r) => r.pipeline_id), expectedInPeriod.map((d) => d.pipeline_id));
  assert.equal(result.total_count, expectedInPeriod.length);
  assert.equal(result.filters_applied.updated_since, '2026-01-01T00:00:00.000Z');
  assert.equal(result.filters_applied.updated_before, '2026-04-01T00:00:00.000Z');

  const connectorByStage = {};
  for (const deal of result.records) {
    connectorByStage[deal.current_stage] = (connectorByStage[deal.current_stage] ?? 0) + 1;
    assert.equal(deal.amount_expected, null);
    assert.equal(deal.amount_contracted, null);
    assert.equal(deal.currency, null);
    assert.equal(deal.amount_type, null);
  }
  assert.deepEqual(connectorByStage, expectedByStage);

  // Per-stage filtered counts must equal the independent stage breakdown.
  for (const [stage, expectedCount] of Object.entries(expectedByStage)) {
    const filtered = await callOk(service, TOOL_NAMES.LIST_DEALS, { ...period, stage, limit: 500 });
    assert.equal(filtered.total_count, expectedCount, `stage ${stage}`);
    assert.equal(filtered.records.every((d) => d.current_stage.toLowerCase() === stage.toLowerCase()), true);
  }

  // Boundary: record 14 updated exactly at 2026-03-01T00:00:00Z is included at lower bound
  // and excluded when that instant is used as the exclusive upper bound.
  const boundary = await callOk(service, TOOL_NAMES.LIST_DEALS, {
    updated_since: '2026-02-01T00:00:00Z',
    updated_before: '2026-03-01T00:00:00Z',
    limit: 500
  });
  const expectedBoundary = rawLatestStages()
    .filter((ps) => visibleIds.has(Number(ps.contact_id)))
    .filter((ps) => {
      const ms = Date.parse(ps.updated_at);
      return ms >= Date.parse('2026-02-01T00:00:00Z') && ms < Date.parse('2026-03-01T00:00:00Z');
    })
    .map((ps) => Number(ps.id))
    .sort((a, b) => a - b);
  assert.deepEqual(expectedBoundary, [12, 13]);
  assert.deepEqual(boundary.records.map((r) => r.pipeline_id), expectedBoundary);

  // Deals carry no structured monetary fields and cannot be reconciled as posted revenue.
  assert.ok(result.warnings.some((w) => w.includes('amounts, currency and recurring/one-off classification are not stored')));
});

test('Xero mapping reconciliation reports zero held mappings, unresolved worksheet and no name auto-confirmation', async () => {
  const { service } = makeService();
  const expectedCustomers = visibleRawCustomers().length;
  const template = await callOk(service, TOOL_NAMES.EXPORT_MAPPING_TEMPLATE, { limit: 500 });
  assert.equal(template.total_count, expectedCustomers);
  assert.equal(template.records.length, expectedCustomers);
  assert.equal(template.records.filter((r) => r.mapping_status === 'unmatched').length, expectedCustomers);
  assert.equal(template.records.filter((r) => r.xero_contact_id !== null).length, 0);
  assert.equal(template.records.filter((r) => r.mapping_status === 'confirmed').length, 0);

  const customers = await callOk(service, TOOL_NAMES.LIST_CUSTOMERS, { limit: 500 });
  assert.equal(customers.records.filter((c) => c.xero_contact_id !== null).length, 0);
  assert.equal(customers.records.every((c) => c.parent_billing_customer_id === null), true);

  // Shared legal_name is only a hint: rows 1 and 2 share Acme Health Sdn Bhd but
  // must never be auto-grouped or auto-confirmed as one Xero contact.
  const acme = customers.records.filter((c) => c.legal_name === 'Acme Health Sdn Bhd');
  assert.deepEqual(acme.map((c) => c.record_id).sort((a, b) => a - b), [1, 2]);
  assert.equal(acme.every((c) => c.xero_contact_id === null && c.parent_billing_customer_id === null), true);

  const metadata = await callOk(service, TOOL_NAMES.METADATA, {});
  assert.equal(metadata.xero_mapping.available, false);
  assert.equal(metadata.xero_mapping.auto_confirm_by_name, false);
  assert.equal(metadata.xero_mapping.status, 'no_mapping_source');
  assert.ok(template.warnings.some((w) => w.includes('Never auto-confirm a Xero match solely by customer name')));
});
