# Acceptance Test Report — Read-Only CRM MCP Connector

- **Report date:** 2026-12-22 (local system date)
- **Test executor:** AI (QoderWork) running local automated tests and the local MCP smoke client. No independent human reviewer record (`TEAM_CHECK.md`) was supplied; **independent checks are not complete**. Human checks still required are listed in §7. Codex connection and verification were not performed by this team and belong to Ching.
- **Scope:** Acceptance execution requested in the CRM build prompt and the follow-up test prompt, run against the connector in `crm-system/mcp-connector`. This final report is included in the transferable handover package (`Medexone_CRM_Connector_Handover.zip`).
- **Data safety statement:** No live CRM/Supabase records were read, modified, inserted or deleted. No live CRM connection was opened. All executed data tests ran against the synthetic local fixture (`test/fixtures/crm-fixture.json` — synthetic Medexone rows 1–14 plus synthetic other-entity rows 9001–9002) or in-memory fault injection. No credentials or secret values are reproduced in this report.

## 1. Built / Tested / Deployed (kept separate)

| Dimension | Status | Details |
|---|---|---|
| **Built** | **Yes (local package)** | Local STDIO MCP connector package `medexone-crm-mcp-readonly` v1.0.0, schema version `1.0.0`, in `crm-system/mcp-connector` on branch `feature/readonly-crm-mcp`, base commit `23f65f9`. Includes 12 narrow read-only tools, fixture and PostgreSQL repositories, SQL setup/verification/rollback scripts (`sql/001`–`003`, `999`), mapping template, 8 handover documents, and automated tests. This acceptance pass added `test/acceptance.test.js` and updated this `TEST_REPORT.md` (not committed — no commit was requested). |
| **Tested** | **Yes — fixture/simulated acceptance only** | Full automated suite executed: **81/81 pass, 0 fail, 0 skipped/cancelled/todo**; MCP STDIO client/server smoke passed (exit 0). Live-source acceptance was **not** executed (see Skipped/Blocked). |
| **Deployed** | **No** | No production deployment, no hosted/public endpoint, no OAuth server, no live database role/views applied. The connector is a local STDIO pilot package that is not yet pointed at the live CRM. Deployment decision/approval remains with the owner (`DEPLOYMENT.md`). |

**Codex connection and verification:** **not performed and not claimed.** This remains Ching's later responsibility. No Codex client was installed or configured here, and no request is made to Hazleen or other team members to perform Codex connection/verification.

## 2. Environment

| Item | Value |
|---|---|
| OS | Windows 22H2, PowerShell |
| Node.js | v24.19.0 (`C:\Program Files\nodejs\node.exe`) |
| npm | 11.17.0 (`C:\Program Files\nodejs\npm.cmd`) |
| Connector package | `medexone-crm-mcp-readonly` v1.0.0, MCP server `medexone-crm-readonly@1.0.0`, schema `1.0.0` |
| MCP libraries | `@modelcontextprotocol/server` 2.6.0 (STDIO), `@modelcontextprotocol/client` 2.6.0 (tests/smoke); `zod` ^4.6.7, `pg` ^8.23.1, `dotenv` ^18.0.10 |
| Working directory for commands | `C:\Users\N6745\Music\Cloud\crm-system\mcp-connector` |
| Execution mode | `fixture` (synthetic local JSON fixture, no database connection) |
| Live source configuration | **Absent.** No `mcp-connector/.env`; no `CRM_MCP_*` environment variables set. The parent `crm-system/.env` was checked by variable name only (no values read/printed) and contains only `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` — these are not an approved connector read-only identity and were not used. |
| Approved entity scope | `Medexone` only |

## 3. Commands executed

```powershell
Set-Location 'C:\Users\N6745\Music\Cloud\crm-system\mcp-connector'
& 'C:\Program Files\nodejs\node.exe' --test
& 'C:\Program Files\nodejs\node.exe' src/smoke.js
& 'C:\Program Files\nodejs\node.exe' --test --test-reporter=tap
& 'C:\Program Files\nodejs\node.exe' --test test/acceptance.test.js test/reconciliation.test.js test/pagination.test.js test/access.test.js test/resilience.test.js test/server.test.js
```

- `node --test` runs `test/*.test.js` plus `test/helpers.js` (Node discovers all `.js` under `test/`; `helpers.js` has no assertions and is counted as one empty passing file entry). The suite contains **80 named test cases** + 1 empty helper-module entry = **81 TAP pass items**.
- `src/smoke.js` uses the real `@modelcontextprotocol/client` over STDIO to spawn the server, initialize, list tools, call metadata/health and retrieve paginated records.
- No other commands touched live systems.

## 4. Passed / Failed / Skipped / Mocked (separated)

### 4.1 Passed (executed locally)

| Result set | Count | Evidence |
|---|---|---|
| Full suite (`node --test`) | **81/81 pass, 0 fail, 0 skipped/todo** | `tests 81`, `pass 81`, `fail 0`, `skipped 0`, `duration_ms 2347.4766` |
| Targeted acceptance-related run (acceptance, reconciliation, pagination, access, resilience, server) | **36/36 pass, 0 fail** | `tests 36`, `pass 36`, `fail 0`, `skipped 0`, `duration_ms 3046.3821` |
| MCP smoke (`src/smoke.js`) | **passed**, exit `0` | JSON summary in §5.A |

### 4.2 Failed

**None.** 0 failing tests in the executed suite. No live acceptance item was executed against live data, so no live item is reported as failed.

### 4.3 Skipped / Blocked (not executed)

| Item | Why blocked | What is needed |
|---|---|---|
| Live PostgreSQL/Supabase startup in `postgres` mode; live `crm_health_check` / `crm_get_metadata` | No owner-approved read-only credential/role exists; admin/service_role credentials are explicitly rejected and must not be used | Owner/DBA provisions the least-privilege read-only role/views in an approved environment and supplies credentials via secure local env/secret store |
| Live five-representative-record cross-check vs independent approved source query or original-system UI | No live read-only connection | Owner-approved independent read-only query or CRM UI access for the checker |
| Live fixed-period record count reconciliation with identical filters/entity/time boundaries | No live read-only connection | Same as above |
| Live pagination/watermark/concurrent-change observation on the real source | No live read-only connection | Same as above; plus stable live observation window |
| Live credential expiry/revocation, source outage, timeout, rate-limit and partial-response drills | Only fixture/simulated failures were exercised; changing/revoking a live credential would affect live access and must be planned with the owner | Approved isolated/test environment or owner-coordinated credential drill |
| Live write-denial privilege probe on the database | Must not touch live business records; never attempted live | Run only with owner approval in an isolated DB/test transaction or review `sql/003_verify_readonly_setup.sql` output; project rule is never to test writes on live records |
| Deployment / hosted endpoint / public exposure | Not requested/approved; local STDIO was the chosen pilot | Owner approval via `DEPLOYMENT.md` |
| Codex client connection and verification | Belongs to Ching's later responsibility | Ching performs after handover; not requested from Hazleen or team members |

### 4.4 Mocked / Simulated / Fixture-backed

These passed, but their evidence is fixture, stub or injected-error based, **not** live CRM evidence:

- **Synthetic dataset:** all customer/deal/contract/implementation/change records and IDs (`contact:1`–`14`, `deal:11`–`18`, `service_id` 201–204, other-entity 9001/9002) are synthetic fixture rows.
- **Repository layer:** `FixtureRepository` (in-memory JSON) is used for tool/service acceptance tests. Fault-injection tests simulate source outage, timeout, rate-limit, auth failure, partial response, concurrency gate and unavailable history.
- **PostgreSQL repository tests:** verify emitted SQL, read-only transaction guard, rollback and pool config using a stub/instrumented client; they do not connect to a real PostgreSQL server.
- **Unauthorised/write-denial tests:** SQL guard tests use a stub client; write-denial tests target only the fixture repository/stub source, never live records. An attempt to invoke fixture write helpers (`updateCustomer`/`deleteCustomer`) is verified to fail while fixture data remains unchanged.
- **Independent source check (test #55):** independent derivation is computed directly from the raw fixture JSON (without connector mappers), not from live Supabase or the CRM UI.
- **MCP protocol demonstration:** the MCP client is the real SDK client and the server is the real STDIO server, but it runs in fixture mode.

## 5. Acceptance results with expected/actual and redacted evidence

### A. MCP startup, tool discovery and retrieval via actual local client — PASSED (fixture mode)

- **Tests:** `server.test.js` TAP #70–#71; `src/smoke.js`.
- **Expected:** real STDIO server starts, initializes via MCP protocol, lists exactly the 12 read-only tools, returns metadata/health, and serves paginated retrieval without secrets.
- **Actual (smoke output, redacted):**
  ```json
  {
    "smoke": "passed",
    "mode": "fixture",
    "server": "medexone-crm-readonly@1.0.0",
    "schema_version": "1.0.0",
    "connector_mode_reported": "fixture",
    "approved_entity": "Medexone",
    "tool_count": 12,
    "health_status": "ok",
    "source_as_of": "2026-03-15T00:00:00.000Z",
    "pagination": { "pages": 2, "records": 6, "has_more": true, "total_count": 14 }
  }
  ```
- **Server protocol test assertions:** initialize succeeds; 12 tools listed; read-only annotations present; metadata and paginated list calls succeed; invalid filter, unknown tool (`crm_execute_sql`) and over-limit requests return structured errors; stderr/audit contain no secrets or raw filter values.

### B. Five representative records vs independent source — FIXTURE PASSED / LIVE SKIPPED

- **Test:** `reconciliation.test.js` TAP #55 (`five representative records match independent raw-fixture derivation`).
- **Expected:** five representative records (customer normal, customer all-null, latest-stage deal with tie-break, contract projection, MTN implementation) match an independent derivation from raw source rows without using connector mappers; unavailable fields surface as `null`.
- **Actual (synthetic IDs):**
  1. `contact:2` — normal customer fields match raw row; forbidden raw keys (`Contact Name`, `PHONE`, `EMAIL ID MAIN`, `PASSWORD/PASSPHRASE`, `INFO`) absent from projection; `xero_contact_id=null`, `xero_mapping_status="no_mapping_source"`.
  2. `contact:4` — absent optional fields all `null` as expected.
  3. `deal:18` — current stage `Won` selected from contact 7's pipeline rows (latest `updated_at`, tie-break highest `id`); absent structured deal fields (`owner_id`, `stage_history`, amounts, currency, etc.) `null`.
  4. `contract:contact:5` — customer-row projection matches raw fields and deal link; absent structured contract fields (`version`, billing/pricing/tax/currency/amendment fields) `null`/`[]`; raw `INFO` not leaked.
  5. `mtn-service:202` — implementation fields match raw MTN service row; `customer_id`, `contract_id`, `deal_id` links derived; absent go-live/acceptance fields `null`.
- **Live check:** **SKIPPED/BLOCKED** — no approved live read-only source credential; not replaced by admin/service_role access.

### C. Fixed-period record counts with identical filters, entity and time boundaries — FIXTURE PASSED / LIVE SKIPPED

- **Tests:** `reconciliation.test.js` TAP #56–#57; boundary/filter tests in `contract.test.js` TAP #31, #34.
- **Expected/Actual:**
  - **Contracts, period `mtn_end_month = 2026-03`:** independent raw-fixture count `4` (IDs `[1,2,3,6]`); connector `total_count=4`, same IDs, `filters_applied.mtn_end_month="2026-03"`, `has_more=false`. Entity scope filtered to Medexone only.
  - **Deals, period `updated_since=2026-01-01T00:00:00Z` (inclusive) to `updated_before=2026-04-01T00:00:00Z` (exclusive):** independent latest-stage count `6`; connector `total_count=6`, identical pipeline IDs `[11,12,13,14,15,18]`; stage mix `{Demo:1, Lead:1, Lost:1, Quotation:1, Won:2}` matched both overall and per-stage filtered counts.
  - **Boundary check:** deals in `[2026-02-01T00:00:00Z, 2026-03-01T00:00:00Z)` expected `[12,13]`; connector returned `[12,13]`. Lower bound inclusive, upper bound exclusive verified for customers at `2026-01-20T10:00:00Z` (`updated_since` includes exact instant; `updated_before` excludes it).
- **Live check:** **SKIPPED/BLOCKED** — same credential constraint.

### D. Pagination >2 pages and snapshot/watermark handling — FIXTURE PASSED

- **Tests:** `pagination.test.js` TAP #47–#54.
- **Expected/Actual:**
  - `list_customers` with `limit=4` over 14 rows: **4 pages**, page sizes `[4,4,4,2]`, IDs `1..14` in order with **no duplicates or omissions**, `total_count=14`, `source_as_of=2026-03-15T00:00:00.000Z`.
  - Filtered pagination (`status=active`, `limit=1`): 10 distinct Active customers across 10 pages.
  - All list tools (contracts, deals, implementations, changes, mapping worksheet) paginate fully; cursor is opaque, tool-specific, validated; cursor after last row returns an empty final page (not an error).
  - **Concurrent insert:** a row inserted mid-pagination appeared on a later page with no duplicate IDs; new snapshot `source_as_of=2026-03-20`, `total_count=15`.
  - **In-place update/delete:** scan returned expected visible IDs without silent duplicates; watermark catch-up using `updated_since` = page-1 `source_as_of` detected updated/unfetched rows `[12,14]`; deleted row `13` omitted from scan; dedupe merge produced 13 unique records.
  - **Documented limitations:** metadata discloses snapshot/watermark limitations (read-committed-per-page fixture behavior; catch-up required for in-place changes/deletes).
- **Live check:** **SKIPPED/BLOCKED**.

### E. Unauthorised access, other entity denial, read-only enforcement — FIXTURE/STATIC PASSED

- **Tests:** acceptance TAP #1–#2; `access.test.js` TAP #3–#11; `config.test.js` TAP #17–#23.
- **Expected/Actual:**
  - Fixture entity boundary: other-entity synthetic rows 9001/9002 are invisible to every tool; watermark unaffected (`2026-03-15`); direct `GET_CUSTOMER contact:9001` returns `NOT_FOUND`; search for the other entity returns `total_count=0`.
  - Acceptance access test: metadata `approved_entity="Medexone"`; every list tool rejects `{entity:...}`, `{entity_id:...}`, `{tenant_id:...}`, `{approved_entity:...}` selectors with `INVALID_FILTER`; get tools and metadata reject entity selectors; other-entity rows remain invisible.
  - Unauthenticated/invalid access: missing/unapproved DB URL, unknown role, admin (`postgres`) and `service_role` credentials are rejected at startup/config with `CONFIG_ERROR`, without printing secrets or CRM data; server exits 1 with empty stdout.
  - Read-only enforcement: SQL guard blocks write/DDL/SET/multi-statement/EXPLAIN etc. before client; only read-only transaction + `SELECT`/`WITH` against `medexone_mcp` views allowed; repository rejects wrong role or non-read-only session with `PERMISSION_DENIED` and rolls back; every `PostgresRepository` method emits only read-only SQL against allowlisted views; pool bounds/TLS checks pass.
  - Static SQL guardrails (TAP #72–#81): role NOLOGIN least privilege with read-only defaults, four views only, SELECT grants only on those views, PUBLIC/anon/authenticated revoked, sensitive columns excluded, verification script read-only, rollback touches only MCP objects.
- **Live note:** live DB role/grant enforcement is **SKIPPED/BLOCKED** until `sql/001`–`003` are applied in an approved environment and `003_verify_readonly_setup.sql` is run by the owner.

### F. Write denial (fixtures/isolated only, never live) — FIXTURE PASSED

- **Tests:** `access.test.js` TAP #4, #5, #6, #7, #11.
- **Expected/Actual:**
  - Repository layers expose no write methods; only the 12 narrow read-only tools are registered; unknown tool fails.
  - SQL guard blocks writes before reaching any client.
  - Simulated source write denial maps to `PERMISSION_DENIED` without data change.
  - Fixture write test: fixture data remains unchanged after tool calls; direct fixture write helpers throw `TypeError`.
  - **No live write was attempted.** A live write-denial probe must only run against an isolated DB/test fixture, never live business records.

### G. Expired/revoked credentials, outages, timeouts, rate limits, partial responses — SIMULATED PASSED / LIVE SKIPPED

- **Tests:** `resilience.test.js` TAP #59–#69; `config.test.js` TAP #17–#23.
- **Expected/Actual:**
  - Auth expiry/revocation-style source errors (`28P01`/`28000`/`3D000`) map to `AUTH_FAILED` without leaking credentials; auth/permission failures are not auto-retried; local credential revocation maps to `AUTH_FAILED` and degrades health; no partial data returned.
  - Source outage retried at most once then returns structured secret-free `SOURCE_UNAVAILABLE`; transient outage recovers on the single bounded retry.
  - Query timeout returns `SOURCE_TIMEOUT` without retry and never partial records; metadata/health degrade gracefully with safe error codes.
  - Rate limit (`53300`/`53400`) maps to `SOURCE_RATE_LIMITED` and is retried once; bounded concurrency gate rejects excess calls with `RATE_LIMITED` and queues within bound.
  - Partial repository response (missing `lastSourceId`) becomes `INTERNAL_ERROR`, not success; PostgreSQL transaction rolls back when page query fails after count succeeds.
  - Error mapping covers permission (`42501`/`25006` → `PERMISSION_DENIED`), schema (`42P01`/`42703` → `SCHEMA_MISSING`), network (`ECONN*` → `SOURCE_UNAVAILABLE`), unknown → `INTERNAL_ERROR`, with no raw details.
  - Unavailable history is disclosed explicitly; delete change records have `record_id=null`, `customer_id=null`, `changed_fields=[]`; deal stage history/amounts/currency `null`.
- **Live credential drill:** **SKIPPED/BLOCKED**.

### H. Sensitive content exclusion — FIXTURE/STATIC PASSED

- **Tests:** `contract.test.js` TAP #26, #29, #31–#45; `sql-guardrails.test.js` TAP #73–#74, #80; `server.test.js` TAP #71.
- **Expected/Actual:**
  - Fixture-only sensitive values (password/passphrase, email, phone, contact name, internal notes, manager/staff/creator/updater identifiers) are absent from every tool output; excluded keys (`PASSWORD/PASSPHRASE`, `EMAIL ID MAIN`, `INFO`, `old_data`, `new_data`, `changed_by`, `service_by`) absent.
  - Views expose allowlisted columns only; contact details, staff identifiers, secrets, notes and audit payloads excluded.
  - Metadata/health and audit logs contain no secrets or credential URLs; audit logs record entity/tool/request_id/outcome and filter keys/presence flags only (no raw filter values).
  - No patient/clinical fields are exposed by the connector contract; the allowlisted CRM source columns contain no clinical data in the inspected schema (live schema drift still requires owner confirmation — see Human checks).
- **Note:** the redaction checks above are also the redaction evidence for this report; synthetic fixture values are not reproduced.

### I. CRM monetary totals separately by currency and tax basis — FIXTURE PASSED (expected limitation)

- **Tests:** `reconciliation.test.js` TAP #56–#57; `contract.test.js` TAP #26, #33, #36, #38.
- **Expected/Actual:**
  - The CRM source schema has **no structured monetary, currency or tax-basis fields** (raw fixture rows verified to contain no amount/currency/price/discount/monthly/annual/total keys; the only pricing text is free-text `renewal_rate_raw` such as a synthetic "RM ... /quarter (synthetic)" string, which the connector preserves only as raw text and does not sum).
  - Therefore totals **by currency and tax basis are not computable** from CRM data: contract monetary fields (`unit_price`, `discounts`, `tax_treatment`, `currency`, `monthly_value`, `annual_value`, `total_value`) and deal monetary fields (`amount_expected`, `amount_contracted`, `currency`, `amount_type`) are all `null`; `recordsWithCurrency=0`, `recordsWithMonetaryValue=0`, tax bases set `[null]`.
  - `metadata.monetary_semantics.currency=null`, `tax_basis=null`, and summary explicitly states CRM values are not posted revenue; warnings state the absent fields.
  - No guessed currency, tax basis or converted total was produced.
- **Human/product decision needed:** if monetary reconciliation by currency/tax basis is required, an approved structured monetary source (or Xero-side source) must be identified; the connector correctly reports absence rather than inventing totals.

### J. Contract/deal/implementation links — FIXTURE PASSED

- **Tests:** `test/acceptance.test.js` TAP #1; `reconciliation.test.js` TAP #55; `contract.test.js` TAP #33, #36, #38.
- **Expected/Actual:**
  - 14 visible Medexone customers; each contract (`contract:contact:<n>`) resolves to a visible customer and, where present, to that customer's single current deal (`deal:<pipeline_id>`); every implementation resolves to a visible customer, matching contract and deal; each change with non-null `record_id` resolves to `contact:<record_id>`, deletion change has `customer_id=null`; one current deal per customer and tie-break by highest `id`.
  - Mapping worksheet rows match all 14 customer IDs in the same order.
  - Raw-free links are consistent only within the visible Medexone entity; other-entity rows cannot be referenced or resolved.

### K. Customer/clinic-to-Xero mappings — FIXTURE PASSED (missing mappings visible, no guessed writes)

- **Tests:** `reconciliation.test.js` TAP #58; `contract.test.js` TAP #42; `acceptance.test.js` TAP #1.
- **Expected/Actual:**
  - No existing customer/clinic-to-Xero mapping source exists in the inspected CRM schema or repository (no mapping table/field); connector returns `xero_mapping.available=false`, `status="no_mapping_source"`, `auto_confirm_by_name=false`.
  - All 14 visible customers have `xero_contact_id=null`, `xero_mapping_status="no_mapping_source"`, `parent_billing_customer_id=null`; all 14 mapping worksheet rows are `mapping_status="unmatched"` with null `xero_contact_id`/`xero_tenant_id`; 0 confirmed/held mappings.
  - Shared legal name `Acme Health Sdn Bhd` on synthetic rows 1 and 2 is **not** auto-grouped or auto-confirmed; worksheet warning states never to auto-confirm a Xero match solely by customer name.
  - The export is a read-only worksheet/template; no guessed mapping was written to CRM, Xero or any live system.
- **Human check needed:** owner must confirm where authoritative existing Xero mappings live (outside this connector/CRM schema) and, if mappings are to be reconciled, provide an approved read-only mapping source; until then missing mappings stay visibly `no_mapping_source`/`unmatched`.

## 6. Test inventory (all executed tests and their TAP IDs)

| TAP IDs | File | Named tests | Classification | Result |
|---|---|---|---:|---|
| #1–#2 | `test/acceptance.test.js` | 2 | Fixture acceptance | Pass |
| #3–#11 | `test/access.test.js` | 9 | Fixture + static/simulated guardrails | Pass |
| #12–#24 | `test/config.test.js` | 13 | Config/unit (no live connection) | Pass |
| #25–#45 | `test/contract.test.js` | 21 | Fixture contract/redaction/schemas | Pass |
| — | `test/helpers.js` | 0 assertions | Empty helper-module file entry counted by `node --test` | Pass (item) |
| #47–#54 | `test/pagination.test.js` | 8 | Fixture pagination/snapshot/watermark | Pass |
| #55–#58 | `test/reconciliation.test.js` | 4 | Fixture independent-source/reconciliation | Pass |
| #59–#69 | `test/resilience.test.js` | 11 | Fixture + injected-fault/stub SQL | Pass |
| #70–#71 | `test/server.test.js` | 2 | Real MCP client/STDIO server, fixture mode | Pass |
| #72–#81 | `test/sql-guardrails.test.js` | 10 | Static SQL/doc/package guardrails | Pass |

Totals: 80 named tests + 1 empty helper entry = **81 pass items**, **0 failures**.

## 7. Human checks still needed

1. **Owner/DBA (approved environment):** apply/approve `sql/001_create_readonly_role.sql`, `sql/002_create_readonly_views.sql` and run `sql/003_verify_readonly_setup.sql`; create the dedicated read-only credential securely (least-privilege role, no admin/`service_role`) and supply it only via secure local env/secret store — never in chat, docs, reports or commits.
2. **Owner/DBA (live read-only acceptance):** run the blocked live checks in `postgres` mode: STDIO startup/health/metadata, five representative records against an independent approved source query or original CRM UI, fixed-period counts with identical filters/entity/time boundaries, live pagination/watermark observation, and live credential expiry/revocation/outage/timeout/rate-limit drills in an owner-approved isolated environment.
3. **Owner/DBA:** run any write-denial probe **only in an isolated database/test fixture**, never against live business records; confirm `003` output shows read-only role/session and grants restricted to `medexone_mcp` views.
4. **Owner sign-off on data classification:** confirm live source schema has not drifted and still contains no patient/clinical data or secret fields beyond the excluded columns; sign off that redaction rules remain appropriate for the approved Medexone scope.
5. **Owner/product decision on gaps:** confirm authoritative Xero customer mapping source and whether structured currency/tax/monetary fields will be added; current CRM lacks both, and the connector intentionally reports them as missing/null with no guessed mappings.
6. **Deployment decision:** no deployment has occurred; decide whether/when to move beyond the local STDIO pilot per `DEPLOYMENT.md` and owner approval.
7. **Ching (later, separately):** Codex client connection and verification. Not part of this run; do not ask Hazleen or other team members to perform it.

## 8. Redaction, handover package and evidence notes

- **Handover package:** `Medexone_CRM_Connector_Handover.zip` contains the actual source, dependency lockfile (`package-lock.json`), placeholder-only `.env.example`, docs, SQL scripts, template, tests and synthetic fixture under `mcp-connector/`. Excluded: `node_modules`, real `.env`/environment files, passwords/tokens/private keys, logs, backups, customer datasets and the rest of the `crm-system` repo. Package was inspected for secrets and excluded files before sharing; only placeholder connection shapes and synthetic `*.invalid` test values exist. `TEAM_CHECK.md` was not supplied, so no independent reviewer is identified and independent checks are not complete.
- All data evidence above comes from synthetic fixture records; no real customer, clinic, staff, patient or credential data is included.
- No secret values, connection strings, tokens or passwords were printed, stored in this report, or copied into chat. Environment inspection was limited to checking for presence/absence of variable names.
- Test outputs referenced in this report: automated full suite (`node --test`, 81/81 pass, 2347.4766 ms), smoke (`src/smoke.js`, exit 0, JSON summary shown above), targeted acceptance run (36/36 pass, 3046.3821 ms).
- This report does not claim live-source verification, production deployment, independent human verification, or Codex connection/verification.
