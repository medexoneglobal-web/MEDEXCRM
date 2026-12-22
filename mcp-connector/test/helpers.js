import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAuditLogger } from '../src/audit.js';
import { FixtureRepository } from '../src/repository-fixture.js';
import { CrmService } from '../src/service.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PACKAGE_ROOT = path.resolve(__dirname, '..');
export const FIXTURE_PATH = path.join(__dirname, 'fixtures', 'crm-fixture.json');

export function loadRawFixture() {
  return JSON.parse(fs.readFileSync(FIXTURE_PATH, 'utf8'));
}

export function fixtureConfig(overrides = {}) {
  return {
    mode: 'fixture',
    queryTimeoutMs: 5000,
    maxConcurrency: 2,
    maxQueue: 10,
    retryDelayMs: 0,
    fixturePath: FIXTURE_PATH,
    ...overrides
  };
}

export function makeService({ fixture = null, config = {}, audit = null, gate = null, repository = null, now = null } = {}) {
  const repo = repository ?? new FixtureRepository(fixture ? { fixture } : { fixturePath: FIXTURE_PATH });
  const logs = [];
  const auditLogger =
    audit ??
    createAuditLogger({
      sink: {
        write(chunk) {
          for (const line of String(chunk).split(/\r?\n/)) {
            if (line.trim()) logs.push(JSON.parse(line));
          }
        }
      }
    });
  const service = new CrmService({
    repository: repo,
    config: fixtureConfig(config),
    audit: auditLogger,
    gate,
    ...(now ? { now } : {})
  });
  return { service, repo, logs };
}

export async function callOk(service, toolName, args = {}) {
  const outcome = await service.callTool(toolName, args);
  assert.equal(outcome.ok, true, `expected ok for ${toolName} ${JSON.stringify(args)} but got ${JSON.stringify(outcome)}`);
  return outcome.result;
}

export async function callErr(service, toolName, args = {}) {
  const outcome = await service.callTool(toolName, args);
  assert.equal(outcome.ok, false, `expected error for ${toolName} ${JSON.stringify(args)} but got success`);
  return outcome.error;
}

export { createAuditLogger };
