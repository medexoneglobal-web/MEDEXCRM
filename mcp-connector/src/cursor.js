import { ConnectorError } from './errors.js';

export function encodeCursor(kind, afterId) {
  if (!Number.isSafeInteger(afterId) || afterId < 1) {
    throw new ConnectorError('INVALID_FILTER', 'Cannot encode cursor for invalid source ID.');
  }
  return Buffer.from(JSON.stringify({ v: 1, k: kind, a: afterId }), 'utf8').toString('base64url');
}

export function decodeCursor(cursor, expectedKind) {
  if (typeof cursor !== 'string' || cursor.length === 0 || cursor.length > 512 || !/^[A-Za-z0-9_-]+$/.test(cursor)) {
    throw new ConnectorError('INVALID_FILTER', 'Invalid cursor.');
  }
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw new ConnectorError('INVALID_FILTER', 'Invalid cursor.');
  }
  if (
    !parsed ||
    parsed.v !== 1 ||
    parsed.k !== expectedKind ||
    !Number.isSafeInteger(parsed.a) ||
    parsed.a < 1
  ) {
    throw new ConnectorError('INVALID_FILTER', 'Invalid cursor for this tool or filter set.');
  }
  return parsed.a;
}
