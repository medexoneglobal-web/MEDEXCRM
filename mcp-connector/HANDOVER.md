# Handover — Medexone CRM Read-Only MCP Connector

- **Prepared for:** Ching (he will give the package to his Codex chat and perform connection and verification).
- **Prepared by / date:** QoderWork implementation team, 2026-12-22.
- **Assignment boundary:** Hazleen and team members finish their assignment when they deliver this tested, documented handover. Do **not** ask them to use Codex. Codex connection and verification have **not** been performed by this team and belong to Ching.
- **Transferable source package:** `Medexone_CRM_Connector_Handover.zip` (created at `C:\Users\N6745\Music\Cloud\Medexone_CRM_Connector_Handover.zip` on the build machine). The zip contains the complete approved local source package under top-level folder `mcp-connector/`. Do not rely on the build machine folder `C:\Users\N6745\Music\Cloud\crm-system\mcp-connector` being accessible on Ching's machine; use the zip.
- **Version / source:** package `medexone-crm-mcp-readonly` v1.0.0, connector server `medexone-crm-readonly@1.0.0`, schema `1.0.0`; branch `feature/readonly-crm-mcp`, base commit `23f65f9`, release tag `mcp-connector-v1.0.0` (includes the acceptance-test and handover documentation updates).
- **Approved entity scope:** `Medexone` only.

## 1. Status (Built / Tested / Deployed kept separate)

| Dimension | Status | Truthful detail |
|---|---|---|
| **Built** | **Yes — local package** | Complete local STDIO MCP connector in `Medexone_CRM_Connector_Handover.zip`: source, tests, synthetic fixture, SQL setup/verification/rollback, mapping template, placeholder-only `.env.example`, locked dependencies, and all handover documents. No chatbot/AI model/vector DB/dashboard, no write path, no hosted service. |
| **Tested** | **Yes — AI-run fixture/simulated tests only** | AI-run (QoderWork) local automated suite: **81/81 pass, 0 fail, 0 skipped/todo**; MCP STDIO client/server smoke passed (exit 0). All data tests used the synthetic local fixture or stub/injected faults. **No live CRM read/write test was executed.** Live-source checks, independent human review and Codex connection are not complete. |
| **Deployed** | **No — local-only** | **Not deployed.** No hosted endpoint, no public listener, no OAuth server, no Vercel/CRM change, no production database role/views applied, and no production access broadened. Live database setup scripts are proposed and require owner approval (`DEPLOYMENT.md`). |

**Codex connection/verification status:** not attempted and not claimed. The connector is **not** connected in Ching's chat or account; that is Ching's later responsibility.

## 2. What is in the handover package

The zip contains actual files (not just links) under `mcp-connector/`:

- **Documents:** `HANDOVER.md`, `CODEX_CONNECTION.md`, `TEST_REPORT.md`, `DATA_DICTIONARY.md`, `FIELD_MAPPING.md`, `SECURITY.md`, `DEPLOYMENT.md`, `README.md`.
- **Connector source:** `src/` — `index.js`, `server.js`, `service.js`, `config.js`, `constants.js`, `schemas.js`, `validation.js`, `mappers.js`, `cursor.js`, `errors.js`, `audit.js`, `repository-postgres.js`, `repository-fixture.js`, `smoke.js`.
- **Dependency manifest and lockfile:** `package.json`, `package-lock.json` (`@modelcontextprotocol/server` 2.6.0, dev client 2.6.0, `zod` ^4.6.7, `pg` ^8.23.1, `dotenv` ^18.0.10).
- **Placeholder-only configuration:** `.env.example` (no real URL, password or token; `CRM_MCP_DATABASE_URL=` is blank and placeholder shape uses `<password>`/`<db-host>`), `.gitignore`.
- **Database scripts:** `sql/001_create_readonly_role.sql`, `sql/002_create_readonly_views.sql`, `sql/003_verify_readonly_setup.sql`, `sql/999_rollback.sql`.
- **Mapping template:** `templates/xero_contact_mapping_template.csv` (header-only, 16 columns, no customer data).
- **Tests and synthetic fixture:** `test/acceptance.test.js`, `test/access.test.js`, `test/config.test.js`, `test/contract.test.js`, `test/helpers.js`, `test/pagination.test.js`, `test/reconciliation.test.js`, `test/resilience.test.js`, `test/server.test.js`, `test/sql-guardrails.test.js`, and `test/fixtures/crm-fixture.json` (**explicitly synthetic test data only**, not customer data).

**No `TEAM_CHECK.md` was supplied.** No independent reviewer record exists; independent checks are **not complete**. See §3.

### 2.1 Exclusions and package inspection before sharing

The package was inspected before zipping. **Excluded from the zip:**

- `node_modules/` (restore from `package-lock.json` with `npm ci`; not portable across machines).
- Real environment files: no `.env` exists in `mcp-connector/`; the parent `crm-system/.env` and `.env.staging.example` were not copied. (Only `.env.example` placeholders are included.)
- Passwords, API keys, tokens, private keys/certificates, real connection URLs, shell history and secrets of any kind.
- Logs, audit output files, backup files, database files, `.vercel`/deployment state, WhatsApp/tunnel files, screenshots, spreadsheets and any real customer/clinic/patient datasets or production CRM source files.
- The rest of the `crm-system` repository (the connector package is self-contained and does not require the CRM web app to run).

**Inspection performed:** searched package files for private keys, JWTs/long tokens, real credential URLs, real environment file names and log files; confirmed no `.env` or `.log` files in `mcp-connector/`. The only `postgresql://` strings in tests use synthetic `*.invalid` hosts and fake passwords for config/error-path tests, and documentation uses placeholder shapes only. No real secrets or customer records are in the zip.

## 3. AI-run tests vs human checks (and independent-check status)

| Category | Who ran / will run | Status / evidence |
|---|---|---|
| **AI-run automated tests (fixture/simulated)** | QoderWork (AI) — local machine | **Complete: 81/81 pass, 0 fail, 0 skipped/todo**; `node --test`; MCP STDIO smoke exit 0. Details, test IDs and expected/actual evidence in `TEST_REPORT.md`. All data was synthetic fixture/stub; Postgres repository tests used a stub client, not a live database. |
| **Independent checks / `TEAM_CHECK.md`** | No independent reviewer record supplied | **Not complete / not evidenced.** `TEAM_CHECK.md` was not supplied; no reviewer name or independent sign-off exists. The AI-run tests are not a substitute for independent human verification. |
| **Owner/DBA database setup checks** | Medexone database owner (human, owner approval required) | **Pending.** Apply `sql/001` and `sql/002`, run `sql/003_verify_readonly_setup.sql` (all rows `PASS`), enable `LOGIN` and set password only after PASS. |
| **Live read-only acceptance checks** | Owner-approved human reviewer / DBA | **Pending/blocked** (no approved read-only credential exists). Five representative records vs independent source/UI, live fixed-period counts, live pagination/watermark, live credential revocation/fault drills. |
| **Write-denial live probe** | Owner-approved DBA, only in an isolated DB/test fixture | **Pending/blocked by design.** Never test writes against live business records. Fixture-only write denial already passed. |
| **Data classification / schema drift sign-off** | Medexone owner/authorised reviewer | **Pending.** Confirm no patient/clinical data in live source views and approve exclusions. |
| **Product decisions (Xero mapping source, currency/tax/monetary fields)** | Medexone owner/product owner | **Pending.** Current CRM lacks both; connector returns `no_mapping_source`/`unmatched` and `null` monetary fields with warnings. Do not write guessed mappings. |
| **Deployment approval** | Medexone owner | **Pending.** Nothing deployed; a hosted endpoint is not proposed for this pilot. |
| **Codex connection and verification** | **Ching** (later, separate responsibility) | **Not performed by this team and not claimed.** Do not ask Hazleen or team members to do it. |

## 4. Connection details: endpoint, local startup, runtime, permissions

### 4.1 Hosted endpoint

**None.** This is a **local STDIO** pilot, not a hosted service. There is no URL, no listening port, no OAuth, and no deployed staging/production endpoint. A hosted Streamable HTTP + OAuth endpoint is **not deployed or proposed** for this handover; it would require separate owner approval and security work (`SECURITY.md`, `DEPLOYMENT.md`).

### 4.2 Runtime and OS requirements

- Windows 10/11 x64 with PowerShell 5.1+ (use `;` as statement separator; `&&` is not supported in this PowerShell).
- Node.js **>= 20.12.0** (ESM; no build/compile step). Build machine used Node v24.19.0 at `C:\Program Files\nodejs\node.exe` and npm 11.17.0 at `C:\Program Files\nodejs\npm.cmd`. On Ching's machine run `Get-Command node, npm.cmd` and `node --version`; adjust the command path if Node is elsewhere.
- `npm ci` needs access to the npm registry (or an approved mirror/cache) to install locked dependencies. `node_modules` is intentionally not in the zip.
- No Python, database client, or CRM web app is required on the connector machine. The full `crm-system` repo is not needed.
- Live mode additionally needs the owner-approved read-only database setup and a protected local secret/env file outside the repo.

### 4.3 Path assumptions

- Extract `Medexone_CRM_Connector_Handover.zip` to a local approved folder, for example `C:\Medexone` so the connector is at `C:\Medexone\mcp-connector`.
- **Do not assume** `C:\Users\N6745\Music\Cloud\crm-system\mcp-connector` exists on Ching's machine; that was the build machine path only. Replace paths in examples with the actual extraction folder.
- The connector resolves its package root from `src/index.js`, so `cwd` is not required for fixture path defaults, but setting `cwd` to the extracted `mcp-connector` folder is recommended.
- Store the live secret env file outside the extracted repo (for example `C:\Users\<operator>\.medexone\crm-mcp.env`) with ACL restricted to the operator account.

### 4.4 Exact local install / verification / startup commands

After extracting the zip (example path `C:\Medexone\mcp-connector`):

```powershell
$ConnectorHome = 'C:\Medexone\mcp-connector'
Set-Location $ConnectorHome
& 'C:\Program Files\nodejs\npm.cmd' ci
& 'C:\Program Files\nodejs\npm.cmd' test
& 'C:\Program Files\nodejs\npm.cmd' run smoke
```

(If `npm.cmd` is on PATH, `npm.cmd ci` etc. works. If PowerShell blocks `npm.ps1`, call `npm.cmd` explicitly as shown. Adjust the Node path if `node --version` shows a different install location. Use `;`, not `&&`.)

**Fixture-mode STDIO startup (no live credentials):**

```powershell
Set-Location 'C:\Medexone\mcp-connector'
$env:CRM_MCP_MODE = 'fixture'
$env:CRM_MCP_FIXTURE_PATH = 'C:\Medexone\mcp-connector\test\fixtures\crm-fixture.json'
& 'C:\Program Files\nodejs\node.exe' 'C:\Medexone\mcp-connector\src\index.js'
```

This reads only synthetic fixture data. Run directly in a terminal it waits silently for MCP JSON-RPC on stdin; press `Ctrl+C` to stop. Codex normally launches it itself (see `CODEX_CONNECTION.md`).

**Live-mode STDIO startup (only after owner setup and `sql/003` all PASS):**

```powershell
$env:CRM_MCP_ENV_FILE = 'C:\Users\<operator>\.medexone\crm-mcp.env'
& 'C:\Program Files\nodejs\node.exe' 'C:\Medexone\mcp-connector\src\index.js'
```

The env file (created by Ching/owner on the machine, never included in this package) must contain at least:

```text
CRM_MCP_MODE=postgres
CRM_MCP_DATABASE_URL=postgresql://medexone_crm_mcp_ro:<password>@<db-host>:5432/postgres
CRM_MCP_EXPECTED_DB_ROLE=medexone_crm_mcp_ro
CRM_MCP_DB_SSL_MODE=verify-full
```

Use the actual Supabase approved host/port/database values in place of `<db-host>`/port; optional `CRM_MCP_DB_SSL_CA_PATH=<pem-path>` and operational bounds are documented in `.env.example`. Process environment variables override env-file values. Use the connection URL only via the approved secret channel; never paste the real URL/password into chat, TOML config, docs or the zip.

Live smoke (after credential + owner setup): `& 'C:\Program Files\nodejs\npm.cmd' run smoke -- --live` (or `CRM_MCP_SMOKE_LIVE=1`). It never prints the URL.

### 4.5 Network / VPN requirements

- No inbound ports, firewall holes, or public hostname are required; Codex talks to the child process over STDIO.
- Live mode requires outbound TLS 1.2+ from the connector machine to the approved Supabase PostgreSQL host/pooler on the port shown in the project connection settings (commonly `5432`). `verify-full` validates the hostname/certificate; ensure DNS/system clock/CA bundle are healthy or set `CRM_MCP_DB_SSL_CA_PATH`.
- If Medexone uses VPN/IP allowlists/network restrictions, connect the approved VPN and have the database owner allowlist the machine's egress IP.
- Fixture mode needs no network beyond `npm ci` dependency download.

### 4.6 Authentication method and required permissions

- **MCP/Codex side:** local STDIO child process launched by Codex/operator; local OS access controls are the authentication boundary. No OAuth or API key for STDIO.
- **Database side:** dedicated PostgreSQL role `medexone_crm_mcp_ro` only, with `SELECT` on the four `medexone_mcp` views (`customers`, `deals`, `mtn_services`, `change_events`) and no base-table/write/DDL privileges. Connector refuses startup for admin/`postgres`/`service_role` or wrong role names. Database auth is password over TLS for that role.
- **Machine permissions:** ability to run Node, read the extracted package, read the ACL-restricted env file, and (for live) outbound network access. Ching does not need database owner/admin credentials.
- **Owner permissions (not Ching):** database owner applies `sql/001`/`002`, verifies `sql/003`, enables LOGIN/sets password, and grants network access as policy requires.

### 4.7 Startup / restart / stop steps

1. No long-running daemon is installed; Codex spawns/stops the STDIO server per MCP session/connection as needed.
2. After editing `config.toml`, the env file, connector code/dependencies, or rotating credentials: restart the Codex MCP session/app (or reload/restart MCP servers in the client); start a new Codex session if needed so the old child process cannot reuse old config/credential. Use `/mcp` in the TUI or `codex mcp list` to check.
3. Stop: end/restart the Codex session or remove/disable the server entry; if a process is orphaned, terminate only that Node process by its PID. Database connections end with the process.
4. Server startup failures emit secret-free JSON on stderr (`event: "startup_error"`, `code` such as `CONFIG_ERROR`) and exit 1; no CRM data is written to stderr.

### 4.8 Troubleshooting

| Symptom | Likely cause / action |
|---|---|
| `CONFIG_ERROR` on stderr, exit 1 | Missing/invalid `CRM_MCP_MODE`, `CRM_MCP_DATABASE_URL`, role mismatch (must be `medexone_crm_mcp_ro`), missing `CRM_MCP_ENV_FILE`, or bad TLS mode/CA path. Errors are secret-free; fix env file/path/ACL and restart. Never substitute admin/`service_role`. |
| `node` not found or version <20.12 | Install approved Node LTS >=20.12 on the target machine or use the correct absolute `node.exe` path in `config.toml`. Verify `node --version`. |
| `npm.ps1` execution-policy error | Call `npm.cmd` explicitly (as in examples) or use an approved policy setting. |
| `Cannot find module '@modelcontextprotocol/server'` | Run `npm ci` in the extracted `mcp-connector` folder; ensure `node_modules` exists and `package-lock.json` is intact. |
| Server starts but Codex shows no tools | Check `[mcp_servers.medexone_crm_readonly]` table/name, TOML quoting, absolute path to `src\index.js`, `cwd`, and restart session. Run `codex mcp list` / `codex mcp --help`; check stderr JSON. |
| `AUTH_FAILED` / `PERMISSION_DENIED` | Expired/revoked/wrong credential, login not enabled, role defaults/grants missing, wrong project/host, or TLS/CA issue. Owner verifies role and `003`; rotate credential via approved channel, update env file, restart. Do not retry with admin credentials. |
| `SCHEMA_MISSING` | `sql/001`/`002` not applied to the target project or wrong database. Owner applies and verifies `003`. |
| `SOURCE_UNAVAILABLE` / `SOURCE_TIMEOUT` / `SOURCE_RATE_LIMITED` | Network/VPN/IP allowlist, paused/unreachable Supabase project, wrong port, slow query or concurrency bound hit. Check VPN/allowlist/host/port and health; retry with backoff. Connector retries transient errors at most once and returns structured errors, never partial data. |
| `NOT_FOUND` / empty results | Confirm ID/format and approved entity scope (`Medexone`); other-entity rows are intentionally invisible. Use list tools to obtain stable IDs. |
| Tool returns nulls / `no_mapping_source` warnings | Expected source limitations: no Xero mapping, structured monetary amounts/currency/tax basis, deal stage history, contract versions/amendments, implementation go-live/acceptance, or authenticated source URLs in CRM. Do not invent or auto-confirm by name. |
| Smoke fails in fixture mode | Run from extracted `mcp-connector` folder, confirm Node >=20.12, `npm ci` completed, and all zip files present; check output `error` field (secret-free). |

## 5. Secure credential configuration (no credentials in this package)

1. Do **not** put real credentials in the zip, `config.toml`, repository `.env`, chat, handover docs or shell history. The zip contains only `.env.example` placeholders.
2. Owner creates/enables the dedicated read-only role password interactively in the approved database admin surface after `sql/003` passes, and transfers the read-only connection URL via an approved secret channel to Ching/operator.
3. Ching/operator stores it only in an ACL-restricted env file outside the extracted repo (e.g., `C:\Users\<operator>\.medexone\crm-mcp.env`) or injects it via an approved local secret store as a process environment variable (process env takes precedence over file).
4. Restrict file ACLs (for example using `icacls` to remove inheritance and grant only the operator/SYSTEM/Administrators as policy allows). Never save secrets in Codex `config.toml`; only the path to the env file via `CRM_MCP_ENV_FILE` or `env` in `config.toml`.
5. **Rotation/revocation:** owner changes password in admin console (`ALTER ROLE ... PASSWORD` via approved secret tool) or immediately revokes with `ALTER ROLE medexone_crm_mcp_ro NOLOGIN;` and terminates its sessions; update/remove local env file, restart Codex MCP session, verify health, and confirm old credential fails. Full removal uses owner-approved `sql/999_rollback.sql`. See `SECURITY.md`/`DEPLOYMENT.md`.

## 6. Deployment state, approvals, rollback and limitations

- **Deployment state:** local-only pilot, **not deployed**. No production Supabase changes, no Vercel deployment, no public endpoint, no OAuth. `DEPLOYMENT.md` describes proposed owner-run database setup only.
- **Owner approvals pending:** DDL approval for `sql/001`/`002` on the Medexone Supabase project; running `sql/003`; enabling LOGIN/setting/rotating password; approved secret channel; approved machine location/ACL/VPN/egress rules; live verification window; any future hosted MCP/OAuth or mapping store; any rollback.
- **Rollback/revocation:** immediate revocation as in §5; full rollback with owner approval via `sql/999_rollback.sql` drops only `medexone_mcp` views/schema and `medexone_crm_mcp_ro`, never `public` CRM tables. Verify schema/role removed afterwards.
- **Test status:** 0 failed tests; 81/81 automated fixture/simulated tests pass + smoke exit 0. **Skipped/blocked live tests:** live postgres startup/health/metadata, live five-record cross-check, live fixed-period reconciliation, live pagination/watermark, live credential expiry/revocation, live outage/timeout/rate-limit drills, live DB privilege/write-denial verification (must be isolated, never live records). No deployment tests exist because nothing is deployed.
- **Data/history/mapping limitations:** CRM source has no Xero mapping table/field (`xero_contact_id=null`, `xero_mapping_status="no_mapping_source"`; worksheet all `unmatched`; never auto-confirm by name or write guessed mappings); no structured monetary amounts/currency/tax basis (nulls + warnings; CRM values are not posted revenue; totals by currency/tax basis are not computable); no deal stage history; no contract versions/amendments; no implementation go-live/acceptance fields; `crm_list_changes` is audit metadata only (no old/new values, staff usernames, or complete history; deletion record IDs may be null); no authenticated per-record source URLs; each list page is a fresh snapshot with keyset cursor, so in-place updates/deletes between pages need watermark catch-up and have documented limitations.

## 7. Known gaps / checklist for Ching and owner

- [ ] Owner/DBA approval and execution of `sql/001` and `sql/002`; `sql/003` every row `PASS`.
- [ ] Owner enables `LOGIN` and sets password for `medexone_crm_mcp_ro`; secret transferred only by approved secure channel.
- [ ] Ching extracts zip, runs `npm ci`, `npm test`, `npm run smoke` in fixture mode.
- [ ] Ching configures local STDIO server in Codex (paths updated to extraction folder), restarts session, verifies 12 tools/metadata/health/pagination (`CODEX_CONNECTION.md`).
- [ ] Live read-only verification by owner-approved reviewer: five records, fixed-period counts, redacted evidence.
- [ ] Live credential revocation/rotation and fault drills in approved environment.
- [ ] Product decisions: authoritative Xero mapping source; structured currency/tax/monetary fields if required; deployment approval if ever hosted.
- [ ] Independent human check record (`TEAM_CHECK.md` equivalent) to be captured by the receiving/owner side if required; none was supplied with this package.

## 8. Message to Ching

Hi Ching — this handover contains the tested Medexone CRM read-only MCP connector (local STDIO, no hosted endpoint, no OAuth). It was built as package `medexone-crm-mcp-readonly` v1.0.0 with 12 read-only tools, SQL setup/verification/rollback scripts and full docs, delivered in `Medexone_CRM_Connector_Handover.zip` (extract `mcp-connector/` to a local folder on your machine and update the paths in `CODEX_CONNECTION.md`). AI-run local tests passed **81/81** and the MCP STDIO smoke passed; all tests were fixture/simulated only. No independent human review or `TEAM_CHECK.md` was supplied, so independent checks are not complete, and live-source checks remain pending/blocked. Nothing is deployed; the connector runs only locally and is **not** connected in your Codex chat. Codex connection and verification have not been performed by this team and belong to you; the docs give the exact startup command, config, troubleshooting and verification checklist. Unresolved actions before live use: owner/DBA applies `sql/001`/`002`, passes `sql/003`, enables LOGIN and supplies the read-only credential via an approved secure channel; then perform live read-only validation. CRM has no Xero mapping source and no structured currency/tax/monetary fields, so those remain visibly missing/null and must never be guessed or auto-confirmed by name. Do not include Hazleen or team members in Codex setup. — QoderWork handover, 2026-12-22
