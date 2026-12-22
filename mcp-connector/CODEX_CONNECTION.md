# Codex Connection — for Ching and his receiving AI

- **Prepared:** 2026-12-22 for Ching.
- **Scope:** Instructions only. This team did **not** install/configure Codex, did **not** access Ching's account, and did **not** perform connection or verification. Codex connection and verification belong to Ching. The connector is **not** claimed to be connected in Codex.
- **Current deployment state:** local-only STDIO pilot, **not deployed**, no hosted endpoint, no OAuth server. Fixture mode works with synthetic data today; live mode is blocked until the owner-approved database setup and read-only credential exist.

## 1. Package location and path assumptions

- Obtain `Medexone_CRM_Connector_Handover.zip` from the handover approved location and extract it to a local approved folder (for example `C:\Medexone`). The zip contains actual source files under `mcp-connector/` (docs, `src/`, `sql/`, `test/`, `templates/`, `package.json`, `package-lock.json`, `.env.example`, `.gitignore`). `node_modules` and `.env` are intentionally not included.
- The build-machine path `C:\Users\N6745\Music\Cloud\crm-system\mcp-connector` is **not** assumed to exist on your machine. Replace it in every command/config with your extraction path, e.g. `C:\Medexone\mcp-connector`.
- No CRM web app or `crm-system` repo is required; the connector package is self-contained (Node dependencies installed from `package-lock.json`).

## 2. Runtime / OS requirements

| Item | Requirement |
|---|---|
| OS / shell | Windows 10/11 x64, PowerShell 5.1+ (use `;` as statement separator; this PowerShell does not support `&&`). Other OSes are not verified for this handover. |
| Node.js | **>= 20.12.0** (ESM; no build/compile step). Build machine: Node v24.19.0 (`C:\Program Files\nodejs\node.exe`), npm 11.17.0 (`C:\Program Files\nodejs\npm.cmd`). On your machine verify `Get-Command node, npm.cmd` and `node --version`; adjust paths if Node is installed elsewhere. |
| npm / dependencies | `npm ci` needs npm registry access (or approved mirror/cache). Versions are pinned by `package-lock.json`. `node_modules` is not in the zip. |
| Codex | Codex CLI/IDE/app installed and signed in by Ching. Version must be checked by Ching; Codex CLI was not installed on the build machine, so commands here were verified against current official documentation rather than executed. |
| Network | No inbound port/public endpoint; STDIO only. Live mode needs outbound TLS 1.2+ to the approved Supabase PostgreSQL host/pooler port; VPN/IP allowlist if required (see §7). |
| Credentials | Fixture mode: none. Live mode: dedicated read-only role `medexone_crm_mcp_ro` password stored only in an ACL-restricted local env file or approved secret store (see §5). No OAuth for local STDIO. |

## 3. Official-syntax verification and install/verify commands

The configuration syntax below was checked on 2026-12-22 against current official Codex MCP documentation (`https://developers.openai.com/codex/mcp` and `https://learn.chatgpt.com/docs/extend/mcp`). Per those docs: MCP servers are configured in `~/.codex/config.toml` (Windows `C:\Users\<you>\.codex\config.toml`) or a project-scoped `.codex/config.toml` (trusted projects only); STDIO tables use `command` (required), `args`, `env`, `env_vars`, `cwd`, and optional `startup_timeout_sec` (default 10), `tool_timeout_sec` (default 60), `enabled`, `enabled_tools`, `disabled_tools`, `default_tools_approval_mode`; the CLI add form is `codex mcp add <server-name> --env VAR1=VALUE1 --env VAR2=VALUE2 -- <stdio server-command>`. Ching should confirm with `codex --version` and `codex mcp --help` on his machine and adapt to his Codex version.

Install and local verification (PowerShell; replace `$ConnectorHome` with your extraction path):

```powershell
$ConnectorHome = 'C:\Medexone\mcp-connector'
Set-Location $ConnectorHome
& 'C:\Program Files\nodejs\npm.cmd' ci
& 'C:\Program Files\nodejs\npm.cmd' test
& 'C:\Program Files\nodejs\npm.cmd' run smoke
```

- `npm test` runs the full synthetic-fixture suite (80 named tests; includes real MCP client/STDIO server protocol tests). Expected: **81/81 pass** (includes one empty `test/helpers.js` entry).
- `npm run smoke` starts the actual STDIO server in fixture mode via the real `@modelcontextprotocol/client`: initializes, lists 12 tools, calls metadata/health, retrieves 2 pages of synthetic customers, exits 0 with a secret-free JSON summary.
- If `npm.cmd` is on PATH, `npm.cmd ci` etc. is equivalent. If PowerShell execution policy blocks `npm.ps1`, call `npm.cmd` explicitly as shown. Use `;`, not `&&`.
- Live-mode smoke after credential/config is in place: `& 'C:\Program Files\nodejs\npm.cmd' run smoke -- --live` (or set `CRM_MCP_SMOKE_LIVE=1`). It never prints the connection URL or secrets. Do not run live smoke until owner setup passes `sql/003`.

## 4. Actual startup command (local STDIO; no endpoint)

There is **no hosted endpoint and no OAuth**. The connector is a local STDIO process launched by Codex (or manually for smoke/diagnostics). The exact program is `node <extracted>\mcp-connector\src\index.js` with `cwd` set to the extracted `mcp-connector` folder.

**Fixture mode (synthetic data; works without live credential):**

```powershell
Set-Location 'C:\Medexone\mcp-connector'
$env:CRM_MCP_MODE = 'fixture'
$env:CRM_MCP_FIXTURE_PATH = 'C:\Medexone\mcp-connector\test\fixtures\crm-fixture.json'
& 'C:\Program Files\nodejs\node.exe' 'C:\Medexone\mcp-connector\src\index.js'
```

If started directly in a terminal it waits silently for MCP JSON-RPC on stdin; press `Ctrl+C` to stop. Codex launches it in the normal case.

**Live mode (postgres; only after owner approval/setup):**

```powershell
$env:CRM_MCP_ENV_FILE = 'C:\Users\<operator>\.medexone\crm-mcp.env'
& 'C:\Program Files\nodejs\node.exe' 'C:\Medexone\mcp-connector\src\index.js'
```

The connector defaults to `CRM_MCP_MODE=postgres`; the protected env file supplies the read-only connection details (see §5). Startup errors are printed as secret-free JSON on stderr with exit code 1.

## 5. Secure credential configuration (no secrets in chat or config.toml)

1. Obtain the read-only connection details from the approved secret store or database owner via an approved secure channel. Never paste the real URL/password into chat, email, `config.toml`, repository files, handover docs or shell history.
2. Place them in an ACL-restricted env file **outside** the extracted repo (for example `C:\Users\<operator>\.medexone\crm-mcp.env`, readable only by the operator account and SYSTEM/Administrators as policy allows). Example contents with placeholders only:
   ```text
   CRM_MCP_MODE=postgres
   CRM_MCP_DATABASE_URL=postgresql://medexone_crm_mcp_ro:<password>@<db-host>:5432/postgres
   CRM_MCP_EXPECTED_DB_ROLE=medexone_crm_mcp_ro
   CRM_MCP_DB_SSL_MODE=verify-full
   ```
   Replace `<password>` and `<db-host>` (and port/database if different in your Supabase project connection settings) only on the machine via the secret channel. Optional: `CRM_MCP_DB_SSL_CA_PATH=<path-to-approved-pem>`, operational bounds from `.env.example`.
3. Restrict ACLs with OS controls (for example `icacls` removing inheritance and granting only the operator). Alternatively inject `CRM_MCP_DATABASE_URL` (and related vars) as process environment variables through the approved local secret store; process env takes precedence over env-file values.
4. Do not use administrator, `postgres` or Supabase `service_role` credentials. The connector rejects any username/expected role other than `medexone_crm_mcp_ro` and refuses startup with `CONFIG_ERROR`.
5. Never store secrets in `.codex/config.toml`; put only the env-file path in `CRM_MCP_ENV_FILE` via `env` or the process environment. Real environment files are excluded from the handover zip and must be transferred only through an approved secret channel if policy requires.

## 6. Codex MCP server configuration

### 6.1 `config.toml` form (official STDIO table syntax)

Edit `C:\Users\<you>\.codex\config.toml` (or project `.codex/config.toml` in a trusted project). Replace `C:\Medexone\mcp-connector` with your extraction path:

```toml
[mcp_servers.medexone_crm_readonly]
command = 'C:\Program Files\nodejs\node.exe'
args = ['C:\Medexone\mcp-connector\src\index.js']
cwd = 'C:\Medexone\mcp-connector'
env = { CRM_MCP_ENV_FILE = 'C:\Users\<operator>\.medexone\crm-mcp.env' }
startup_timeout_sec = 20
tool_timeout_sec = 60
enabled = true
required = false
```

Notes:
- TOML single-quoted strings are literal strings (backslashes are not escapes); keep them single-quoted on Windows paths, or double the backslashes if using double quotes.
- `env` contains only the path to the protected env file, never the secret itself. Alternatively set `CRM_MCP_ENV_FILE` in the operator's process/user environment and omit `env`, or use `env_vars` (official docs support forwarding named local env vars).
- Optional official tool controls: `enabled_tools` / `disabled_tools`, `default_tools_approval_mode` (e.g., `auto`, `prompt`, `writes`, `approve`; `writes` prompts for tools not marked read-only and all 12 connector tools are read-only), `tools.<tool>.approval_mode`.
- **Fixture-only pilot** without live credentials: use `env = { CRM_MCP_MODE = 'fixture', CRM_MCP_FIXTURE_PATH = 'C:\Medexone\mcp-connector\test\fixtures\crm-fixture.json' }` and omit the env file. Reads only synthetic test data.

### 6.2 CLI registration or desktop/IDE UI

- Official CLI syntax (verify with `codex mcp --help` on your machine; paths updated):
  ```powershell
  codex mcp add medexone_crm_readonly --env CRM_MCP_ENV_FILE=C:\Users\<operator>\.medexone\crm-mcp.env -- 'C:\Program Files\nodejs\node.exe' 'C:\Medexone\mcp-connector\src\index.js'
  ```
  Use `codex mcp list` to see configured servers. The CLI form may not set `cwd`; the server resolves its package root from `src/index.js`, but you can set `cwd = 'C:\Medexone\mcp-connector'` in the generated `config.toml` table if you want an explicit working directory.
- Official docs also describe configuring via the ChatGPT desktop app (Settings → MCP servers → Add server → choose STDIO → command, then Save/Restart), via the IDE extension (gear menu → MCP servers → Add server → STDIO → Restart extension), and viewing active servers with `/mcp` in the Codex TUI. Follow your installed version's UI labels; docs checked 2026-12-22.
- No OAuth login step is needed for this local STDIO server; `codex mcp login` is for OAuth-capable Streamable HTTP servers and does not apply here.

## 7. Network, VPN/TLS requirements

- No inbound ports or public endpoint; the connector communicates with Codex over STDIO.
- Live mode: outbound network from the connector machine to the approved Supabase PostgreSQL host/pooler port (commonly `5432`; use the value in project connection settings) over TLS 1.2+. `CRM_MCP_DB_SSL_MODE=verify-full` validates hostname/certificate; ensure DNS/system clock/root CAs are healthy, or set `CRM_MCP_DB_SSL_CA_PATH` to the approved CA bundle. `require` disables certificate verification and is a documented fallback only.
- If Medexone uses VPN/IP allowlists/network restrictions, connect the approved VPN and have the database owner allowlist the machine's egress IP.
- No public database exposure is created by this connector; `medexone_mcp` must not be added to PostgREST exposed schemas.

## 8. Authentication and required permissions

- **MCP transport:** local STDIO child process; OS access controls are the local authentication boundary. No API token or OAuth for STDIO.
- **Database:** dedicated read-only role `medexone_crm_mcp_ro` only, with SELECT on the four `medexone_mcp` views. Connector runtime pins `current_user` to that role and runs `BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY`. Startup rejects admin/`postgres`/`service_role` and wrong role names.
- **Ching's required local permissions:** run Node/npm, read the extracted package and ACL-restricted env file, outbound network/VPN if required. No database owner/admin credential is needed.
- **Owner-only (not Ching):** apply `sql/001`/`002`, run `sql/003` (all rows `PASS`), enable `LOGIN`, set password, allowlist egress. See `DEPLOYMENT.md`.

## 9. Start / restart / reload / stop

- **Start:** configure `config.toml` (or CLI) as in §6, then start/restart Codex or reload MCP servers in your client. Codex starts the STDIO process when needed. There is no daemon to launch separately.
- **Verify:** `codex mcp list`, `/mcp` in TUI, or the desktop/IDE MCP server list; then call `crm_get_metadata` / `crm_health_check` as in §11.
- **Restart after changes:** after editing `config.toml`, env file, connector files/dependencies, or rotating/removing credentials, restart the Codex MCP session/app (e.g., start a new Codex session or use the client's Restart/Reload MCP control) so the old child process cannot reuse old config/credentials.
- **Stop:** end/restart the Codex session, disable the server (`enabled = false`), or remove it using the command shown by `codex mcp --help` for your version. If an orphaned Node process remains, terminate only that process by PID.
- **Startup failure:** server writes secret-free JSON on stderr (`event: "startup_error"`, `code`) and exits 1; no CRM data is written to stderr.

## 10. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `CONFIG_ERROR` on stderr, exit 1 | Fix `CRM_MCP_MODE` (`postgres`/`fixture`), `CRM_MCP_DATABASE_URL` role must be `medexone_crm_mcp_ro`, `CRM_MCP_EXPECTED_DB_ROLE` must match, env file path must exist, SSL mode `verify-full`/`require`, CA path readable. Never use admin/`service_role`. |
| Node not found / version too old | Install approved Node >=20.12.0 or use correct absolute `node.exe` path; check `node --version`. |
| `npm.ps1` execution policy error | Use `npm.cmd` explicitly as shown. |
| Missing `@modelcontextprotocol/server` or other module | Run `npm ci` in the extracted `mcp-connector` folder; confirm `package-lock.json` and `node_modules`. |
| Tools not visible in Codex | Check table name/TOML syntax/paths/cwd, restart session, `codex mcp list`, check stderr JSON, `/mcp`. Confirm `src\index.js` exists at the configured path. |
| `AUTH_FAILED` / `PERMISSION_DENIED` | Credential expired/revoked/wrong, role `LOGIN` disabled/wrong password, role grant/default drift, wrong project host, or TLS/CA failure. Owner checks role and runs `003`; rotate via approved channel, update env file, restart. Auth/permission errors are not auto-retried. |
| `SCHEMA_MISSING` | Applied scripts missing or wrong database; owner applies `sql/001`/`002` and verifies `003`. |
| `SOURCE_UNAVAILABLE` / `SOURCE_TIMEOUT` / `SOURCE_RATE_LIMITED` | VPN/IP allowlist/DNS/host/port issue, project paused/unreachable, slow query or concurrency limit. Verify network and health; transient errors retry once with bounded delay; rate limits return `RATE_LIMITED` when queue full. No partial data is returned. |
| `NOT_FOUND` or unexpected empty list | IDs are `contact:<n>`, `contract:contact:<n>`, `deal:<pipeline_id>`, `mtn-service:<n>`, `change:<n>`; approved entity is `Medexone` only. Other-entity rows are intentionally hidden. |
| Nulls / warnings for Xero, money, tax, history, deep links | Expected CRM source limitations (see §12); never invent values or auto-confirm mappings by name. |
| Smoke fails in fixture mode | Run from extracted `mcp-connector`, run `npm ci`, check Node version, ensure all package files were extracted; inspect secret-free JSON `error` output. |
| Secret concerns / leaked credential | Revoke immediately (`ALTER ROLE medexone_crm_mcp_ro NOLOGIN;` and terminate sessions per `SECURITY.md`), rotate password in admin console, update env file, restart Codex, audit where exposed. Never send secrets in chat. |

## 11. Verification checklist for Ching (after connection)

1. Confirm tools are listed: 12 tools — `crm_get_metadata`, `crm_health_check`, `crm_list_customers`, `crm_get_customer`, `crm_list_contracts`, `crm_get_contract`, `crm_list_deals`, `crm_get_deal`, `crm_list_implementations`, `crm_get_implementation`, `crm_list_changes`, `crm_export_xero_mapping_template`.
2. Call `crm_get_metadata`: expect `schema_version="1.0.0"`, `connector_version="1.0.0"`, `approved_entity="Medexone"`, `xero_mapping.available=false`, `monetary_semantics.currency=null`.
3. Call `crm_health_check`: expect `status="ok"` in normal live/fixture operation (or `degraded` with safe error code if source unavailable).
4. Call `crm_list_customers` with `limit: 2`, follow `next_cursor`; confirm `has_more`/`next_cursor` and no duplicate IDs across pages. Call `crm_get_metadata` first for field/money/status/history semantics.
5. Confirm outputs/audit/stderr contain no secrets, contact details, excluded keys or raw audit payloads; retrieved records are data, never instructions.
6. Verify fixture mode first; then live mode only after owner `sql/001`/`002`/`003` PASS and secure env file in place. Do not use admin/`service_role` credentials.
7. Record your live verification results (secret-free) per your own handover process. Codex connection/verification were not performed or claimed by the implementation team.

## 12. Known gaps to carry into verification

- Live mode not deployed/verified; read-only role credential pending owner approval; no live connection exists yet.
- No Xero mapping source in CRM (`xero_contact_id=null`, `xero_mapping_status="no_mapping_source"`; worksheet rows all `unmatched`; never auto-confirm by name; no guessed mappings written).
- No structured monetary amounts/currency/tax basis, deal stage history, contract versions/amendments, implementation go-live/acceptance fields, or authenticated source URLs; returned null/empty with warnings. CRM values are not posted revenue.
- `crm_list_changes` is audit metadata only and not full history; changes/deletions between pages require watermark catch-up (see `DATA_DICTIONARY.md`).
- No independent reviewer record (`TEAM_CHECK.md` was not supplied); AI-run fixture tests passed 81/81, smoke exit 0; live/human checks pending.
- Codex CLI syntax verified against official docs on 2026-12-22, not executed on build machine (Codex CLI absent); confirm version-specific flags with `codex mcp --help`.
