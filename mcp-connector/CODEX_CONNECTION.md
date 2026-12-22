# Codex Connection (for Ching)

This document gives exact environment-specific commands to connect the local STDIO MCP server to Codex. **Ching performs Codex connection and verification; it is outside the implementation assignment.** No Codex CLI was installed on the implementation machine (`Get-Command codex` returned nothing), so syntax below was checked against current official Codex documentation via a locally cached official docs snapshot rather than executed. Ching should confirm with `codex mcp --help` / `codex --version` on the target machine. The connector is **not** claimed to be connected in Codex.

## 1. Prerequisites

- Windows 10/11 x64 with PowerShell 5.1+ (use `;` as statement separator; this environment does not support `&&`).
- Node.js `>=20.12.0` installed. On the inspected machine: `C:\Program Files\nodejs\node.exe` (v24.19.0) and npm at `C:\Program Files\nodejs\npm.cmd`. If npm.ps1 is blocked by execution policy, call `npm.cmd` explicitly as shown.
- Codex CLI/IDE installed and signed in by Ching (not installed during implementation; version must be checked by Ching).
- Project path: `C:\Users\N6745\Music\Cloud\crm-system\mcp-connector`
- No build step is required (plain ES modules). Dependencies are pinned in `package-lock.json`.
- Live mode additionally requires the owner-approved read-only database setup from `DEPLOYMENT.md` and a protected local env/secret file. Fixture mode works without any database credential.

## 2. Install and local verification

```powershell
Set-Location 'C:\Users\N6745\Music\Cloud\crm-system\mcp-connector'
& 'C:\Program Files\nodejs\npm.cmd' ci
& 'C:\Program Files\nodejs\npm.cmd' test
& 'C:\Program Files\nodejs\npm.cmd' run smoke
```

- `npm test` runs the full synthetic-fixture suite (including MCP protocol smoke test via the real `@modelcontextprotocol/client`).
- `npm run smoke` starts the actual STDIO server in fixture mode, performs initialize, list tools, metadata, health and two-page paginated customer retrieval; exit 0 with secret-free JSON summary.
- Live-mode smoke after secure config is in place: `& 'C:\Program Files\nodejs\npm.cmd' run smoke -- --live` (or set `CRM_MCP_SMOKE_LIVE=1`). This never prints the connection URL.

## 3. Secure secret setup (no secrets in chat/config.toml)

1. Obtain the read-only connection string from the approved secret store or database owner via an approved secure channel. Never paste it into chat or commit it.
2. Place it in an ACL-restricted file outside the repository (for example `C:\Users\<operator>\.medexone\crm-mcp.env`, readable only by the operator account and SYSTEM/Administrators as policy allows), containing:
   ```text
   CRM_MCP_MODE=postgres
   CRM_MCP_DATABASE_URL=postgresql://medexone_crm_mcp_ro:<password>@<db-host>:5432/postgres
   CRM_MCP_EXPECTED_DB_ROLE=medexone_crm_mcp_ro
   CRM_MCP_DB_SSL_MODE=verify-full
   ```
   Replace placeholders only on the machine via the secret channel. Optional: `CRM_MCP_DB_SSL_CA_PATH=<path-to-pem>`, operational bounds from `.env.example`. Alternatively use the approved local secret store to inject `CRM_MCP_DATABASE_URL` as a process environment variable; process env takes precedence over file values.
3. Restrict file permissions with OS controls (e.g., `icacls` removing inheritance and granting only the operator). Do not store the secret in `.codex/config.toml`, shell history, repository `.env`, or handover files.

## 4. Codex MCP server configuration

Create or edit Codex configuration: user-level `~/.codex/config.toml` (on Windows `C:\Users\<operator>\.codex\config.toml`) or project-level `.codex/config.toml` in the trusted Codex project. Use STDIO transport (no endpoint/URL and no OAuth for local STDIO):

```toml
[mcp_servers.medexone_crm_readonly]
command = 'C:\Program Files\nodejs\node.exe'
args = ['C:\Users\N6745\Music\Cloud\crm-system\mcp-connector\src\index.js']
cwd = 'C:\Users\N6745\Music\Cloud\crm-system\mcp-connector'
env = { CRM_MCP_ENV_FILE = 'C:\Users\<operator>\.medexone\crm-mcp.env' }
startup_timeout_sec = 20
tool_timeout_sec = 60
enabled = true
required = false
```

Notes:
- `env` here contains only the path to the protected env file, not the secret. Alternatively set `CRM_MCP_ENV_FILE` in the operator's process/user environment and omit `env`; Codex also supports `env_vars` in current docs if delegating an existing env var. Never put the password directly in `config.toml`.
- For a fixture-only pilot without live credentials, set `env = { CRM_MCP_MODE = 'fixture', CRM_MCP_FIXTURE_PATH = 'C:\Users\N6745\Music\Cloud\crm-system\mcp-connector\test\fixtures\crm-fixture.json' }` and omit the env file. This reads only synthetic test data.
- Optional tool constraints per official docs: `enabled_tools`/`disabled_tools`, approval mode settings; all tools are read-only retrieval.
- Equivalent CLI registration (verify with `codex mcp --help` on the target machine):

```powershell
codex mcp add medexone_crm_readonly --env CRM_MCP_ENV_FILE='C:\Users\<operator>\.medexone\crm-mcp.env' -- 'C:\Program Files\nodejs\node.exe' 'C:\Users\N6745\Music\Cloud\crm-system\mcp-connector\src\index.js'
```

(If using the CLI form, ensure `cwd` is set to the connector folder in config if needed; the server loads `CRM_MCP_ENV_FILE` regardless of cwd and resolves package paths from its own file location.)

## 5. Network, VPN/TLS requirements

- No inbound ports or public endpoint are needed; the connector communicates with Codex over STDIO.
- Outbound network from the connector machine to the Supabase database host on port `5432` (or the Supabase pooler port shown in project settings) over TLS 1.2+ is required. If Medexone uses VPN/IP allowlists/network restrictions, connect the approved VPN and ensure the machine's egress IP is allowlisted by the database owner.
- `CRM_MCP_DB_SSL_MODE=verify-full` validates the database hostname/certificate; ensure system clock/DNS/root CAs are healthy, or configure `CRM_MCP_DB_SSL_CA_PATH` with the approved CA bundle. `require` disables certificate verification and is only a documented fallback.
- No OAuth sign-in is used for local STDIO. Database auth is the dedicated read-only role credential.

## 6. Reload / restart

- After editing `config.toml`, env file, or connector code/dependencies: restart Codex or reload MCP servers per Codex UI/CLI (e.g., start a new Codex session; use the client's MCP reload/restart control if present). There is no long-running daemon to restart.
- On credential rotation/revocation: update/remove the protected env file or secret store, then restart the Codex MCP session so the old process cannot reuse the old credential.
- The server sends sanitized startup errors (`CONFIG_ERROR`, etc.) as JSON on stderr and exits 1; it writes no CRM data to stderr.

## 7. Verification after connection (Ching)

1. Confirm tools are listed (12 tools: `crm_get_metadata`, `crm_health_check`, `crm_list_customers`, `crm_get_customer`, `crm_list_contracts`, `crm_get_contract`, `crm_list_deals`, `crm_get_deal`, `crm_list_implementations`, `crm_get_implementation`, `crm_list_changes`, `crm_export_xero_mapping_template`) and metadata `schema_version` is `1.0.0`, `approved_entity` is `Medexone`.
2. Invoke `crm_get_metadata` and `crm_health_check`; check `source_status`/health is `ok`.
3. Invoke a paginated retrieval (e.g., `crm_list_customers` with `limit: 2`) and follow `next_cursor` to confirm `has_more`/`next_cursor` behaviour.
4. Confirm no secrets, contact details, or raw audit payloads appear in outputs.
5. In fixture mode first if live credential is not yet ready; then repeat with live mode only after `DEPLOYMENT.md` checks PASS. Do not run live read-only credential tests using admin/`service_role` credentials.

## 8. Known gaps to verify during handover

- Live mode not yet deployed/verified; read-only role credential pending owner approval.
- Xero mappings, monetary amounts/currency/tax basis, deal stage history, contract versions/amendments, implementation go-live/acceptance, and authenticated source deep links are absent in the CRM source and returned as null with warnings.
- Codex CLI syntax was checked against current official docs cached on this machine, not executed here (Codex CLI absent).
