# Test Report

This report distinguishes **real executed tests**, **fixture/simulated tests** and **blocked/not-run live checks**. No live CRM data or production database was modified. Tests use synthetic data in `test/fixtures/crm-fixture.json` except where a test asserts startup/config or static SQL guardrails.

## How tests are run

```powershell
Set-Location 'C:\Users\N6745\Music\Cloud\crm-system\mcp-connector'
& 'C:\Program Files\nodejs\npm.cmd' test
& 'C:\Program Files\nodejs\npm.cmd' run smoke
```

`npm test` runs `node --test` over `test/*.test.js`. `npm run smoke` runs the real MCP STDIO client/server handshake against fixture mode.

## Suite coverage (executed locally)

| Area | File | What is verified |
|---|---|---|
| Config and startup | `test/config.test.js` | postgres/fixture config, env precedence, credential role pinning, admin/service_role rejection, TLS mode/CA validation, bounds, secret-free describe/errors |
| Contract and schemas | `test/contract.test.js` | all 12 tools registered/output schemas; metadata; nulls and absent fields; decimal/free-text distinction; timezone conversion and invalid filter rejection; pagination envelope; mapping template/unresolved rows; sensitive/excluded key absence in outputs/audit |
| Pagination and snapshots | `test/pagination.test.js` | >2-page keyset pagination; cursor opacity/validation; no silent duplicates/omissions; concurrent insert across pages; in-place update/delete between pages with watermark/catch-up strategy and documented limitations |
| Access control | `test/access.test.js` | unauthorised/unknown filters and IDs rejected; fixture repository write methods denied; views expose allowlisted columns only; unauthenticated/missing URL and administrator/`service_role` credential startup rejection (no CRM data on stdout/stderr secrets) |
| Resilience | `test/resilience.test.js` | auth expiry/revocation-style source errors, source outage, timeout, rate limiting/bounded queue, partial response handling, unavailable history/metadata degraded behaviour, structured errors and no secret leaks |
| Reconciliation | `test/reconciliation.test.js` | fixed-period deal/contract counts and monetary-total reconciliation on synthetic fixture by currency/tax basis; explains unavailable monetary amounts and that CRM value is not posted revenue |
| MCP protocol smoke | `test/server.test.js` | actual MCP client over STDIO: initialize, list tools, read-only annotations, metadata, paginated retrieval, invalid filter/unknown tool/over-limit errors, structured envelopes, secret-free audit/stderr |
| SQL guardrails | `test/sql-guardrails.test.js` | SQL 001/002/003/999 guardrails (role flags, read-only defaults, no secrets, grant allowlist, view allowlists, rollback safety, no public table alteration), mapping template header, `.env.example` placeholders, package pinning, required handover docs existence and credential-pattern check |

## Representative and reconciliation tests

- **Five representative record checks (test #4 of assignment):** covered as **fixture-backed simulated checks** in contract/reconciliation tests using synthetic customer/deal/contract/implementation records; IDs are synthetic. **Live check against independent source query/approved UI is BLOCKED** because no approved read-only database credential/role exists yet; admin/`service_role` credentials must not be used. The shared report contains no real sensitive details.
- **Fixed-period count/monetary reconciliation (test #5):** executed on synthetic fixtures by currency/tax basis. The test verifies the connector reports counts truthfully and reports monetary fields as null with warnings (CRM value != posted revenue). **Live period reconciliation is BLOCKED** pending the read-only credential.
- **Access write-denial (test #3):** exercised only against fixture/in-memory repository and static SQL guardrails; **never attempted against live business records**. Live DB privilege verification is prepared in `sql/003_verify_readonly_setup.sql` and must be run by the owner.
- **Auth expiry/revocation/outage/timeout/rate-limit/partial/unavailable history (test #6):** exercised through fixture repository fault injection, simulated source errors and concurrency queue/timeout tests. **Live STDIO source credential revocation is BLOCKED** until a live credential and owner-approved setup exist.
- **MCP protocol smoke (test #7):** executed with real `@modelcontextprotocol/client` over STDIO against the server in fixture mode via both `test/server.test.js` and `src/smoke.js`. **Separate Codex client check is NOT attempted**; Ching performs it after handover.

## Results

### Automated test suite (final run)

Final run after all handover documents were written (`node --test`, Node v24.19.0, captured in `test-run-5.txt`):

- Tests: **79**
- Passed: **79**
- Failed: **0**
- Cancelled / skipped / todo: **0 / 0 / 0**
- Duration: **4471.5025 ms**

For transparency, the immediately preceding run (before the handover docs existed) executed 79 tests: 78 passed, 1 failed, where the single failure was the required-doc check reporting `required file missing: README.md`.

### MCP smoke (`src/smoke.js`, fixture mode)

- Exit code: `0`
- Result: `"smoke": "passed"`
- Server: `medexone-crm-readonly@1.0.0`, schema `1.0.0`, approved entity `Medexone`
- Tools listed: `12`
- Health status: `ok`
- Metadata top-level `source_as_of`: `2026-03-15T00:00:00.000Z`
- Paginated retrieval: `pages: 2`, `records: 6`, `has_more: true`, `total_count: 14` (synthetic fixture), no duplicate IDs across pages
- Stderr/audit secret scan: passed (no fixture credential/URLs/excluded keys)

## Failures fixed during implementation (for transparency)

- Fixed views/schema field allowlists and optional `after_*` cursor filter fields.
- Fixed cursor validation (`afterId >= 1`).
- Fixed audit filter scope logging to record only keys/presence flags, not raw filter values.
- Fixed test expectations/opaque-cursor, concurrent-insert and in-place-update pagination scenarios.
- Fixed metadata top-level `source_as_of` and outer timeout guard so degraded health is reported as structured status.
- Fixed SQL guardrail allowlists and rollback notice/NOLOGIN checks.

## Blocked / not run

- Live Supabase connection in postgres mode (no read-only role/password yet).
- Live five-record source cross-check and live period reconciliation.
- Live credential rotation/revocation and live source fault tests.
- Codex client connection/verification (belongs to Ching).
- Deployment (not requested/approved; see `DEPLOYMENT.md`).
