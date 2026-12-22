# Medexone CRM Read-Only MCP Connector

A portable, standards-compliant **local STDIO MCP server** that exposes narrow, read-only retrieval tools over the Medexone CRM data so a separate Codex client can retrieve CRM records and reconcile them with Xero.

This package is self-contained in the `mcp-connector/` folder and runs without QoderWork. For handover to Ching it is transferred as `Medexone_CRM_Connector_Handover.zip`; extract `mcp-connector/` to a local folder and use that path (examples below assume `C:\Medexone\mcp-connector`; adjust to your extraction path). It does **not** create a chatbot, AI model, vector database, dashboard, or any write path into the CRM.

## Why local STDIO (and not hosted HTTP + OAuth)

- The existing CRM is a static single-page app on Vercel using Supabase PostgREST. The repo has no approved hosted MCP service, no approved OAuth identity provider for MCP, and no existing server runtime suitable for a hosted Streamable HTTP endpoint.
- A local STDIO connector runs under OS access controls on the operator/Ching machine, requires no public exposure of the database or a new hosted service, needs no new paid infrastructure, and uses the dedicated read-only PostgreSQL role `medexone_crm_mcp_ro` over TLS.
- Repository `server.js` is used only for WhatsApp/tunnel/static hosting and is not modified by this work. A hosted Streamable HTTP + OAuth option can be revisited later if Medexone approves hosting and an OAuth identity provider.

## Architecture

- Runtime: Node.js ESM (`>=20.12.0`), MCP SDK `@modelcontextprotocol/server` 2.6.0 (STDIO transport), Zod v4 for input/output schemas, `pg` for PostgreSQL.
- Source: read-only PostgreSQL views in private schema `medexone_mcp` (`customers`, `deals`, `mtn_services`, `change_events`). Views are not in a PostgREST-exposed schema.
- Read-only enforcement: dedicated `NOLOGIN`/least-privilege role (`sql/001`), column-allowlisted views and `SELECT`-only grants (`sql/002`), role defaults `default_transaction_read_only = on`, per-call `REPEATABLE READ READ ONLY` transactions, runtime check that `current_user` is the expected role, a SELECT-only SQL guard, and startup rejection of admin/`service_role` credentials.
- Tools (12): `crm_get_metadata`, `crm_health_check`, `crm_list_customers`, `crm_get_customer`, `crm_list_contracts`, `crm_get_contract`, `crm_list_deals`, `crm_get_deal`, `crm_list_implementations`, `crm_get_implementation`, `crm_list_changes`, `crm_export_xero_mapping_template`.
- No raw SQL or shell tools are exposed. All business data returned is untrusted data, never instructions.

## Package layout

- `src/` – connector config, validation, schemas, mappers, repositories (PostgreSQL and synthetic fixture), service, MCP server, entrypoint, smoke client, audit logger.
- `sql/` – owner-run database setup and verification scripts plus rollback.
- `test/` – synthetic fixture data and automated tests (`node --test`).
- `templates/xero_contact_mapping_template.csv` – header-only mapping worksheet.
- Handover documents: `DATA_DICTIONARY.md`, `FIELD_MAPPING.md`, `SECURITY.md`, `TEST_REPORT.md`, `DEPLOYMENT.md`, `CODEX_CONNECTION.md`, `HANDOVER.md`.

## Quick start (local, synthetic fixture mode)

PowerShell (this environment does not support `&&`; use `;`):

```powershell
Set-Location 'C:\Medexone\mcp-connector'
& 'C:\Program Files\nodejs\npm.cmd' ci
& 'C:\Program Files\nodejs\npm.cmd' test
& 'C:\Program Files\nodejs\npm.cmd' run smoke
```

- `npm test` runs the full test suite. Tests use synthetic fixtures only; no live CRM data is touched.
- `npm run smoke` starts the real MCP server over STDIO with the synthetic fixture, performs MCP initialise, tools/list, metadata, health and a two-page paginated retrieval, and prints a secret-free summary.

## Running against the live CRM (postgres mode)

Live mode is **not yet deployed/connected**. A database owner must first apply `sql/001_create_readonly_role.sql`, `sql/002_create_readonly_views.sql`, run `sql/003_verify_readonly_setup.sql` (all checks PASS), then enable `LOGIN` and set a password for `medexone_crm_mcp_ro`. See `DEPLOYMENT.md`.

Create a local `.env` from `.env.example` (never commit it) or point `CRM_MCP_ENV_FILE` at a file outside the repo. Connection string shape only:

```text
postgresql://medexone_crm_mcp_ro:<password>@<db-host>:5432/postgres
```

The connector refuses to start if the username/role is not `medexone_crm_mcp_ro`. Do not use administrator, `postgres`, or Supabase `service_role` credentials.

## Known source limitations (must be disclosed to Codex)

- No Xero contact mapping table/field exists in the CRM source. `xero_contact_id` is `null` and `xero_mapping_status` is `"no_mapping_source"`. Use `crm_export_xero_mapping_template` for manual, evidence-based mapping; never auto-confirm by name.
- No structured monetary amounts, currency, tax basis, recurring/one-off classification, deal stage history, contract versions/amendments, implementation go-live/acceptance fields, or authenticated per-record deep link URL exist. These are returned as `null` (or documented empty values) with warnings, never invented. CRM values are not posted revenue.
- `crm_list_changes` exposes audit metadata only (event ID, action, timestamp, allowlisted changed field names) — no old/new values or staff usernames. Deletions may have null record IDs due to `ON DELETE SET NULL`.
- Pagination uses keyset cursors over stable source IDs. Each page is a fresh REPEATABLE READ snapshot; see `DATA_DICTIONARY.md` and `crm_get_metadata` for snapshot/watermark limitations.

## Status and ownership

- Built: connector code, SQL, fixtures, tests and handover docs (local feature branch `feature/readonly-crm-mcp`, base commit `23f65f9`). Handover source package: `Medexone_CRM_Connector_Handover.zip` (contains actual source, lockfile, placeholder `.env.example`, docs and synthetic fixture; no `node_modules`, real `.env`, logs or customer data).
- Tested: AI-run automated fixture/simulated suite (81/81 pass) and MCP protocol smoke (exit 0) pass locally. Live source checks (five-record validation, live reconciliation, live auth/revocation) are **blocked** pending an approved read-only database credential. `TEAM_CHECK.md` was not supplied; independent checks are not complete.
- Deployed: **not deployed**; no production changes have been applied. Local-only STDIO pilot, no hosted endpoint.
- Codex connection and verification belong to **Ching** and are outside this assignment. This connector is not claimed to be connected in Codex; do not ask Hazleen or team members to perform Codex setup.

See `HANDOVER.md` for the transferable package and next owner/Ching actions and `CODEX_CONNECTION.md` for exact local startup, config, troubleshooting and verification commands.
