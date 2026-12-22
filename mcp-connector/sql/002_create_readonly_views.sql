-- 002_create_readonly_views.sql
-- Purpose: create narrow, allowlisted reporting views in medexone_mcp and grant
--          the connector role SELECT on those views only.
-- Prerequisites: 001_create_readonly_role.sql; live Supabase tables
--          public.contacts, public.pipeline_stages, public.mtn_service_tracking,
--          public.audit_log (as used by crm-system/public/index.html).
-- Safety:  No base-table privileges are granted to medexone_crm_mcp_ro.
--          No contact details, staff names/usernames, free-text notes, license
--          keys, credentials or audit payloads are exposed by these views.
--          Views are owned by the migration runner (table owner) and are not in
--          a PostgREST-exposed schema; only the dedicated role has USAGE.
-- Rollback: sql/999_rollback.sql (requires approval; see DEPLOYMENT.md).

-- ---------------------------------------------------------------------------
-- 1. Customers / contracts projection from public.contacts (JSONB "data")
--    All source fields are transferred as trimmed, empty-string-to-NULL text.
--    Business dates remain raw source text (typically DD/MM/YYYY); no timezone
--    or calendar normalization is invented here.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW medexone_mcp.customers AS
SELECT
  c.id AS record_id,
  NULLIF(btrim(c.data->>'ACCT NO'), '') AS acct_no,
  NULLIF(btrim(c.data->>'CLINIC NAME'), '') AS customer_name,
  NULLIF(btrim(c.data->>'COMPANY NAME'), '') AS legal_name,
  NULLIF(btrim(c.data->>'CO. REG & BRN'), '') AS entity_id,
  NULLIF(btrim(c.data->>'Customer ID- Certificate No.'), '') AS certificate_no,
  NULLIF(btrim(c.data->>'GROUP'), '') AS group_name,
  NULLIF(btrim(c.data->>'State'), '') AS state,
  NULLIF(btrim(c.data->>'CUSTOMER TYPE'), '') AS customer_type,
  NULLIF(btrim(c.data->>'PRODUCT'), '') AS product,
  NULLIF(btrim(c.data->>'PRODUCT TYPE'), '') AS product_type,
  NULLIF(btrim(c.data->>'M1G/ DEALER CASE'), '') AS dealer_case,
  NULLIF(btrim(c.data->>'PC TOTAL'), '') AS quantity_raw,
  NULLIF(btrim(c.data->>'MN/CLD/EINV RENEWAL RATE'), '') AS renewal_rate_raw,
  NULLIF(btrim(c.data->>'CUSTOMER STATUS 2'), '') AS customer_status,
  NULLIF(btrim(c.data->>'RENEWAL STATUS 2'), '') AS renewal_status,
  NULLIF(btrim(c.data->>'STATUS RENEWAL'), '') AS status_renewal,
  NULLIF(btrim(c.data->>'E-INVOICE STATUS'), '') AS e_invoice_status,
  NULLIF(btrim(c.data->>'SST STATUS'), '') AS sst_status,
  NULLIF(btrim(c.data->>'MOBILE APPS STATUS'), '') AS mobile_apps_status,
  NULLIF(btrim(c.data->>'INVENTORY PORTAL STATUS'), '') AS inventory_portal_status,
  NULLIF(btrim(c.data->>'WHATSAPP STATUS'), '') AS whatsapp_status,
  NULLIF(btrim(c.data->>'CMS/MHIS MTN START DATE'), '') AS mtn_start_date_raw,
  NULLIF(btrim(c.data->>'CMS/MHIS MTN END DATE'), '') AS mtn_end_date_raw,
  NULLIF(btrim(c.data->>'MTN RENEW DATE'), '') AS mtn_renew_date_raw,
  NULLIF(btrim(c.data->>'MTN PAID DATE'), '') AS mtn_paid_date_raw,
  NULLIF(btrim(c.data->>'HYBRID END DATE'), '') AS hybrid_end_date_raw,
  NULLIF(btrim(c.data->>'CLOUD START DATE'), '') AS cloud_start_date_raw,
  NULLIF(btrim(c.data->>'CLOUD END DATE'), '') AS cloud_end_date_raw,
  NULLIF(btrim(c.data->>'CLOUD TERMINATION DATE'), '') AS cloud_termination_date_raw,
  NULLIF(btrim(c.data->>'CMS INSTALL DATE/LIVE DATE'), '') AS cms_install_live_date_raw,
  NULLIF(btrim(c.data->>'HYB LIVE DATE'), '') AS hyb_live_date_raw,
  NULLIF(btrim(c.data->>'WSPP LIVE DATE'), '') AS wspp_live_date_raw,
  NULLIF(btrim(c.data->>'MOBILE APPS LIVE DATE'), '') AS mobile_apps_live_date_raw,
  NULLIF(btrim(c.data->>'INVENTORY PORTAL LIVE DATE'), '') AS inventory_portal_live_date_raw,
  NULLIF(btrim(c.data->>'WHATSAPP LIVE DATE'), '') AS whatsapp_live_date_raw,
  COALESCE(
    NULLIF(btrim(c.data->>'E-INV PO RCVD DATE'), ''),
    NULLIF(btrim(c.data->>'EINV PO RCVD DATE'), '')
  ) AS einvoice_po_rcvd_date_raw,
  NULLIF(btrim(c.data->>'E-INV LHDN SUBMIT DATE'), '') AS einvoice_lhdn_submit_date_raw,
  COALESCE(
    NULLIF(btrim(c.data->>'INVOICE NO'), ''),
    NULLIF(btrim(c.data->>'Invoice No'), '')
  ) AS invoice_no,
  NULLIF(btrim(c.data->>'KIOSK PO DATE'), '') AS kiosk_po_date_raw,
  c.created_at AS source_created_at,
  c.updated_at AS source_updated_at
FROM public.contacts c;

-- ---------------------------------------------------------------------------
-- 2. Deals projection from public.pipeline_stages (current stage only)
--    The CRM overwrites stage in place; there is no stage history table.
--    If duplicate rows exist for a contact, the most recently updated row wins.
--    Staff usernames, notes and payloads are excluded.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW medexone_mcp.deals AS
SELECT DISTINCT ON (ps.contact_id)
  ps.id AS pipeline_id,
  ps.contact_id,
  c.acct_no,
  c.customer_name,
  c.legal_name,
  c.group_name,
  c.product,
  c.product_type,
  ps.stage AS current_stage,
  c.renewal_status AS source_renewal_status,
  c.renewal_rate_raw,
  ps.updated_at AS stage_updated_at
FROM public.pipeline_stages ps
JOIN medexone_mcp.customers c ON c.record_id = ps.contact_id
ORDER BY ps.contact_id, ps.updated_at DESC NULLS LAST, ps.id DESC;

-- ---------------------------------------------------------------------------
-- 3. Implementations projection from public.mtn_service_tracking
--    These are maintenance/visit delivery records, not project go-live records.
--    service_by, remark, created_by and updated_by are intentionally excluded.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW medexone_mcp.mtn_services AS
SELECT
  s.id AS service_id,
  s.contact_id,
  s.acct_no,
  s.clinic_name,
  to_char(s.mtn_start_date, 'YYYY-MM-DD') AS service_start_date,
  to_char(s.mtn_end_date, 'YYYY-MM-DD') AS service_end_date,
  s.total_mtn_required,
  s.mtn_completed_count,
  s.status,
  s.service_type,
  to_char(s.last_updated_date, 'YYYY-MM-DD"T"HH24:MI:SS') AS last_updated_date_raw,
  s.created_at,
  s.updated_at
FROM public.mtn_service_tracking s;

-- ---------------------------------------------------------------------------
-- 4. Change events projection from public.audit_log (metadata only)
--    old_data, new_data and changed_by are NOT selected. changed_fields is
--    filtered to approved business field names (never values). Deletion rows
--    are included even when the FK contacts_id was set to NULL on delete.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW medexone_mcp.change_events AS
SELECT
  a.id AS event_id,
  a.contacts_id AS record_id,
  a.action AS action,
  a.changed_at AS occurred_at,
  CASE
    WHEN jsonb_typeof(a.changed_fields) = 'array' THEN
      COALESCE(
        (
          SELECT jsonb_agg(f ORDER BY f)
          FROM jsonb_array_elements_text(a.changed_fields) AS f
          WHERE f = ANY (ARRAY[
            'ACCT NO',
            'CLINIC NAME',
            'COMPANY NAME',
            'CO. REG & BRN',
            'Customer ID- Certificate No.',
            'GROUP',
            'State',
            'CUSTOMER TYPE',
            'PRODUCT',
            'PRODUCT TYPE',
            'M1G/ DEALER CASE',
            'PC TOTAL',
            'MN/CLD/EINV RENEWAL RATE',
            'CUSTOMER STATUS 2',
            'RENEWAL STATUS 2',
            'STATUS RENEWAL',
            'E-INVOICE STATUS',
            'SST STATUS',
            'MOBILE APPS STATUS',
            'INVENTORY PORTAL STATUS',
            'WHATSAPP STATUS',
            'CMS/MHIS MTN START DATE',
            'CMS/MHIS MTN END DATE',
            'MTN RENEW DATE',
            'MTN PAID DATE',
            'HYBRID END DATE',
            'CLOUD START DATE',
            'CLOUD END DATE',
            'CLOUD TERMINATION DATE',
            'CMS INSTALL DATE/LIVE DATE',
            'HYB LIVE DATE',
            'WSPP LIVE DATE',
            'MOBILE APPS LIVE DATE',
            'INVENTORY PORTAL LIVE DATE',
            'WHATSAPP LIVE DATE',
            'E-INV PO RCVD DATE',
            'EINV PO RCVD DATE',
            'E-INV LHDN SUBMIT DATE',
            'INVOICE NO',
            'Invoice No',
            'KIOSK PO DATE'
          ])
        ),
        '[]'::jsonb
      )
    ELSE '[]'::jsonb
  END AS changed_fields
FROM public.audit_log a
WHERE a.contacts_id IS NOT NULL
   OR upper(COALESCE(a.action, '')) = 'DELETE';

-- ---------------------------------------------------------------------------
-- 5. Privileges: revoke everything first, then grant SELECT on the four views
--    only to the connector role. PUBLIC, anon and authenticated get nothing.
-- ---------------------------------------------------------------------------
REVOKE ALL ON ALL TABLES IN SCHEMA medexone_mcp FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA medexone_mcp FROM medexone_crm_mcp_ro;
REVOKE ALL ON SCHEMA medexone_mcp FROM medexone_crm_mcp_ro;
GRANT USAGE ON SCHEMA medexone_mcp TO medexone_crm_mcp_ro;

DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON SCHEMA medexone_mcp FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA medexone_mcp FROM %I', r);
    END IF;
  END LOOP;
END
$$;

GRANT SELECT ON
  medexone_mcp.customers,
  medexone_mcp.deals,
  medexone_mcp.mtn_services,
  medexone_mcp.change_events
TO medexone_crm_mcp_ro;
