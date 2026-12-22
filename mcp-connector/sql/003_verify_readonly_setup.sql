-- 003_verify_readonly_setup.sql
-- Purpose: read-only verification for the database owner after applying
--          001_create_readonly_role.sql and 002_create_readonly_views.sql,
--          and before enabling LOGIN / sharing connection details.
-- Returns one row per check; every status must be PASS before proceeding.

WITH checks AS (
  SELECT 'role_exists_non_admin' AS check_name,
         EXISTS (
           SELECT 1 FROM pg_roles
           WHERE rolname = 'medexone_crm_mcp_ro'
             AND NOT rolsuper
             AND NOT rolcreatedb
             AND NOT rolcreaterole
             AND NOT rolreplication
             AND NOT rolbypassrls
         ) AS ok
  UNION ALL
  SELECT 'role_default_read_only',
         EXISTS (
           SELECT 1 FROM pg_roles
           WHERE rolname = 'medexone_crm_mcp_ro'
             AND EXISTS (
               SELECT 1 FROM unnest(COALESCE(rolconfig, ARRAY[]::text[])) AS s
               WHERE s LIKE 'default_transaction_read_only=%on%'
             )
         )
  UNION ALL
  SELECT 'schema_exists',
         EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'medexone_mcp')
  UNION ALL
  SELECT 'all_four_views_exist',
         (
           SELECT count(*) = 4
           FROM pg_views
           WHERE schemaname = 'medexone_mcp'
             AND viewname IN ('customers', 'deals', 'mtn_services', 'change_events')
         )
  UNION ALL
  SELECT 'role_has_usage_on_schema',
         has_schema_privilege('medexone_crm_mcp_ro', 'medexone_mcp', 'USAGE')
  UNION ALL
  SELECT 'role_has_no_create_on_schema',
         NOT has_schema_privilege('medexone_crm_mcp_ro', 'medexone_mcp', 'CREATE')
  UNION ALL
  SELECT 'role_select_on_all_views_only',
         has_table_privilege('medexone_crm_mcp_ro', 'medexone_mcp.customers', 'SELECT')
         AND has_table_privilege('medexone_crm_mcp_ro', 'medexone_mcp.deals', 'SELECT')
         AND has_table_privilege('medexone_crm_mcp_ro', 'medexone_mcp.mtn_services', 'SELECT')
         AND has_table_privilege('medexone_crm_mcp_ro', 'medexone_mcp.change_events', 'SELECT')
  UNION ALL
  SELECT 'role_cannot_write_views',
         NOT has_table_privilege('medexone_crm_mcp_ro', 'medexone_mcp.customers', 'INSERT')
         AND NOT has_table_privilege('medexone_crm_mcp_ro', 'medexone_mcp.customers', 'UPDATE')
         AND NOT has_table_privilege('medexone_crm_mcp_ro', 'medexone_mcp.customers', 'DELETE')
         AND NOT has_table_privilege('medexone_crm_mcp_ro', 'medexone_mcp.deals', 'INSERT')
         AND NOT has_table_privilege('medexone_crm_mcp_ro', 'medexone_mcp.deals', 'UPDATE')
         AND NOT has_table_privilege('medexone_crm_mcp_ro', 'medexone_mcp.deals', 'DELETE')
         AND NOT has_table_privilege('medexone_crm_mcp_ro', 'medexone_mcp.mtn_services', 'INSERT')
         AND NOT has_table_privilege('medexone_crm_mcp_ro', 'medexone_mcp.mtn_services', 'UPDATE')
         AND NOT has_table_privilege('medexone_crm_mcp_ro', 'medexone_mcp.mtn_services', 'DELETE')
         AND NOT has_table_privilege('medexone_crm_mcp_ro', 'medexone_mcp.change_events', 'INSERT')
         AND NOT has_table_privilege('medexone_crm_mcp_ro', 'medexone_mcp.change_events', 'UPDATE')
         AND NOT has_table_privilege('medexone_crm_mcp_ro', 'medexone_mcp.change_events', 'DELETE')
  UNION ALL
  SELECT 'role_has_no_public_contacts_select',
         NOT has_table_privilege('medexone_crm_mcp_ro', 'public.contacts', 'SELECT')
  UNION ALL
  SELECT 'role_has_no_public_users_select',
         NOT has_table_privilege('medexone_crm_mcp_ro', 'public.users', 'SELECT')
  UNION ALL
  SELECT 'public_has_no_schema_usage',
         NOT has_schema_privilege('public', 'medexone_mcp', 'USAGE')
  UNION ALL
  SELECT 'anon_has_no_schema_usage',
         COALESCE((
           SELECT NOT has_schema_privilege(r.rolname, 'medexone_mcp', 'USAGE')
           FROM pg_roles r WHERE r.rolname = 'anon'
         ), true)
  UNION ALL
  SELECT 'authenticated_has_no_schema_usage',
         COALESCE((
           SELECT NOT has_schema_privilege(r.rolname, 'medexone_mcp', 'USAGE')
           FROM pg_roles r WHERE r.rolname = 'authenticated'
         ), true)
  UNION ALL
  SELECT 'anon_has_no_view_select',
         COALESCE((
           SELECT NOT has_table_privilege(r.rolname, 'medexone_mcp.customers', 'SELECT')
                  AND NOT has_table_privilege(r.rolname, 'medexone_mcp.change_events', 'SELECT')
           FROM pg_roles r WHERE r.rolname = 'anon'
         ), true)
  UNION ALL
  SELECT 'authenticated_has_no_view_select',
         COALESCE((
           SELECT NOT has_table_privilege(r.rolname, 'medexone_mcp.customers', 'SELECT')
                  AND NOT has_table_privilege(r.rolname, 'medexone_mcp.change_events', 'SELECT')
           FROM pg_roles r WHERE r.rolname = 'authenticated'
         ), true)
  UNION ALL
  SELECT 'approved_columns_only_no_sensitive_keys',
         NOT EXISTS (
           SELECT 1
           FROM information_schema.columns c
           WHERE c.table_schema = 'medexone_mcp'
             AND c.table_name = 'customers'
             AND (
               lower(c.column_name) LIKE '%phone%'
               OR lower(c.column_name) LIKE '%email%'
               OR lower(c.column_name) LIKE '%contact_name%'
               OR lower(c.column_name) LIKE '%address%'
               OR lower(c.column_name) LIKE '%lkey%'
               OR lower(c.column_name) LIKE '%password%'
               OR lower(c.column_name) LIKE '%secret%'
               OR lower(c.column_name) LIKE '%remark%'
               OR lower(c.column_name) LIKE '%info%'
               OR lower(c.column_name) LIKE '%manager%'
               OR lower(c.column_name) LIKE '%support%'
             )
         )
  UNION ALL
  SELECT 'sync_role_has_no_password_recorded_here', true
)
SELECT
  check_name,
  ok,
  CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END AS status
FROM checks
ORDER BY check_name;
