import assert from 'node:assert/strict';
import test from 'node:test';
import { MAPPING_TEMPLATE_COLUMNS, TOOL_NAMES } from '../src/constants.js';
import { callErr, callOk, makeService } from './helpers.js';

/**
 * Acceptance checks executed on the synthetic fixture only.
 * Live-source acceptance checks remain blocked until an owner-approved
 * read-only database credential exists (see TEST_REPORT.md).
 */

test('acceptance links: contract, deal, implementation, change and mapping records resolve to visible Medexone records', async () => {
  const { service } = makeService();

  const customers = await callOk(service, TOOL_NAMES.LIST_CUSTOMERS, { limit: 500 });
  const customerIds = new Set(customers.records.map((c) => c.customer_id));
  assert.equal(customerIds.size, 14);
  assert.equal(customers.records.every((c) => c.xero_contact_id === null && c.xero_mapping_status === 'no_mapping_source'), true);

  const deals = await callOk(service, TOOL_NAMES.LIST_DEALS, { limit: 500 });
  const dealByCustomer = new Map();
  for (const deal of deals.records) {
    assert.equal(customerIds.has(deal.customer_id), true, `deal ${deal.deal_id} references unknown customer`);
    assert.equal(deal.deal_id, `deal:${deal.pipeline_id}`);
    assert.equal(deal.customer_id, `contact:${deal.record_id}`);
    assert.equal(dealByCustomer.has(deal.customer_id), false, 'one current deal per customer');
    dealByCustomer.set(deal.customer_id, deal.deal_id);
  }

  const contracts = await callOk(service, TOOL_NAMES.LIST_CONTRACTS, { limit: 500 });
  const contractIds = new Set(contracts.records.map((c) => c.contract_id));
  assert.equal(contracts.records.length, customers.records.length);
  for (const contract of contracts.records) {
    assert.equal(customerIds.has(contract.customer_id), true, `contract ${contract.contract_id} references unknown customer`);
    assert.equal(contract.contract_id, `contract:${contract.customer_id}`);
    assert.equal(contract.deal_id, dealByCustomer.get(contract.customer_id) ?? null);
  }

  const implementations = await callOk(service, TOOL_NAMES.LIST_IMPLEMENTATIONS, { limit: 500 });
  for (const impl of implementations.records) {
    assert.equal(customerIds.has(impl.customer_id), true, `implementation ${impl.implementation_id} references unknown customer`);
    assert.equal(contractIds.has(impl.contract_id), true, `implementation ${impl.implementation_id} references unknown contract`);
    assert.equal(impl.deal_id, dealByCustomer.get(impl.customer_id) ?? null);
    assert.equal(impl.contract_id, `contract:${impl.customer_id}`);
  }

  const changes = await callOk(service, TOOL_NAMES.LIST_CHANGES, { limit: 500 });
  for (const change of changes.records) {
    if (change.record_id !== null) {
      assert.equal(customerIds.has(change.customer_id), true, `change ${change.change_id} references unknown customer`);
      assert.equal(change.customer_id, `contact:${change.record_id}`);
    } else {
      assert.equal(change.customer_id, null);
    }
  }

  const mapping = await callOk(service, TOOL_NAMES.EXPORT_MAPPING_TEMPLATE, { limit: 500 });
  assert.deepEqual(mapping.template_columns, [...MAPPING_TEMPLATE_COLUMNS]);
  assert.deepEqual(mapping.records.map((r) => r.customer_id), customers.records.map((c) => c.customer_id));
  for (const row of mapping.records) {
    assert.equal(row.xero_contact_id, null);
    assert.equal(row.xero_tenant_id, null);
    assert.equal(row.mapping_status, 'unmatched');
  }
});

test('acceptance access: entity and tenant selector arguments are rejected and cannot widen scope beyond Medexone', async () => {
  const { service } = makeService();
  const metadata = await callOk(service, TOOL_NAMES.METADATA, {});
  assert.equal(metadata.approved_entity, 'Medexone');

  const listTools = [
    TOOL_NAMES.LIST_CUSTOMERS,
    TOOL_NAMES.LIST_CONTRACTS,
    TOOL_NAMES.LIST_DEALS,
    TOOL_NAMES.LIST_IMPLEMENTATIONS,
    TOOL_NAMES.LIST_CHANGES,
    TOOL_NAMES.EXPORT_MAPPING_TEMPLATE
  ];
  for (const tool of listTools) {
    for (const args of [{ entity: 'OtherEntity' }, { entity_id: 'REG-OTHER' }, { tenant_id: 'other' }, { approved_entity: 'OtherEntity' }]) {
      const error = await callErr(service, tool, args);
      assert.equal(error.error.code, 'INVALID_FILTER', `${tool} must reject ${JSON.stringify(args)}`);
    }
  }

  const getCases = [
    [TOOL_NAMES.GET_CUSTOMER, { customer_id: 'contact:1', entity: 'OtherEntity' }],
    [TOOL_NAMES.GET_CONTRACT, { contract_id: 'contract:contact:1', entity_id: 'REG-OTHER' }],
    [TOOL_NAMES.GET_DEAL, { deal_id: 'deal:15', tenant_id: 'other' }],
    [TOOL_NAMES.GET_IMPLEMENTATION, { implementation_id: 'mtn-service:201', entity: 'OtherEntity' }],
    [TOOL_NAMES.METADATA, { entity: 'OtherEntity' }]
  ];
  for (const [tool, args] of getCases) {
    const error = await callErr(service, tool, args);
    assert.equal(error.error.code, 'INVALID_FILTER', `${tool} must reject entity selector`);
  }

  // Other-entity records remain invisible even through direct IDs and searches.
  assert.equal((await callOk(service, TOOL_NAMES.LIST_CUSTOMERS, { limit: 500 })).records.some((r) => r.record_id >= 9000), false);
  assert.equal((await callErr(service, TOOL_NAMES.GET_CUSTOMER, { customer_id: 'contact:9001' })).error.code, 'NOT_FOUND');
  assert.equal((await callOk(service, TOOL_NAMES.LIST_CUSTOMERS, { search: 'Other Entity' })).total_count, 0);
});
