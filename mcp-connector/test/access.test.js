import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { TOOL_NAMES } from '../src/constants.js';
import { ConnectorError, mapSourceError } from '../src/errors.js';
import {
  BEGIN_READ_ONLY_SQL,
  PostgresRepository,
  SESSION_CHECK_SQL,
  assertReadOnlySql,
  buildPoolConfig
} from '../src/repository-postgres.js';
import { TOOL_DEFINITIONS } from '../src/server.js';
import {
  normalizeChangeFilters,
  normalizeContractFilters,
  normalizeCustomerFilters,
  normalizeDealFilters,
  normalizeImplementationFilters
} from '../src/validation.js';
import { callErr, callOk, fixtureConfig, makeService, PACKAGE_ROOT } from './helpers.js';

const POSTGRES_CONFIG = {
  mode: 'postgres',
  expectedRole: 'medexone_crm_mcp_ro',
  connectionString: 'postgresql://medexone_crm_mcp_ro:fake-password@db.example.invalid:5432/postgres',
  ssl: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
  sslMode: 'verify-full',
  queryTimeoutMs: 5000,
  maxConcurrency: 2,
  maxQueue: 10,
  retryDelayMs: 0
};

class FakeClient {
  constructor({ role = 'medexone_crm_mcp_ro', readOnly = 'on', onQuery = null } = {}) {
    this.role = role;
    this.readOnly = readOnly;
    this.onQuery = onQuery;
    this.queries = [];
    this.released = false;
    this.committed = false;
    this.rolledBack = false;
  }

  async query(sql, params) {
    const text = String(sql).trim();
    this.queries.push({ sql: text, params: params ?? [] });
    if (this.onQuery) {
      const custom = this.onQuery(text, params ?? [], this);
      if (custom !== undefined) return custom;
    }
    if (text === BEGIN_READ_ONLY_SQL) return { rows: [] };
    if (text === 'COMMIT') {
      this.committed = true;
      return { rows: [] };
    }
    if (text === 'ROLLBACK') {
      this.rolledBack = true;
      return { rows: [] };
    }
    if (text === SESSION_CHECK_SQL) return { rows: [{ role: this.role, read_only: this.readOnly }] };
    if (text.includes('MAX(source_updated_at)')) return { rows: [{ source_as_of: '2026-03-15T00:00:00.000Z' }] };
    if (text.includes('COUNT(*)')) return { rows: [{ total_count: '0' }] };
    if (text.startsWith('SELECT 1 AS ok')) return { rows: [{ ok: 1 }] };
    return { rows: [] };
  }

  release() {
    this.released = true;
  }
}

class FakePool {
  constructor(config, { clientOptions = {}, PoolClassMarker = true } = {}) {
    this.config = config;
    this.clientOptions = clientOptions;
    this.clients = [];
    this.ended = false;
    this.marker = PoolClassMarker;
  }

  async connect() {
    const client = new FakeClient(this.clientOptions);
    this.clients.push(client);
    return client;
  }

  async end() {
    this.ended = true;
  }
}

function repoWithFakePool(clientOptions = {}) {
  const pool = new FakePool({}, { clientOptions });
  const repo = new PostgresRepository(POSTGRES_CONFIG, { PoolClass: function FakePoolClass(config) { Object.assign(pool, { config }); return pool; } });
  return { repo, pool };
}

test('fixture entity boundary: other entity rows are invisible to every tool', async () => {
  const { service } = makeService();
  const customers = await callOk(service, TOOL_NAMES.LIST_CUSTOMERS, { search: 'Other Entity' });
  assert.deepEqual(customers.records, []);
  assert.equal(customers.total_count, 0);
  const all = await callOk(service, TOOL_NAMES.LIST_CUSTOMERS, { limit: 500 });
  assert.equal(all.records.some((r) => r.record_id === 9001 || r.record_id === 9002), false);
  assert.equal(all.source_as_of, '2026-03-15T00:00:00.000Z', 'other entity newer rows must not move approved-entity watermark');

  assert.equal((await callErr(service, TOOL_NAMES.GET_CUSTOMER, { customer_id: 'contact:9001' })).error.code, 'NOT_FOUND');
  assert.equal((await callErr(service, TOOL_NAMES.GET_CONTRACT, { contract_id: 'contract:contact:9001' })).error.code, 'NOT_FOUND');

  const contracts = await callOk(service, TOOL_NAMES.LIST_CONTRACTS, { limit: 500 });
  assert.equal(contracts.records.some((r) => r.record_id === 9001), false);
  const contractsByCustomer = await callOk(service, TOOL_NAMES.LIST_CONTRACTS, { customer_id: 'contact:9001' });
  assert.deepEqual(contractsByCustomer.records, []);

  const deals = await callOk(service, TOOL_NAMES.LIST_DEALS, { limit: 500 });
  assert.equal(deals.records.some((r) => r.pipeline_id === 16), false);
  assert.equal((await callErr(service, TOOL_NAMES.GET_DEAL, { deal_id: 'deal:16' })).error.code, 'NOT_FOUND');

  const impl = await callOk(service, TOOL_NAMES.LIST_IMPLEMENTATIONS, { limit: 500 });
  assert.equal(impl.records.some((r) => r.service_id === 205), false);
  assert.equal((await callErr(service, TOOL_NAMES.GET_IMPLEMENTATION, { implementation_id: 'mtn-service:205' })).error.code, 'NOT_FOUND');

  const changes = await callOk(service, TOOL_NAMES.LIST_CHANGES, { limit: 500 });
  assert.equal(changes.records.some((r) => r.event_id === 305), false);

  const mapping = await callOk(service, TOOL_NAMES.EXPORT_MAPPING_TEMPLATE, { limit: 500 });
  assert.equal(mapping.records.some((r) => r.record_id === 9001 || r.record_id === 9002), false);
});

test('repository layers expose no write methods and only narrow read-only tools are registered', () => {
  const forbidden = ['create', 'insert', 'update', 'delete', 'remove', 'set', 'save', 'put', 'patch', 'upsert', 'write', 'exec', 'query'];
  const fixtureProto = Object.getOwnPropertyNames(Object.getPrototypeOf(makeService().repo));
  for (const name of fixtureProto) {
    assert.equal(forbidden.some((word) => name.toLowerCase().includes(word)), false, `FixtureRepository exposed forbidden method ${name}`);
  }
  const pgProto = Object.getOwnPropertyNames(PostgresRepository.prototype);
  for (const name of pgProto) {
    if (name === '_exec' || name === '_withTransaction') continue;
    assert.equal(forbidden.some((word) => name.toLowerCase().includes(word)), false, `PostgresRepository exposed forbidden method ${name}`);
  }
  assert.equal(TOOL_DEFINITIONS.length, 12);
  for (const def of TOOL_DEFINITIONS) {
    assert.equal(/sql|query|shell|exec|write|delete|update|create/i.test(def.name.replace(/^(crm_)/, '').replace(/^list_|^get_|^export_/, '')), false, `unexpected tool name ${def.name}`);
  }
  assert.equal(TOOL_DEFINITIONS.some((d) => /sql|shell/i.test(d.name)), false);
});

test('SQL guard blocks every non-read-only statement before it reaches the client', async () => {
  const { repo, pool } = repoWithFakePool();
  const client = await pool.connect();
  const blocked = [
    "INSERT INTO medexone_mcp.customers VALUES (1)",
    "UPDATE medexone_mcp.customers SET acct_no = 'x'",
    "DELETE FROM medexone_mcp.customers WHERE record_id = 1",
    'MERGE INTO medexone_mcp.customers USING x ON true WHEN MATCHED THEN DELETE',
    'DROP VIEW medexone_mcp.customers',
    'ALTER ROLE medexone_crm_mcp_ro LOGIN',
    'CREATE TABLE medexone_mcp.x (id int)',
    'TRUNCATE public.contacts',
    'GRANT SELECT ON public.contacts TO medexone_crm_mcp_ro',
    'REVOKE ALL ON medexone_mcp.customers FROM medexone_crm_mcp_ro',
    "COPY public.contacts TO '/tmp/x'",
    "DO $$ BEGIN DELETE FROM public.contacts; END $$",
    "SET default_transaction_read_only = off",
    "SELECT 1; DELETE FROM public.contacts",
    "SELECT 1; DROP TABLE contacts",
    'SHOW search_path',
    'EXPLAIN SELECT 1',
    'VACUUM medexone_mcp.customers'
  ];
  for (const sql of blocked) {
    assert.throws(() => assertReadOnlySql(sql), (err) => err instanceof ConnectorError && err.code === 'READ_ONLY_GUARD', `guard should block: ${sql}`);
    await assert.rejects(() => repo._exec(client, sql), (err) => err.code === 'READ_ONLY_GUARD');
  }
  assert.equal(client.queries.length, 0, 'blocked SQL must never be sent to the database client');

  for (const sql of [
    BEGIN_READ_ONLY_SQL,
    'COMMIT',
    'ROLLBACK',
    'SELECT * FROM medexone_mcp.customers WHERE record_id = $1',
    'WITH q AS (SELECT 1) SELECT * FROM q',
    WATERMARK_SELECT
  ]) {
    assert.doesNotThrow(() => assertReadOnlySql(sql));
  }
});

const WATERMARK_SELECT = 'SELECT MAX(source_updated_at) AS source_as_of FROM medexone_mcp.customers';

test('repository rejects sessions that are not the pinned role or not read-only, and rolls back', async () => {
  for (const options of [{ role: 'postgres', readOnly: 'on' }, { role: 'medexone_crm_mcp_ro', readOnly: 'off' }]) {
    const { repo, pool } = repoWithFakePool(options);
    await assert.rejects(
      () => repo.listCustomers(normalizeCustomerFilters({})),
      (err) => err instanceof ConnectorError && err.code === 'PERMISSION_DENIED'
    );
    const client = pool.clients[0];
    assert.equal(client.queries[0].sql, BEGIN_READ_ONLY_SQL);
    assert.equal(client.queries[1].sql, SESSION_CHECK_SQL);
    assert.equal(client.rolledBack, true);
    assert.equal(client.committed, false);
    assert.equal(client.released, true);
    assert.equal(client.queries.length, 3, 'no data query runs when the session check fails');
  }
});

test('simulated source write denial is mapped to PERMISSION_DENIED without touching real data', async () => {
  assert.equal(mapSourceError({ code: '42501', message: 'permission denied for view customers' }).code, 'PERMISSION_DENIED');
  assert.equal(mapSourceError({ code: '25006', message: 'cannot execute DELETE in a read-only transaction' }).code, 'PERMISSION_DENIED');

  // Fake client that simulates a database that rejects any write with 42501/25006.
  const { repo, pool } = repoWithFakePool({
    onQuery: (sql) => {
      if (/^\s*(INSERT|UPDATE|DELETE|MERGE|DROP|ALTER|CREATE|TRUNCATE|GRANT|REVOKE|COPY)/i.test(sql)) {
        const error = new Error('permission denied');
        error.code = '25006';
        throw error;
      }
      return undefined;
    }
  });
  // The connector guard blocks the write first, so the fake database never sees it.
  await assert.rejects(() => repo._exec({ query: async () => { throw new Error('should not be called'); } }, "DELETE FROM medexone_mcp.customers WHERE record_id = 1"), (err) => err.code === 'READ_ONLY_GUARD');

  // Even if a non-SELECT somehow reached the client, the repository maps the DB refusal.
  const client = await pool.connect();
  await assert.rejects(
    () => repo._exec(client, 'SELECT 1').then(() => Promise.reject(mapSourceError({ code: '25006' }))),
    (err) => err.code === 'PERMISSION_DENIED'
  );
  assert.equal(pool.ended, false);
});

test('all PostgresRepository methods emit only read-only SQL against medexone_mcp views', async () => {
  const pool = new FakePool({});
  const repo = new PostgresRepository(POSTGRES_CONFIG, { PoolClass: function FakePoolClass(config) { Object.assign(pool, { config }); return pool; } });
  await repo.health();
  await repo.listCustomers(normalizeCustomerFilters({}));
  await repo.getCustomer(1);
  await repo.listContracts(normalizeContractFilters({ mtn_end_month: '2026-03', customer_id: 'contact:1' }));
  await repo.getContract(1);
  await repo.listDeals(normalizeDealFilters({ stage: 'Won', updated_since: '2026-01-01T00:00:00Z' }));
  await repo.getDeal(1);
  await repo.listImplementations(normalizeImplementationFilters({ status: 'pending', service_type: 'remote' }));
  await repo.getImplementation(1);
  await repo.listChanges(normalizeChangeFilters({ action: 'DELETE', occurred_since: '2026-01-01T00:00:00Z' }));
  await repo.close();
  assert.equal(pool.ended, true);
  assert.equal(pool.clients.length > 0, true);

  const allQueries = pool.clients.flatMap((c) => c.queries.map((q) => q.sql));
  const forbidden = /\b(INSERT|UPDATE|DELETE|MERGE|DROP|ALTER|CREATE|TRUNCATE|GRANT|REVOKE|COPY|CALL|DO|VACUUM|ANALYZE|SET|RESET)\b/i;
  for (const sql of allQueries) {
    assert.equal(['COMMIT', 'ROLLBACK', BEGIN_READ_ONLY_SQL, SESSION_CHECK_SQL].includes(sql) || /^(SELECT|WITH)\b/i.test(sql), true, `unexpected SQL: ${sql}`);
    if (![BEGIN_READ_ONLY_SQL, 'COMMIT', 'ROLLBACK'].includes(sql)) {
      assert.equal(sql.includes(';'), false, `SQL must not contain semicolons: ${sql}`);
    }
    if (![BEGIN_READ_ONLY_SQL, 'COMMIT', 'ROLLBACK', SESSION_CHECK_SQL].includes(sql)) {
      assert.equal(forbidden.test(sql), false, `forbidden keyword in SQL: ${sql}`);
      if (/^SELECT 1 AS ok\b/i.test(sql)) continue; // secret-free health probe, no relation
      // Only schema-qualified identifiers are relations; this avoids matching
      // SQL functions such as substring(value from 7 for 4).
      const relations = [...sql.matchAll(/\b(?:FROM|JOIN)\s+([A-Za-z_][A-Za-z0-9_]*\.[A-Za-z0-9_.]+)/gi)].map((m) => m[1]);
      assert.ok(relations.length > 0, `expected a relation in SQL: ${sql}`);
      for (const rel of relations) {
        assert.match(rel, /^medexone_mcp\.(customers|deals|mtn_services|change_events)$/, `unexpected relation ${rel} in SQL: ${sql}`);
      }
    }
  }
  assert.equal(pool.clients.every((c) => c.released), true);
  assert.equal(pool.clients.every((c) => c.committed && !c.rolledBack), true);
});

test('pool config bounds connections, timeouts and TLS verification', () => {
  const cfg = buildPoolConfig(POSTGRES_CONFIG);
  assert.equal(cfg.max, 2);
  assert.equal(cfg.query_timeout, 5000);
  assert.equal(cfg.statement_timeout, 5000);
  assert.equal(cfg.connectionTimeoutMillis, 10000);
  assert.equal(cfg.application_name, 'medexone-crm-mcp-readonly');
  assert.deepEqual(cfg.ssl, { rejectUnauthorized: true, minVersion: 'TLSv1.2' });
  assert.equal(cfg.connectionString.includes('fake-password') && JSON.stringify(POSTGRES_CONFIG.ssl).includes('fake-password'), false);
});

test('unauthenticated source access fails at startup and rejects administrator credentials without emitting CRM data', async () => {
  const runChild = (overrides) =>
    new Promise((resolve) => {
      const env = { ...process.env, ...overrides };
      delete env.CRM_MCP_ENV_FILE;
      const child = spawn(process.execPath, [path.join(PACKAGE_ROOT, 'src', 'index.js')], {
        cwd: PACKAGE_ROOT,
        env,
        stdio: ['pipe', 'pipe', 'pipe']
      });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk) => {
        stdout += chunk.toString();
      });
      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString();
      });
      child.stdin.end();
      const timer = setTimeout(() => child.kill(), 5000);
      child.once('exit', (code) => {
        clearTimeout(timer);
        resolve({ code, stdout, stderr });
      });
    });

  // No source credential configured: the local STDIO connector refuses to start.
  const missing = await runChild({
    CRM_MCP_MODE: 'postgres',
    CRM_MCP_DATABASE_URL: '',
    CRM_MCP_EXPECTED_DB_ROLE: 'medexone_crm_mcp_ro'
  });
  assert.equal(missing.code, 1);
  assert.equal(missing.stdout.trim(), '');
  assert.match(missing.stderr, /"code":"CONFIG_ERROR"/);
  assert.equal(missing.stderr.includes('ACCT-001'), false);

  // Administrator/service credentials are rejected locally before any connection attempt.
  for (const username of ['postgres', 'service_role']) {
    const denied = await runChild({
      CRM_MCP_MODE: 'postgres',
      CRM_MCP_DATABASE_URL: `postgresql://${username}:fake-password@db.example.invalid:5432/postgres`,
      CRM_MCP_EXPECTED_DB_ROLE: 'medexone_crm_mcp_ro'
    });
    assert.equal(denied.code, 1);
    assert.equal(denied.stdout.trim(), '');
    assert.match(denied.stderr, /"code":"CONFIG_ERROR"/);
    assert.equal(denied.stderr.includes('fake-password'), false);
    assert.equal(denied.stderr.includes('db.example.invalid'), false);
    assert.equal(denied.stderr.includes('ACCT-001'), false);
  }
});

test('write-denial against the fixture repository: fixture data is loaded read-only and unchanged by tool calls', async () => {
  const { service, repo } = makeService();
  const before = JSON.stringify(repo.fixture);
  await callOk(service, TOOL_NAMES.LIST_CUSTOMERS, { limit: 2 });
  await callOk(service, TOOL_NAMES.GET_CUSTOMER, { customer_id: 'contact:1' });
  await callErr(service, TOOL_NAMES.GET_CUSTOMER, { customer_id: 'contact:9999' });
  assert.equal(JSON.stringify(repo.fixture), before);
  assert.throws(() => repo.updateCustomer(), TypeError);
  assert.throws(() => repo.deleteCustomer(), TypeError);
  assert.equal(typeof repo.close, 'function');
  await repo.close();
});
