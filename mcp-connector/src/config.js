import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { ConnectorError } from './errors.js';
import {
  DEFAULT_QUERY_TIMEOUT_MS,
  MAX_CONCURRENCY,
  MAX_QUEUE,
  MAX_QUERY_TIMEOUT_MS,
  READONLY_ROLE
} from './constants.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PACKAGE_ROOT = path.resolve(__dirname, '..');
export const DEFAULT_FIXTURE_PATH = path.join(PACKAGE_ROOT, 'test', 'fixtures', 'crm-fixture.json');

function configError(message) {
  return new ConnectorError('CONFIG_ERROR', message);
}

function parseBoundedInt(value, fallback, min, max, name) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw configError(`${name} must be an integer between ${min} and ${max}.`);
  }
  return n;
}

/**
 * Load environment variables from an explicit env file or the package .env.
 * Explicit process environment values take precedence over file values.
 * Secrets are never logged or included in error messages.
 */
export function resolveEnvironment(env = process.env, { loadEnvFile = true } = {}) {
  if (!loadEnvFile) return { ...env };
  const explicitPath = env.CRM_MCP_ENV_FILE;
  const envPath = explicitPath ? path.resolve(explicitPath) : path.join(PACKAGE_ROOT, '.env');
  if (!fs.existsSync(envPath)) {
    if (explicitPath) {
      throw configError('CRM_MCP_ENV_FILE is set but the file does not exist.');
    }
    return { ...env };
  }
  let parsed;
  try {
    parsed = dotenv.parse(fs.readFileSync(envPath));
  } catch {
    throw configError('Unable to read the configured env file.');
  }
  return { ...parsed, ...env };
}

function buildSslConfig(mode, caPath) {
  if (mode === 'verify-full') {
    const ssl = { rejectUnauthorized: true, minVersion: 'TLSv1.2' };
    if (caPath) {
      try {
        ssl.ca = fs.readFileSync(path.resolve(caPath), 'utf8');
      } catch {
        throw configError('CRM_MCP_DB_SSL_CA_PATH could not be read.');
      }
    }
    return ssl;
  }
  if (mode === 'require') {
    return { rejectUnauthorized: false, minVersion: 'TLSv1.2' };
  }
  throw configError('CRM_MCP_DB_SSL_MODE must be "verify-full" (recommended) or "require".');
}

/**
 * Validate config and prepare PostgreSQL connection settings without ever
 * exposing the URL/password. The role is pinned to medexone_crm_mcp_ro so CRM
 * admin/service_role credentials cannot be used accidentally.
 */
export function loadConfig(rawEnv = process.env, { loadEnvFile = true } = {}) {
  const env = resolveEnvironment(rawEnv, { loadEnvFile });
  const mode = (env.CRM_MCP_MODE || 'postgres').trim().toLowerCase();
  if (mode !== 'postgres' && mode !== 'fixture') {
    throw configError('CRM_MCP_MODE must be "postgres" or "fixture".');
  }

  const queryTimeoutMs = parseBoundedInt(env.CRM_MCP_QUERY_TIMEOUT_MS, DEFAULT_QUERY_TIMEOUT_MS, 1000, MAX_QUERY_TIMEOUT_MS, 'CRM_MCP_QUERY_TIMEOUT_MS');
  const maxConcurrency = parseBoundedInt(env.CRM_MCP_MAX_CONCURRENCY, MAX_CONCURRENCY, 1, 5, 'CRM_MCP_MAX_CONCURRENCY');
  const maxQueue = parseBoundedInt(env.CRM_MCP_MAX_QUEUE, MAX_QUEUE, 0, 100, 'CRM_MCP_MAX_QUEUE');
  const retryDelayMs = parseBoundedInt(env.CRM_MCP_RETRY_DELAY_MS, 150, 0, 5000, 'CRM_MCP_RETRY_DELAY_MS');

  const base = {
    mode,
    queryTimeoutMs,
    maxConcurrency,
    maxQueue,
    retryDelayMs
  };

  if (mode === 'fixture') {
    const fixturePath = env.CRM_MCP_FIXTURE_PATH
      ? path.resolve(env.CRM_MCP_FIXTURE_PATH)
      : DEFAULT_FIXTURE_PATH;
    if (!fs.existsSync(fixturePath)) {
      throw configError('Fixture data file was not found at CRM_MCP_FIXTURE_PATH.');
    }
    return { ...base, fixturePath };
  }

  const expectedRole = (env.CRM_MCP_EXPECTED_DB_ROLE || READONLY_ROLE).trim();
  if (expectedRole !== READONLY_ROLE) {
    throw configError(`CRM_MCP_EXPECTED_DB_ROLE must be "${READONLY_ROLE}"; administrator and application roles are not permitted.`);
  }
  const databaseUrl = (env.CRM_MCP_DATABASE_URL || '').trim();
  if (!databaseUrl) {
    throw configError('CRM_MCP_DATABASE_URL is required in postgres mode and must be provided via a secure local environment, not committed.');
  }
  let url;
  try {
    url = new URL(databaseUrl);
  } catch {
    throw configError('CRM_MCP_DATABASE_URL is not a valid PostgreSQL connection URL.');
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw configError('CRM_MCP_DATABASE_URL must use the postgres:// or postgresql:// scheme.');
  }
  let urlUser;
  try {
    urlUser = decodeURIComponent(url.username);
  } catch {
    throw configError('CRM_MCP_DATABASE_URL contains an invalid username encoding.');
  }
  if (urlUser !== READONLY_ROLE) {
    throw configError(`CRM_MCP_DATABASE_URL username must be "${READONLY_ROLE}"; administrator, service_role and application credentials are rejected.`);
  }
  if (!url.hostname) {
    throw configError('CRM_MCP_DATABASE_URL must include a database host.');
  }
  const sslMode = (env.CRM_MCP_DB_SSL_MODE || 'verify-full').trim().toLowerCase();
  if (sslMode !== 'verify-full' && sslMode !== 'require') {
    throw configError('CRM_MCP_DB_SSL_MODE must be "verify-full" (recommended) or "require".');
  }
  const ssl = buildSslConfig(sslMode, env.CRM_MCP_DB_SSL_CA_PATH || null);

  // Remove sslmode from the URL so node-postgres cannot override our explicit
  // TLS configuration (connection-string parsing otherwise overwrites ssl).
  url.searchParams.delete('sslmode');
  const sanitizedUrl = url.toString();

  return {
    ...base,
    expectedRole,
    connectionString: sanitizedUrl,
    ssl,
    sslMode,
    // Never expose databaseUrl/connectionString in logs or tool output.
    hostConfigured: Boolean(url.hostname),
    databaseConfigured: Boolean(url.pathname && url.pathname !== '/')
  };
}

export function describeConfig(config) {
  return {
    mode: config.mode,
    expected_role: config.mode === 'postgres' ? config.expectedRole : null,
    ssl_mode: config.mode === 'postgres' ? config.sslMode : null,
    query_timeout_ms: config.queryTimeoutMs,
    max_concurrency: config.maxConcurrency
  };
}
