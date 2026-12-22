-- 999_rollback.sql
-- Purpose: reverse 001_create_readonly_role.sql and 002_create_readonly_views.sql.
-- WARNING: Destructive to the connector's database objects and role only; it
--          does NOT touch public CRM tables or data. Requires owner approval
--          before execution (see DEPLOYMENT.md).
-- Before running: ALTER ROLE medexone_crm_mcp_ro NOLOGIN; close/revoke any
--          outstanding connector credentials; if active sessions block DROP ROLE,
--          the owner may terminate them separately after approval.

DROP VIEW IF EXISTS medexone_mcp.change_events;
DROP VIEW IF EXISTS medexone_mcp.mtn_services;
DROP VIEW IF EXISTS medexone_mcp.deals;
DROP VIEW IF EXISTS medexone_mcp.customers;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'medexone_crm_mcp_ro') THEN
    EXECUTE 'ALTER ROLE medexone_crm_mcp_ro NOLOGIN';
    RAISE NOTICE 'Rollback requires owner approval before execution; medexone_crm_mcp_ro disabled';
    EXECUTE format('REVOKE ALL PRIVILEGES ON DATABASE %I FROM medexone_crm_mcp_ro', current_database());
    EXECUTE 'DROP OWNED BY medexone_crm_mcp_ro';
  END IF;
END
$$;

DROP SCHEMA IF EXISTS medexone_mcp;
DROP ROLE IF EXISTS medexone_crm_mcp_ro;

-- Uncomment only after confirming the role is gone and all sessions are closed:
-- REVOKE CONNECT ON DATABASE current_database FROM PUBLIC; -- NOT INCLUDED: do
-- not change shared database CONNECT privileges as part of this rollback.
