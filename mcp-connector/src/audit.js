import os from 'node:os';
import { APPROVED_ENTITY } from './constants.js';

const SAFE_FILTER_KEYS = new Set([
  'status',
  'stage',
  'service_type',
  'action',
  'customer_status',
  'renewal_status',
  'product_type',
  'mtn_end_month'
]);

const IDENTIFIER_KEYS = ['customer_id', 'deal_id', 'contract_id', 'implementation_id'];

function defaultActor() {
  try {
    return os.userInfo().username || 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * Summarize requested filter scope for audit without writing raw filter values
 * (search text, IDs, statuses, dates), record values, payloads or secrets.
 * Only key names, the numeric limit and presence flags are recorded.
 */
export function summarizeFilterScope(args) {
  const obj = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
  const keys = Object.keys(obj).sort();
  return {
    filter_keys: keys,
    limit: typeof obj.limit === 'number' ? obj.limit : null,
    cursor_present: typeof obj.cursor === 'string' && obj.cursor.length > 0,
    search_provided: typeof obj.search === 'string' && obj.search.length > 0,
    date_filters: ['updated_since', 'updated_before', 'occurred_since', 'occurred_before'].filter((k) => obj[k] != null),
    safe_filter_keys: [...SAFE_FILTER_KEYS].filter((k) => obj[k] != null),
    identifier_filter_keys: IDENTIFIER_KEYS.filter((k) => obj[k] != null)
  };
}

export function createAuditLogger({ sink = process.stderr, actor = defaultActor(), enabled = true } = {}) {
  return {
    log(event) {
      if (!enabled) return;
      const line = JSON.stringify({
        timestamp: new Date().toISOString(),
        actor,
        entity: APPROVED_ENTITY,
        request_id: event.request_id,
        tool: event.tool,
        filter_scope: event.filter_scope,
        outcome: event.outcome,
        error_code: event.error_code ?? null,
        duration_ms: event.duration_ms ?? null,
        record_count: event.record_count ?? null
      });
      try {
        sink.write(`${line}\n`);
      } catch {
        // Audit sink failure must not corrupt the MCP stdio stream or leak data.
      }
    }
  };
}
