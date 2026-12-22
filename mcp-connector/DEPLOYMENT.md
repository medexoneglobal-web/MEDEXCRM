# Deployment

**Current deployment status: NOT DEPLOYED — local-only pilot.** No production database changes, Vercel deployments, hosted endpoint, OAuth service or CRM modifications have been made. This package exists as transferable local source in `Medexone_CRM_Connector_Handover.zip` (extract `mcp-connector/`) and on the build machine branch `feature/readonly-crm-mcp`. The steps below are the proposed production changes and require owner approval before execution. No hosted endpoint is proposed for this handover.

## 1. Proposed production changes (new objects only)

1. Create database role `medexone_crm_mcp_ro` (least privilege, `NOLOGIN` initially) and private schema `medexone_mcp` via `sql/001_create_readonly_role.sql`.
2. Create four allowlisted views and grant `SELECT` on those views only via `sql/002_create_readonly_views.sql`:
   - `medexone_mcp.customers`
   - `medexone_mcp.deals`
   - `medexone_mcp.mtn_services`
   - `medexone_mcp.change_events`
3. Run `sql/003_verify_readonly_setup.sql` and confirm every check returns `PASS`.
4. Enable login and set a password for `medexone_crm_mcp_ro` interactively in the owner console (never in a file or chat).
5. Extract `Medexone_CRM_Connector_Handover.zip` and install this connector locally on the approved machine (example: extract to `C:\Medexone` so the connector is at `C:\Medexone\mcp-connector`; do not assume the build-machine path exists on the target machine) and configure a protected local env/secret store with the read-only connection string. `node_modules` and real `.env` files are not in the zip; run `npm ci` using `package-lock.json`.
6. Ching configures the Codex client connection (see `CODEX_CONNECTION.md`) and verifies it. Codex connection/verification is outside this implementation assignment.

**No changes** to `public.contacts`, `public.pipeline_stages`, `public.mtn_service_tracking`, `public.audit_log`, existing RLS policies, frontend code, `server.js`, Vercel config/project, Supabase PostgREST exposed schemas, or WhatsApp/tunnel services. `medexone_mcp` must **not** be added to PostgREST exposed schemas. The database must **not** be exposed publicly by this work.

## 2. Owner approvals still needed

- Database owner approval to run DDL (`sql/001`, `sql/002`) on the live Medexone Supabase project and to run `sql/003`.
- Database owner approval to enable `LOGIN` and set/rotate the password for `medexone_crm_mcp_ro`, and to store/transfer it through an approved secret channel.
- Medexone owner approval for the local machine location, OS access restrictions, and network/VPN/egress conditions.
- Approval for any future hosted MCP/OAuth infrastructure or production Xero mapping store (not part of this deployment).
- Approval before running rollback `sql/999_rollback.sql` if ever required.

## 3. Owner procedure (approved database admin surface)

Perform as the Supabase project/database owner (do not use the CRM anon key or `service_role` key).

1. Open the approved SQL editor/owner `psql` session against the Medexone project database.
2. Review and run `sql/001_create_readonly_role.sql`.
3. Review and run `sql/002_create_readonly_views.sql`.
4. Run `sql/003_verify_readonly_setup.sql`. Expected: all rows `status = 'PASS'` (17 checks covering role flags, read-only defaults, schema/views, grants, write denial, no public base-table access, no `anon`/`authenticated` access, no sensitive columns, no password recorded).
5. Only after all PASS, enable login and set a strong password in the owner console/SQL editor without saving it into repository files, for example (run interactively and replace the password placeholder through an approved secure secret generator, never chat):
   `ALTER ROLE medexone_crm_mcp_ro LOGIN PASSWORD '<strong-password-from-approved-secret-tool>';`
6. Retrieve host/port/database details from the Supabase Dashboard connection settings for the Medexone project and create the connection URL shape `postgresql://medexone_crm_mcp_ro:<password>@<db-host>:5432/postgres` inside an approved secret store or protected local env file on the connector machine only.
7. If Supabase network restrictions are enabled, allow only the approved connector machine egress (VPN/office IP) as required by policy.

## 4. Connector machine procedure

On the machine that will run Codex/connector (this is also documented in `CODEX_CONNECTION.md`):

```powershell
$ConnectorHome = 'C:\Medexone\mcp-connector'
Set-Location $ConnectorHome
& 'C:\Program Files\nodejs\npm.cmd' ci
& 'C:\Program Files\nodejs\npm.cmd' test
& 'C:\Program Files\nodejs\npm.cmd' run smoke
```

Create protected local config from `.env.example` outside version control (or point `CRM_MCP_ENV_FILE` at an ACL-restricted file outside the repo). Required values: `CRM_MCP_MODE=postgres`, `CRM_MCP_DATABASE_URL=<read-only URL from secret store>`, `CRM_MCP_EXPECTED_DB_ROLE=medexone_crm_mcp_ro`, `CRM_MCP_DB_SSL_MODE=verify-full` (optional `CRM_MCP_DB_SSL_CA_PATH`). Verify `npm run smoke -- --live` (or `CRM_MCP_SMOKE_LIVE=1`) succeeds against live read-only data without printing secrets.

## 5. Service restart behaviour

- Connector: local STDIO process started per Codex session; config/env changes require restarting the Codex MCP connection/session (see `CODEX_CONNECTION.md`). No always-on service is installed by this package.
- Database: `CREATE OR REPLACE VIEW`/grants take effect for new queries immediately; no existing CRM application restart or Vercel redeploy is required. Existing CRM sessions are unaffected.
- Supabase/PostgREST: no restart required because `medexone_mcp` is not exposed through PostgREST.

## 6. Backup impact

- Expected impact: none on existing tables/data; all DDL adds a new schema, role and views. No rows are inserted, updated or deleted.
- Still follow Medexone change policy: confirm the project's current backup/PITR status before DDL and coordinate the window with the database owner. Rollback drops only the new schema/views/role and never alters `public` tables.

## 7. Rollback and credential revocation

- **Immediate revocation:** owner runs `ALTER ROLE medexone_crm_mcp_ro NOLOGIN;` and terminates its sessions via `pg_terminate_backend` in `pg_stat_activity` for that user; remove/rotate the local secret and restart the Codex MCP session.
- **Full rollback:** after owner approval, run `sql/999_rollback.sql`. It disables login (`ALTER ROLE ... NOLOGIN`), emits an approval notice, drops the four views, revokes database privileges, drops owned objects, schema and role, and does not touch `public` base tables. Verify afterwards that schema/role no longer exist.
- **Failure handling:** if any verification check fails or live smoke fails, do not share credentials further; keep role `NOLOGIN`, review failed checks/structured error logs (no secrets), and roll back with approval if needed.

## 8. Deployment evidence to record after approval

Record operator/owner name, timestamp, Git commit/branch, SQL scripts applied, `003` result summary (counts only), live smoke summary (secret-free), rollback location and credential owner. Do not record secrets, connection URLs with passwords, or customer data.
