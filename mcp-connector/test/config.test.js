import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DEFAULT_FIXTURE_PATH, describeConfig, loadConfig, resolveEnvironment } from '../src/config.js';
import { ConnectorError } from '../src/errors.js';

const VALID_URL = 'postgresql://medexone_crm_mcp_ro:super-secret-pw@db.example.invalid:5432/postgres?sslmode=require';

function basePostgresEnv(overrides = {}) {
  return {
    CRM_MCP_MODE: 'postgres',
    CRM_MCP_DATABASE_URL: VALID_URL,
    CRM_MCP_EXPECTED_DB_ROLE: 'medexone_crm_mcp_ro',
    ...overrides
  };
}

function expectConfigError(fn, messagePattern) {
  assert.throws(fn, (err) => {
    assert.ok(err instanceof ConnectorError);
    assert.equal(err.code, 'CONFIG_ERROR');
    if (messagePattern) assert.match(err.message, messagePattern);
    return true;
  });
}

test('fixture mode loads with default fixture path', () => {
  const config = loadConfig({ CRM_MCP_MODE: 'fixture' }, { loadEnvFile: false });
  assert.equal(config.mode, 'fixture');
  assert.equal(config.fixturePath, DEFAULT_FIXTURE_PATH);
  assert.equal(config.queryTimeoutMs, 15000);
  assert.equal(config.maxConcurrency, 2);
  assert.equal(config.maxQueue, 10);
  assert.equal(config.retryDelayMs, 150);
  assert.equal(describeConfig(config).mode, 'fixture');
  assert.equal(describeConfig(config).ssl_mode, null);
});

test('fixture mode rejects a missing fixture file', () => {
  expectConfigError(() =>
    loadConfig({ CRM_MCP_MODE: 'fixture', CRM_MCP_FIXTURE_PATH: path.join(os.tmpdir(), 'does-not-exist-crm-fixture.json') }, { loadEnvFile: false })
  , /fixture data file/i);
});

test('invalid mode is rejected', () => {
  expectConfigError(() => loadConfig({ CRM_MCP_MODE: 'rest' }, { loadEnvFile: false }), /CRM_MCP_MODE/);
});

test('explicit env file missing is rejected', () => {
  expectConfigError(() => resolveEnvironment({ CRM_MCP_ENV_FILE: path.join(os.tmpdir(), 'missing-crm.env') }, { loadEnvFile: true }));
});

test('env file is loaded and process environment wins', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crm-mcp-env-'));
  const envPath = path.join(dir, 'connector.env');
  fs.writeFileSync(envPath, 'CRM_MCP_MODE=fixture\nCRM_MCP_QUERY_TIMEOUT_MS=2000\n', 'utf8');
  try {
    const env = resolveEnvironment({ CRM_MCP_ENV_FILE: envPath, CRM_MCP_QUERY_TIMEOUT_MS: '3000' }, { loadEnvFile: true });
    assert.equal(env.CRM_MCP_MODE, 'fixture');
    assert.equal(env.CRM_MCP_QUERY_TIMEOUT_MS, '3000');
    const config = loadConfig({ CRM_MCP_ENV_FILE: envPath, CRM_MCP_QUERY_TIMEOUT_MS: '3000' }, { loadEnvFile: true });
    assert.equal(config.mode, 'fixture');
    assert.equal(config.queryTimeoutMs, 3000);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('postgres mode validates a proper read-only role URL and never exposes secrets', () => {
  const config = loadConfig(basePostgresEnv(), { loadEnvFile: false });
  assert.equal(config.mode, 'postgres');
  assert.equal(config.expectedRole, 'medexone_crm_mcp_ro');
  assert.equal(config.sslMode, 'verify-full');
  assert.deepEqual(config.ssl, { rejectUnauthorized: true, minVersion: 'TLSv1.2' });
  assert.equal(config.connectionString.includes('sslmode'), false, 'sslmode must be stripped so explicit ssl config is used');
  assert.equal(config.hostConfigured, true);
  assert.equal(config.databaseConfigured, true);
  const described = JSON.stringify(describeConfig(config));
  assert.equal(described.includes('super-secret-pw'), false);
  assert.equal(described.includes('db.example.invalid'), false);
  assert.equal(described.includes('postgresql://'), false);
});

test('postgres mode requires a database URL', () => {
  expectConfigError(() => loadConfig({ CRM_MCP_MODE: 'postgres' }, { loadEnvFile: false }), /CRM_MCP_DATABASE_URL/);
});

test('postgres mode rejects admin, service_role and other usernames without echoing the URL', () => {
  for (const username of ['postgres', 'service_role', 'anon', 'authenticated', 'medexone_app']) {
    const url = `postgresql://${username}:secret-value@db.example.invalid:5432/postgres`;
    try {
      loadConfig(basePostgresEnv({ CRM_MCP_DATABASE_URL: url }), { loadEnvFile: false });
      assert.fail(`expected rejection for ${username}`);
    } catch (err) {
      assert.ok(err instanceof ConnectorError);
      assert.equal(err.code, 'CONFIG_ERROR');
      assert.equal(err.message.includes('secret-value'), false);
      assert.equal(err.message.includes('db.example.invalid'), false);
    }
  }
});

test('postgres mode accepts a percent-encoded role username', () => {
  const url = 'postgresql://medexone_crm_mcp_ro:p%40ss@db.example.invalid:5432/postgres';
  const config = loadConfig(basePostgresEnv({ CRM_MCP_DATABASE_URL: url }), { loadEnvFile: false });
  assert.equal(config.expectedRole, 'medexone_crm_mcp_ro');
  assert.equal(JSON.stringify(describeConfig(config)).includes('p%40ss'), false);
});

test('postgres mode rejects a mismatched expected role name', () => {
  expectConfigError(() => loadConfig(basePostgresEnv({ CRM_MCP_EXPECTED_DB_ROLE: 'postgres' }), { loadEnvFile: false }), /medexone_crm_mcp_ro/);
});

test('postgres mode rejects bad schemes, missing hosts and malformed URLs', () => {
  expectConfigError(() => loadConfig(basePostgresEnv({ CRM_MCP_DATABASE_URL: 'mysql://medexone_crm_mcp_ro:pw@host/db' }), { loadEnvFile: false }));
  expectConfigError(() => loadConfig(basePostgresEnv({ CRM_MCP_DATABASE_URL: 'not a url' }), { loadEnvFile: false }));
  expectConfigError(() => loadConfig(basePostgresEnv({ CRM_MCP_DATABASE_URL: 'postgresql://medexone_crm_mcp_ro:pw@/postgres' }), { loadEnvFile: false }), /valid PostgreSQL connection URL|host/i);
});

test('postgres mode supports require TLS mode and rejects other TLS modes', () => {
  const config = loadConfig(basePostgresEnv({ CRM_MCP_DB_SSL_MODE: 'require' }), { loadEnvFile: false });
  assert.deepEqual(config.ssl, { rejectUnauthorized: false, minVersion: 'TLSv1.2' });
  expectConfigError(() => loadConfig(basePostgresEnv({ CRM_MCP_DB_SSL_MODE: 'disable' }), { loadEnvFile: false }), /CRM_MCP_DB_SSL_MODE/);
  expectConfigError(() => loadConfig(basePostgresEnv({ CRM_MCP_DB_SSL_CA_PATH: path.join(os.tmpdir(), 'missing-ca.pem') }), { loadEnvFile: false }), /CRM_MCP_DB_SSL_CA_PATH/);
});

test('runtime bounds reject out-of-range and non-integer values', () => {
  expectConfigError(() => loadConfig({ CRM_MCP_MODE: 'fixture', CRM_MCP_QUERY_TIMEOUT_MS: '999999' }, { loadEnvFile: false }));
  expectConfigError(() => loadConfig({ CRM_MCP_MODE: 'fixture', CRM_MCP_QUERY_TIMEOUT_MS: 'abc' }, { loadEnvFile: false }));
  expectConfigError(() => loadConfig({ CRM_MCP_MODE: 'fixture', CRM_MCP_MAX_CONCURRENCY: '0' }, { loadEnvFile: false }));
  expectConfigError(() => loadConfig({ CRM_MCP_MODE: 'fixture', CRM_MCP_MAX_CONCURRENCY: '9' }, { loadEnvFile: false }));
  expectConfigError(() => loadConfig({ CRM_MCP_MODE: 'fixture', CRM_MCP_MAX_QUEUE: '-1' }, { loadEnvFile: false }));
  expectConfigError(() => loadConfig({ CRM_MCP_MODE: 'fixture', CRM_MCP_RETRY_DELAY_MS: '6000' }, { loadEnvFile: false }));
});
