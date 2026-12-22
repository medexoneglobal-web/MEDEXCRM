import assert from 'node:assert/strict';
import test from 'node:test';
import { TOOL_NAMES } from '../src/constants.js';
import { mapSourceError } from '../src/errors.js';
import { PostgresRepository } from '../src/repository-postgres.js';
import { ConcurrencyGate } from '../src/service.js';
import { normalizeCustomerFilters } from '../src/validation.js';
import { callErr, callOk, makeService } from './helpers.js';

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

const EMPTY_PAGE = { records: [], hasMore: false, totalCount: 0, sourceAsOf: null, lastSourceId: null };

function makeStub(overrides = {}) {
  const calls = { listCustomers: 0, health: 0 };
  const repo = {
    async health() {
      calls.health += 1;
      if (overrides.health) return overrides.health(calls.health);
      return { reachable: true, read_only_verified: true, source_as_of: null };
    },
    async listCustomers(filters) {
      calls.listCustomers += 1;
      if (overrides.listCustomers) return overrides.listCustomers(calls.listCustomers, filters);
      return EMPTY_PAGE;
    },
    async close() {}
  };
  return { repo, calls };
}

function sourceError(code, message = 'raw driver detail containing fake-secret-value') {
  return Object.assign(new Error(message), { code });
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('source outage is retried at most once and returns a structured secret-free error', async () => {
  const raw = sourceError('ECONNREFUSED', 'connect ECONNREFUSED 10.9.8.7:5432 password=fake-secret-value');
  const { repo, calls } = makeStub({
    listCustomers: () => {
      throw raw;
    }
  });
  const { service, logs } = makeService({ repository: repo, config: { retryDelayMs: 0 } });
  const error = await callErr(service, TOOL_NAMES.LIST_CUSTOMERS, {});
  assert.equal(error.ok, false);
  assert.equal(error.error.code, 'SOURCE_UNAVAILABLE');
  assert.equal(error.error.retryable, true);
  assert.equal(calls.listCustomers, 2, 'one bounded retry only');
  const serialized = JSON.stringify(error);
  assert.equal(serialized.includes('10.9.8.7'), false);
  assert.equal(serialized.includes('fake-secret-value'), false);
  assert.equal(serialized.includes('ECONNREFUSED'), false);
  assert.equal(error.result, undefined, 'no partial records may be returned with an error');
  assert.equal(logs.length, 1);
  assert.equal(logs[0].outcome, 'error');
  assert.equal(logs[0].error_code, 'SOURCE_UNAVAILABLE');
  assert.equal(logs[0].request_id, error.request_id);
  assert.equal(JSON.stringify(logs).includes('fake-secret-value'), false);
});

test('transient source outage recovers on the single bounded retry', async () => {
  const { repo, calls } = makeStub({
    listCustomers: (n) => {
      if (n === 1) throw sourceError('ECONNRESET', 'socket hang up');
      return { records: [], hasMore: false, totalCount: 0, sourceAsOf: '2026-03-15T00:00:00.000Z', lastSourceId: null };
    }
  });
  const { service, logs } = makeService({ repository: repo, config: { retryDelayMs: 0 } });
  const result = await callOk(service, TOOL_NAMES.LIST_CUSTOMERS, {});
  assert.equal(result.total_count, 0);
  assert.equal(calls.listCustomers, 2);
  assert.equal(logs[0].outcome, 'success');
});

test('error mapping covers auth, permission, schema, timeout, rate-limit and unavailable codes without raw details', () => {
  const cases = [
    ['28P01', 'AUTH_FAILED'],
    ['28000', 'AUTH_FAILED'],
    ['3D000', 'AUTH_FAILED'],
    ['42501', 'PERMISSION_DENIED'],
    ['25006', 'PERMISSION_DENIED'],
    ['42P01', 'SCHEMA_MISSING'],
    ['42703', 'SCHEMA_MISSING'],
    ['57014', 'SOURCE_TIMEOUT'],
    ['ETIMEDOUT', 'SOURCE_TIMEOUT'],
    ['53300', 'SOURCE_RATE_LIMITED'],
    ['53400', 'SOURCE_RATE_LIMITED'],
    ['ECONNREFUSED', 'SOURCE_UNAVAILABLE'],
    ['ECONNRESET', 'SOURCE_UNAVAILABLE'],
    ['ENOTFOUND', 'SOURCE_UNAVAILABLE'],
    ['EHOSTUNREACH', 'SOURCE_UNAVAILABLE'],
    ['57P01', 'SOURCE_UNAVAILABLE'],
    ['08006', 'SOURCE_UNAVAILABLE'],
    ['99999', 'INTERNAL_ERROR']
  ];
  for (const [code, expected] of cases) {
    const mapped = mapSourceError(sourceError(code));
    assert.equal(mapped.code, expected, `code ${code}`);
    assert.equal(mapped.message.includes('raw driver detail'), false);
    assert.equal(mapped.message.includes('fake-secret-value'), false);
  }
});

test('auth and permission failures are not auto-retried; rate limiting is retried once', async () => {
  for (const code of ['28P01', '28000', '3D000']) {
    const { repo, calls } = makeStub({
      listCustomers: () => {
        throw sourceError(code, 'password authentication failed for user "medexone_crm_mcp_ro"');
      }
    });
    const { service } = makeService({ repository: repo, config: { retryDelayMs: 0 } });
    const error = await callErr(service, TOOL_NAMES.LIST_CUSTOMERS, {});
    assert.equal(error.error.code, 'AUTH_FAILED', `code ${code}`);
    assert.equal(error.error.retryable, false);
    assert.equal(calls.listCustomers, 1, `code ${code} must not retry`);
    assert.equal(JSON.stringify(error).includes('medexone_crm_mcp_ro'), false);
    assert.equal(JSON.stringify(error).includes('password authentication'), false);
  }

  for (const code of ['42501', '25006']) {
    const { repo, calls } = makeStub({
      listCustomers: () => {
        throw sourceError(code, 'permission denied for table contacts');
      }
    });
    const { service } = makeService({ repository: repo, config: { retryDelayMs: 0 } });
    const error = await callErr(service, TOOL_NAMES.LIST_CUSTOMERS, {});
    assert.equal(error.error.code, 'PERMISSION_DENIED', `code ${code}`);
    assert.equal(error.error.retryable, false);
    assert.equal(calls.listCustomers, 1);
  }

  const limited = makeStub({
    listCustomers: () => {
      throw sourceError('53300', 'sorry, too many clients already');
    }
  });
  const { service } = makeService({ repository: limited.repo, config: { retryDelayMs: 0 } });
  const error = await callErr(service, TOOL_NAMES.LIST_CUSTOMERS, {});
  assert.equal(error.error.code, 'SOURCE_RATE_LIMITED');
  assert.equal(error.error.retryable, true);
  assert.equal(limited.calls.listCustomers, 2, 'rate limit gets one bounded retry');
});

test('query timeouts return SOURCE_TIMEOUT without retry and never partial data', async () => {
  const { repo, calls } = makeStub({
    listCustomers: () => new Promise(() => {})
  });
  const { service, logs } = makeService({
    repository: repo,
    config: { queryTimeoutMs: 25, retryDelayMs: 0 }
  });
  const error = await callErr(service, TOOL_NAMES.LIST_CUSTOMERS, {});
  assert.equal(error.error.code, 'SOURCE_TIMEOUT');
  assert.equal(error.error.retryable, true);
  assert.equal(calls.listCustomers, 1);
  assert.equal(error.records, undefined);
  assert.equal(logs[0].outcome, 'error');
  assert.equal(logs[0].error_code, 'SOURCE_TIMEOUT');
});

test('metadata and health degrade gracefully with safe error codes when the source probe fails or times out', async () => {
  const down = makeStub({
    health: () => {
      throw sourceError('ECONNREFUSED', 'connect ECONNREFUSED 10.1.2.3:5432');
    }
  });
  const downService = makeService({ repository: down.repo, config: { retryDelayMs: 0 } }).service;
  const metadata = await callOk(downService, TOOL_NAMES.METADATA, {});
  assert.equal(metadata.source_status.reachable, false);
  assert.equal(metadata.source_status.read_only_verified, false);
  assert.equal(metadata.source_status.source_as_of, null);
  assert.equal(metadata.source_status.error_code, 'SOURCE_UNAVAILABLE');
  assert.equal(metadata.warnings.length, 1);
  assert.equal(down.calls.health, 2, 'health probe retried once for transient outage');
  assert.equal(JSON.stringify(metadata).includes('10.1.2.3'), false);
  assert.equal(JSON.stringify(metadata).includes('postgresql://'), false);

  const health = await callOk(downService, TOOL_NAMES.HEALTH, {});
  assert.equal(health.status, 'degraded');
  assert.equal(health.source_reachable, false);
  assert.equal(health.read_only_verified, false);
  assert.equal(health.error_code, 'SOURCE_UNAVAILABLE');
  assert.equal(health.source_as_of, null);

  const slow = makeStub({ health: () => new Promise(() => {}) });
  const slowService = makeService({ repository: slow.repo, config: { queryTimeoutMs: 25, retryDelayMs: 0 } }).service;
  const slowHealth = await callOk(slowService, TOOL_NAMES.HEALTH, {});
  assert.equal(slowHealth.status, 'degraded');
  assert.equal(slowHealth.error_code, 'SOURCE_TIMEOUT');
  assert.equal(slow.calls.health, 1, 'timeouts are not auto-retried');
});

test('bounded concurrency gate rejects excess calls with RATE_LIMITED and queues within the bound', async () => {
  const gate = new ConcurrencyGate({ maxConcurrency: 1, maxQueue: 0 });
  const d = deferred();
  let startedResolve;
  const started = new Promise((resolve) => {
    startedResolve = resolve;
  });
  let active = 0;
  let maxActive = 0;
  const repo = {
    async health() {
      return { reachable: true, read_only_verified: true, source_as_of: null };
    },
    async listCustomers() {
      active += 1;
      maxActive = Math.max(maxActive, active);
      startedResolve();
      try {
        return await d.promise;
      } finally {
        active -= 1;
      }
    },
    async close() {}
  };
  const { service, logs } = makeService({
    repository: repo,
    gate,
    config: { queryTimeoutMs: 1000, retryDelayMs: 0 }
  });
  const first = service.callTool(TOOL_NAMES.LIST_CUSTOMERS, {});
  await started;
  const second = await service.callTool(TOOL_NAMES.LIST_CUSTOMERS, {});
  assert.equal(second.ok, false);
  assert.equal(second.error.error.code, 'RATE_LIMITED');
  assert.equal(second.error.error.retryable, true);
  d.resolve({ ...EMPTY_PAGE });
  const firstOutcome = await first;
  assert.equal(firstOutcome.ok, true);
  assert.equal(maxActive, 1);
  assert.equal(logs.length, 2);
  assert.equal(logs.filter((l) => l.error_code === 'RATE_LIMITED').length, 1);

  // With maxQueue=1 the second caller waits instead of failing, still max 1 active.
  const gateQ = new ConcurrencyGate({ maxConcurrency: 1, maxQueue: 1 });
  const d2 = deferred();
  let count = 0;
  let active2 = 0;
  let maxActive2 = 0;
  let firstStarted;
  const firstStartedPromise = new Promise((resolve) => {
    firstStarted = resolve;
  });
  const repo2 = {
    async listCustomers() {
      count += 1;
      active2 += 1;
      maxActive2 = Math.max(maxActive2, active2);
      if (count === 1) {
        firstStarted();
        try {
          return await d2.promise;
        } finally {
          active2 -= 1;
        }
      }
      active2 -= 1;
      return { ...EMPTY_PAGE };
    },
    async close() {}
  };
  const service2 = makeService({ repository: repo2, gate: gateQ, config: { queryTimeoutMs: 1000, retryDelayMs: 0 } }).service;
  const p1 = service2.callTool(TOOL_NAMES.LIST_CUSTOMERS, {});
  await firstStartedPromise;
  const p2 = service2.callTool(TOOL_NAMES.LIST_CUSTOMERS, {});
  d2.resolve({ ...EMPTY_PAGE });
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);
  assert.equal(maxActive2, 1);
});

test('partial repository responses are never returned as success', async () => {
  const truncated = makeStub({
    listCustomers: () => ({
      records: [{ record_id: 1 }],
      hasMore: true,
      totalCount: 2,
      sourceAsOf: null,
      lastSourceId: null
    })
  });
  const { service } = makeService({ repository: truncated.repo, config: { retryDelayMs: 0 } });
  const error = await callErr(service, TOOL_NAMES.LIST_CUSTOMERS, {});
  assert.equal(error.error.code, 'INTERNAL_ERROR');
  assert.equal(JSON.stringify(error).includes('record_id'), false);
  assert.equal(error.records, undefined);

  const generic = makeStub({
    listCustomers: () => {
      throw new Error('unexpected driver failure with secret detail');
    }
  });
  const genericService = makeService({ repository: generic.repo, config: { retryDelayMs: 0 } }).service;
  const genericError = await callErr(genericService, TOOL_NAMES.LIST_CUSTOMERS, {});
  assert.equal(genericError.error.code, 'INTERNAL_ERROR');
  assert.equal(genericError.error.retryable, false);
  assert.equal(JSON.stringify(genericError).includes('secret detail'), false);
  assert.equal(generic.calls.listCustomers, 1, 'unknown internal errors are not retried');
});

test('PostgreSQL repository rolls back a transaction when the page query fails after the count succeeds', async () => {
  const queries = [];
  class PartialFailClient {
    constructor() {
      this.rolledBack = false;
      this.committed = false;
      this.released = false;
    }
    async query(sql) {
      const text = String(sql).trim();
      queries.push(text);
      if (text === 'BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY') return { rows: [] };
      if (text === "SELECT current_user AS role, current_setting('transaction_read_only') AS read_only") {
        return { rows: [{ role: 'medexone_crm_mcp_ro', read_only: 'on' }] };
      }
      if (/COUNT\(\*\)/i.test(text)) return { rows: [{ total_count: '3' }] };
      if (/ORDER BY record_id ASC/i.test(text)) {
        throw Object.assign(new Error('connection reset by peer password=fake-password'), { code: 'ECONNRESET' });
      }
      if (text === 'COMMIT') {
        this.committed = true;
        return { rows: [] };
      }
      if (text === 'ROLLBACK') {
        this.rolledBack = true;
        return { rows: [] };
      }
      return { rows: [] };
    }
    release() {
      this.released = true;
    }
  }
  let client;
  class PartialFailPool {
    constructor() {
      client = new PartialFailClient();
    }
    async connect() {
      return client;
    }
    async end() {}
  }
  const repo = new PostgresRepository(POSTGRES_CONFIG, { PoolClass: PartialFailPool });
  await assert.rejects(
    () => repo.listCustomers(normalizeCustomerFilters({})),
    (err) => err.code === 'SOURCE_UNAVAILABLE' && !err.message.includes('fake-password')
  );
  assert.equal(client.rolledBack, true);
  assert.equal(client.committed, false);
  assert.equal(client.released, true);
  assert.equal(queries.includes('COMMIT'), false);
  await repo.close();
});

test('local source credential revocation/authentication failure maps to AUTH_FAILED without leaking credentials', async () => {
  const raw = Object.assign(
    new Error('password authentication failed for user "medexone_crm_mcp_ro" password=fake-password'),
    { code: '28P01' }
  );
  class RevokedCredentialPool {
    async connect() {
      throw raw;
    }
    async end() {}
  }
  const repo = new PostgresRepository(POSTGRES_CONFIG, { PoolClass: RevokedCredentialPool });
  await assert.rejects(
    () => repo.listCustomers(normalizeCustomerFilters({})),
    (err) => err.code === 'AUTH_FAILED' && err.retryable === false &&
      !err.message.includes('fake-password') && !err.message.includes('password authentication failed')
  );
  await repo.close();

  // A revoked credential also degrades health/metadata safely instead of leaking driver text.
  const { repo: stubRepo } = makeStub({
    health: () => {
      throw raw;
    }
  });
  const { service } = makeService({ repository: stubRepo, config: { retryDelayMs: 0 } });
  const health = await callOk(service, TOOL_NAMES.HEALTH, {});
  assert.equal(health.status, 'degraded');
  assert.equal(health.error_code, 'AUTH_FAILED');
  assert.equal(JSON.stringify(health).includes('fake-password'), false);
});

test('unavailable history is disclosed explicitly rather than fabricated', async () => {
  const { service } = makeService();
  const metadata = await callOk(service, TOOL_NAMES.METADATA, {});
  assert.ok(metadata.available_history.unavailable.includes('Deal stage history (pipeline_stages stage is overwritten in place)'));
  assert.ok(metadata.available_history.unavailable.some((item) => item.includes('Full field-level history values')));
  assert.ok(metadata.available_history.unavailable.some((item) => item.includes('Backdated edits')));
  assert.ok(metadata.snapshot.limitations.some((item) => item.includes('In-place updates between pages')));
  assert.ok(metadata.snapshot.limitations.some((item) => item.includes('Hard deletions')));

  const changes = await callOk(service, TOOL_NAMES.LIST_CHANGES, { limit: 500 });
  assert.ok(changes.warnings.some((w) => w.includes('History is not a full reconstruction')));
  const deletion = changes.records.find((r) => r.event_id === 304);
  assert.equal(deletion.record_id, null);
  assert.equal(deletion.customer_id, null);
  assert.equal(deletion.action, 'DELETE');
  assert.deepEqual(deletion.changed_fields, []);

  const deals = await callOk(service, TOOL_NAMES.LIST_DEALS, { limit: 500 });
  assert.ok(deals.warnings.some((w) => w.includes('Stage history is not captured')));
  assert.equal(deals.records.every((d) => d.stage_history === null), true);
  assert.equal(deals.records.every((d) => d.amount_expected === null && d.currency === null), true);
});
