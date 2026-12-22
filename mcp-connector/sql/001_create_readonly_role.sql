-- 001_create_readonly_role.sql
-- Purpose: create the dedicated, least-privilege login role used ONLY by the
--          Medexone CRM read-only MCP connector, plus its private schema.
-- Owner:   Supabase project / database owner (do not apply with the CRM app's
--          anon key, service_role key, or as an application user).
-- Safety:  No password is stored in this file. The role is created NOLOGIN.
--          After applying 001/002/003, the owner enables LOGIN and sets a
--          password interactively (see DEPLOYMENT.md), storing the resulting
--          connection string only in an approved local secret store.
-- Rollback: sql/999_rollback.sql (requires approval; see DEPLOYMENT.md).

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'medexone_crm_mcp_ro') THEN
    CREATE ROLE medexone_crm_mcp_ro
      NOLOGIN
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOREPLICATION
      NOBYPASSRLS
      NOINHERIT;
  END IF;
END
$$;

-- Pin session behaviour at the role level. These settings are idempotent and
-- apply to every connection authenticated as medexone_crm_mcp_ro.
ALTER ROLE medexone_crm_mcp_ro SET default_transaction_read_only = on;
ALTER ROLE medexone_crm_mcp_ro SET statement_timeout = '15s';
ALTER ROLE medexone_crm_mcp_ro SET lock_timeout = '5s';
ALTER ROLE medexone_crm_mcp_ro SET idle_in_transaction_session_timeout = '30s';
ALTER ROLE medexone_crm_mcp_ro SET search_path = medexone_mcp, pg_catalog;

-- Private reporting schema. It is intentionally NOT one of the schemas exposed
-- through Supabase PostgREST (public / graphql_public / storage). Do not add it
-- to the project's exposed schemas.
CREATE SCHEMA IF NOT EXISTS medexone_mcp;

REVOKE ALL ON SCHEMA medexone_mcp FROM PUBLIC;
REVOKE ALL ON SCHEMA medexone_mcp FROM medexone_crm_mcp_ro;
GRANT USAGE ON SCHEMA medexone_mcp TO medexone_crm_mcp_ro;

DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO medexone_crm_mcp_ro', current_database());
END
$$;
