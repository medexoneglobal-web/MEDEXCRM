export class ConnectorError extends Error {
  constructor(code, message, { retryable = false } = {}) {
    super(message);
    this.name = 'ConnectorError';
    this.code = code;
    this.retryable = retryable;
    this.publicMessage = message;
  }
}

const ERROR_META = Object.freeze({
  CONFIG_ERROR: { retryable: false },
  INVALID_FILTER: { retryable: false },
  NOT_FOUND: { retryable: false },
  AUTH_FAILED: { retryable: false },
  PERMISSION_DENIED: { retryable: false },
  READ_ONLY_GUARD: { retryable: false },
  SCHEMA_MISSING: { retryable: false },
  SOURCE_UNAVAILABLE: { retryable: true },
  SOURCE_TIMEOUT: { retryable: true },
  SOURCE_RATE_LIMITED: { retryable: true },
  RATE_LIMITED: { retryable: true },
  INTERNAL_ERROR: { retryable: false }
});

export function isKnownErrorCode(code) {
  return Object.prototype.hasOwnProperty.call(ERROR_META, code);
}

export function isAutoRetryable(err) {
  return err instanceof ConnectorError && (err.code === 'SOURCE_UNAVAILABLE' || err.code === 'SOURCE_RATE_LIMITED');
}

/**
 * Map arbitrary database/network errors to fixed, non-sensitive connector errors.
 * Raw driver messages are never returned to the client or written to logs.
 */
export function mapSourceError(err) {
  if (err instanceof ConnectorError) return err;
  const code = typeof err?.code === 'string' ? err.code : '';
  const msg = typeof err?.message === 'string' ? err.message : '';

  if (code === '28P01' || code === '28000' || code === '3D000') {
    return new ConnectorError('AUTH_FAILED', 'Source authentication failed; the credential may be expired, rotated or revoked.', { retryable: false });
  }
  if (code === '42501' || code === '25006') {
    return new ConnectorError('PERMISSION_DENIED', 'Source denied permission for this read-only operation.', { retryable: false });
  }
  if (code === '42P01' || code === '42703') {
    return new ConnectorError('SCHEMA_MISSING', 'Required read-only reporting view or column is missing; ask the database owner to verify the SQL setup.', { retryable: false });
  }
  if (code === '57014' || code === 'ETIMEDOUT' || /timeout/i.test(msg)) {
    return new ConnectorError('SOURCE_TIMEOUT', 'Source query timed out within the configured limit.', { retryable: true });
  }
  if (code === '53300' || code === '53400') {
    return new ConnectorError('SOURCE_RATE_LIMITED', 'Source is rate limiting or has too many connections; retry later.', { retryable: true });
  }
  if (['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EHOSTUNREACH', 'ENETUNREACH', 'EPIPE', '57P01', '57P02', '57P03', '08000', '08003', '08006'].includes(code)) {
    return new ConnectorError('SOURCE_UNAVAILABLE', 'Source is unavailable; retry later.', { retryable: true });
  }
  return new ConnectorError('INTERNAL_ERROR', 'Unexpected source or connector error.', { retryable: false });
}

export function publicErrorEnvelope(err, requestId) {
  const mapped = mapSourceError(err);
  const meta = ERROR_META[mapped.code] ?? { retryable: false };
  return {
    schema_version: '1.0.0',
    request_id: requestId,
    ok: false,
    error: {
      code: mapped.code,
      message: mapped.publicMessage,
      retryable: Boolean(mapped.retryable || meta.retryable),
      request_id: requestId
    }
  };
}

export function withTimeout(promise, timeoutMs) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new ConnectorError('SOURCE_TIMEOUT', 'Source query timed out within the configured limit.', { retryable: true }));
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

export function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
