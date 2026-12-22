import assert from 'node:assert/strict';
import test from 'node:test';
import { TOOL_NAMES } from '../src/constants.js';
import { encodeCursor } from '../src/cursor.js';
import { callErr, callOk, loadRawFixture, makeService } from './helpers.js';

async function collectAll(service, tool, baseArgs, idField) {
  const pages = [];
  let cursor = null;
  let guard = 0;
  do {
    const args = cursor ? { ...baseArgs, cursor } : { ...baseArgs };
    const result = await callOk(service, tool, args);
    pages.push(result);
    cursor = result.next_cursor;
    guard += 1;
    assert.ok(guard <= 50, 'pagination loop guard exceeded');
  } while (cursor);
  const ids = pages.flatMap((p) => p.records.map((r) => r[idField]));
  return { pages, ids };
}

test('list_customers paginates across more than two pages with no duplicates or omissions', async () => {
  const { service } = makeService();
  const { pages, ids } = await collectAll(service, TOOL_NAMES.LIST_CUSTOMERS, { limit: 4 }, 'record_id');
  assert.equal(pages.length, 4);
  assert.deepEqual(pages.map((p) => p.records.length), [4, 4, 4, 2]);
  assert.deepEqual(pages.map((p) => p.has_more), [true, true, true, false]);
  assert.deepEqual(pages.map((p) => p.next_cursor !== null), [true, true, true, false]);
  assert.deepEqual(ids, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
  assert.equal(new Set(ids).size, ids.length);
  for (const page of pages) {
    assert.equal(page.total_count, 14);
    assert.equal(page.truncated, false);
    assert.equal(page.total_count_scope.includes('excluding cursor'), true);
    assert.equal(typeof page.request_id, 'string');
    assert.equal(page.source_as_of, '2026-03-15T00:00:00.000Z');
  }
  assert.deepEqual(
    pages.map((p) => p.filters_applied.after_record_id),
    [null, 4, 8, 12]
  );
});

test('filtered pagination with limit 1 returns ten distinct Active customers', async () => {
  const { service } = makeService();
  const { pages, ids } = await collectAll(service, TOOL_NAMES.LIST_CUSTOMERS, { status: 'Active', limit: 1 }, 'record_id');
  assert.equal(pages.length, 10);
  assert.deepEqual(ids, [1, 2, 5, 6, 7, 8, 10, 11, 12, 13]);
  assert.equal(new Set(ids).size, 10);
  assert.equal(pages.every((p) => p.total_count === 10), true);
  assert.equal(pages.every((p) => p.filters_applied.status === 'Active'), true);
});

test('contracts, deals, implementations, changes and mapping worksheet paginate fully', async () => {
  const { service } = makeService();
  const contracts = await collectAll(service, TOOL_NAMES.LIST_CONTRACTS, { limit: 5 }, 'record_id');
  assert.equal(contracts.pages.length, 3);
  assert.deepEqual(contracts.ids, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);

  const deals = await collectAll(service, TOOL_NAMES.LIST_DEALS, { limit: 2 }, 'pipeline_id');
  assert.equal(deals.pages.length, 3);
  assert.deepEqual(deals.ids, [11, 12, 13, 14, 15, 18]);

  const implementations = await collectAll(service, TOOL_NAMES.LIST_IMPLEMENTATIONS, { limit: 1 }, 'service_id');
  assert.equal(implementations.pages.length, 4);
  assert.deepEqual(implementations.ids, [201, 202, 203, 204]);

  const changes = await collectAll(service, TOOL_NAMES.LIST_CHANGES, { limit: 2 }, 'event_id');
  assert.equal(changes.pages.length, 3);
  assert.deepEqual(changes.ids, [301, 302, 303, 304, 306, 307]);

  const mapping = await collectAll(service, TOOL_NAMES.EXPORT_MAPPING_TEMPLATE, { limit: 5 }, 'record_id');
  assert.equal(mapping.pages.length, 3);
  assert.deepEqual(mapping.ids, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
  assert.equal(mapping.pages.every((p) => p.template_version === '1.0'), true);
});

test('cursor is opaque, tool-specific and not a security token', async () => {
  const { service } = makeService();
  const page1 = await callOk(service, TOOL_NAMES.LIST_CUSTOMERS, { limit: 2 });
  assert.equal(typeof page1.next_cursor, 'string');
  assert.equal(page1.next_cursor.includes('{'), false, 'cursor should be base64url encoded, not raw JSON');
  assert.equal(page1.next_cursor.includes('customers'), false, 'cursor should not expose raw kind');
  assert.equal(/^[A-Za-z0-9_-]+$/.test(page1.next_cursor), true);

  const decoded = JSON.parse(Buffer.from(page1.next_cursor, 'base64url').toString('utf8'));
  assert.deepEqual(decoded, { v: 1, k: 'customers', a: 2 });

  const wrongKind = await callErr(service, TOOL_NAMES.LIST_CONTRACTS, { cursor: page1.next_cursor });
  assert.equal(wrongKind.error.code, 'INVALID_FILTER');
  const wrongKindDeals = await callErr(service, TOOL_NAMES.LIST_DEALS, { cursor: page1.next_cursor });
  assert.equal(wrongKindDeals.error.code, 'INVALID_FILTER');
  const mappingSharesCustomersKind = await callOk(service, TOOL_NAMES.EXPORT_MAPPING_TEMPLATE, { cursor: page1.next_cursor, limit: 2 });
  assert.deepEqual(mappingSharesCustomersKind.records.map((r) => r.record_id), [3, 4]);
});

test('page size boundary accepts 1 and 500 and rejects 0 and 501', async () => {
  const { service } = makeService();
  const min = await callOk(service, TOOL_NAMES.LIST_CUSTOMERS, { limit: 1 });
  assert.equal(min.records.length, 1);
  assert.equal(min.filters_applied.limit, 1);
  const max = await callOk(service, TOOL_NAMES.LIST_CUSTOMERS, { limit: 500 });
  assert.equal(max.records.length, 14);
  assert.equal(max.filters_applied.limit, 500);
  for (const limit of [0, -1, 501, 1000000, 1.5]) {
    const err = await callErr(service, TOOL_NAMES.LIST_CUSTOMERS, { limit });
    assert.equal(err.error.code, 'INVALID_FILTER');
  }
});

test('concurrent insert during pagination appears in later pages without duplicates', async () => {
  const fixture = loadRawFixture();
  const { service } = makeService({ fixture });
  const page1 = await callOk(service, TOOL_NAMES.LIST_CUSTOMERS, { limit: 5 });
  assert.deepEqual(page1.records.map((r) => r.record_id), [1, 2, 3, 4, 5]);
  assert.equal(page1.has_more, true);

  // Simulate a concurrent insert with a new higher ID 15 after page 1 was served.
  fixture.customers.push({
    record_id: 15,
    acct_no: 'ACCT-015',
    customer_name: 'Fifteen Inserted Clinic',
    legal_name: 'Fifteen Inserted Sdn Bhd',
    customer_status: 'Active',
    renewal_status: 'Pending',
    source_created_at: '2026-03-20T00:00:00.000Z',
    source_updated_at: '2026-03-20T00:00:00.000Z'
  });

  const page2 = await callOk(service, TOOL_NAMES.LIST_CUSTOMERS, { limit: 5, cursor: page1.next_cursor });
  const page3 = await callOk(service, TOOL_NAMES.LIST_CUSTOMERS, { limit: 5, cursor: page2.next_cursor });
  assert.deepEqual(page2.records.map((r) => r.record_id), [6, 7, 8, 9, 10]);
  assert.deepEqual(page3.records.map((r) => r.record_id), [11, 12, 13, 14, 15]);
  const ids = [page1, page2, page3].flatMap((p) => p.records.map((r) => r.record_id));
  assert.deepEqual(ids, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(page3.has_more, false);
  assert.equal(page3.next_cursor, null);
  // Fresh snapshot per page: later pages observe the new watermark and count.
  assert.equal(page1.source_as_of, '2026-03-15T00:00:00.000Z');
  assert.equal(page2.source_as_of, '2026-03-20T00:00:00.000Z');
  assert.equal(page2.total_count, 15);
});

test('in-place update and delete between pages: watermark catch-up detects changes and documents limitations', async () => {
  const fixture = loadRawFixture();
  const { service } = makeService({ fixture });

  // Page 1 captures rows 1-12 and the watermark at that time.
  const page1 = await callOk(service, TOOL_NAMES.LIST_CUSTOMERS, { limit: 12 });
  assert.equal(page1.source_as_of, '2026-03-15T00:00:00.000Z');

  // Concurrent update to an already-fetched row (12), an unfetched row (14, later than watermark),
  // and a delete of an unfetched row (13).
  const row12 = fixture.customers.find((c) => c.record_id === 12);
  row12.customer_status = 'Archived';
  row12.source_updated_at = '2026-03-21T00:00:00.000Z';
  const row14 = fixture.customers.find((c) => c.record_id === 14);
  row14.customer_name = 'Fourteen Renamed';
  row14.source_updated_at = '2026-03-21T00:00:00.000Z';
  fixture.customers = fixture.customers.filter((c) => c.record_id !== 13);

  // Continue original scan: no duplicates, updated unfetched row reflects latest value, deleted row is absent.
  const rest = await collectAll(service, TOOL_NAMES.LIST_CUSTOMERS, { limit: 5, cursor: page1.next_cursor }, 'record_id');
  const scanIds = [...page1.records.map((r) => r.record_id), ...rest.ids];
  assert.deepEqual(scanIds, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14]);
  assert.equal(new Set(scanIds).size, scanIds.length);
  const renamed = rest.pages.flatMap((p) => p.records).find((r) => r.record_id === 14);
  assert.equal(renamed.customer_name, 'Fourteen Renamed', 'fresh per-page snapshot exposes updated value');
  assert.equal(scanIds.includes(13), false, 'deleted row stops appearing; this limitation is documented');
  // Already-fetched row updated after page 1 is not re-emitted by the original cursor scan.
  assert.equal(page1.records.find((r) => r.record_id === 12).customer_status, 'Active');

  // Incremental catch-up using updated_since >= prior watermark detects both in-place updates.
  const catchUp = await callOk(service, TOOL_NAMES.LIST_CUSTOMERS, {
    updated_since: page1.source_as_of,
    limit: 100
  });
  assert.deepEqual(catchUp.records.map((r) => r.record_id), [12, 14]);
  assert.equal(catchUp.records.find((r) => r.record_id === 12).customer_status, 'Archived');
  assert.equal(catchUp.source_as_of, '2026-03-21T00:00:00.000Z');

  // Dedupe strategy: last-write-wins merge by stable customer_id.
  const merged = new Map(page1.records.map((r) => [r.customer_id, r]));
  for (const record of catchUp.records) merged.set(record.customer_id, record);
  assert.equal(merged.get('contact:12').customer_status, 'Archived');
  assert.equal(merged.size, 13, 'rows 1-12 plus row 14; row 13 deletion not detectable from current-state');

  // Metadata explicitly documents snapshot limitations.
  const metadata = await callOk(service, TOOL_NAMES.METADATA, {});
  const limitationText = metadata.snapshot.limitations.join(' ');
  assert.match(limitationText, /In-place updates/i);
  assert.match(limitationText, /deletions/i);
  assert.match(metadata.snapshot.across_pages, /fresh snapshot/i);
});

test('cursor after the last row returns an empty final page rather than an error', async () => {
  const { service } = makeService();
  const lastCursor = encodeCursor('customers', 14);
  const page = await callOk(service, TOOL_NAMES.LIST_CUSTOMERS, { cursor: lastCursor, limit: 5 });
  assert.deepEqual(page.records, []);
  assert.equal(page.has_more, false);
  assert.equal(page.next_cursor, null);
  assert.equal(page.total_count, 14);
  assert.equal(page.filters_applied.after_record_id, 14);
});
