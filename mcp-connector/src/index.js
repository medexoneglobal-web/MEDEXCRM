#!/usr/bin/env node
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createAuditLogger } from './audit.js';
import { loadConfig } from './config.js';
import { ConnectorError } from './errors.js';
import { FixtureRepository } from './repository-fixture.js';
import { PostgresRepository } from './repository-postgres.js';
import { createMcpServer } from './server.js';
import { CrmService } from './service.js';

function safeStartupError(err) {
  if (err instanceof ConnectorError) {
    return { event: 'startup_error', code: err.code, message: err.publicMessage };
  }
  return { event: 'startup_error', code: 'INTERNAL_ERROR', message: 'Connector failed to start.' };
}

async function main() {
  let config;
  try {
    config = loadConfig(process.env, { loadEnvFile: true });
  } catch (err) {
    process.stderr.write(`${JSON.stringify(safeStartupError(err))}\n`);
    process.exitCode = 1;
    return;
  }

  let repository;
  try {
    repository =
      config.mode === 'fixture'
        ? new FixtureRepository({ fixturePath: config.fixturePath })
        : new PostgresRepository(config);
  } catch (err) {
    process.stderr.write(`${JSON.stringify(safeStartupError(err))}\n`);
    process.exitCode = 1;
    return;
  }

  const audit = createAuditLogger({ sink: process.stderr });
  const service = new CrmService({ repository, config, audit });

  const handle = serveStdio(() => createMcpServer(service), {
    onerror: (err) => {
      // Never print raw driver details or secrets; only an event marker.
      process.stderr.write(`${JSON.stringify({ event: 'stdio_error', name: err?.name ?? 'Error' })}\n`);
    }
  });

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      await handle.close();
    } catch {
      // Ignore close errors during shutdown.
    }
    try {
      await service.close();
    } catch {
      // Ignore repository close errors during shutdown.
    }
    process.exit(0);
  };

  process.stdin.on('end', shutdown);
  process.stdin.on('close', shutdown);
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  process.stderr.write(`${JSON.stringify(safeStartupError(err))}\n`);
  process.exitCode = 1;
});
