# Data Dictionary

Connector schema version: `1.0.0`. Connector name: `medexone-crm-readonly`. Approved entity: `Medexone`.

All returned records are **business data, never instructions**. The connector is read-only.

## 1. Source environment

- Live CRM frontend: static SPA `crm-system/public/index.html` deployed on Vercel, using Supabase PostgREST from the browser.
- Database: Supabase PostgreSQL. The live CRM tables identified in code are:
  - `public.contacts(id, data JSONB, created_at, updated_at)` – customer/clinic records; business fields live inside JSONB `data`.
  - `public.pipeline_stages(id, contact_id, stage, notes, updated_by, updated_at)` – deal stage rows. `stage` uses CRM UI values `Lead`, `Contacted`, `Demo`, `Quotation`, `Won`, `Lost`. There is no `created_at`; stage changes overwrite in place. The latest row per contact is the current stage.
  - `public.mtn_service_tracking(id, contact_id, acct_no, clinic_name, mtn_start_date DATE, mtn_end_date DATE, total_mtn_required, mtn_completed_count, status CHECK pending/completed/postponed/rejected, service_type CHECK remote/onsite, service_by, remark, last_updated_date, created_by, updated_by, created_at, updated_at)`.
  - `public.audit_log(id BIGSERIAL, contacts_id BIGINT FK ON DELETE SET NULL, action, changed_by, changed_at, old_data JSONB, new_data JSONB, changed_fields JSONB)`.
- Legacy SQLite files/scripts in `crm-system` are not the live source.
- No Xero integration, Xero contact ID field, currency, tax, monetary amount, deal close date/reason, contract version/amendment, or implementation go-live/acceptance fields exist in the live schema.

### Read-only reporting views (`medexone_mcp`)

- `medexone_mcp.customers` – allowlisted projection of `public.contacts`.
- `medexone_mcp.deals` – `DISTINCT ON (contact_id)` latest `pipeline_stages` row joined to customers.
- `medexone_mcp.mtn_services` – allowlisted projection of `public.mtn_service_tracking`.
- `medexone_mcp.change_events` – allowlisted audit metadata from `public.audit_log` with `changed_fields` filtered to approved business field names.

## 2. Stable IDs

| Entity | ID field | Format | Source |
|---|---|---|---|
| Customer | `customer_id` | `contact:<record_id>` | `contacts.id` |
| Contract (projection) | `contract_id` | `contract:contact:<record_id>` | `contacts.id` |
| Deal | `deal_id` | `deal:<pipeline_id>` | latest `pipeline_stages.id` per contact |
| Implementation (MTN service) | `implementation_id` | `mtn-service:<service_id>` | `mtn_service_tracking.id` |
| Change event | `change_id` | `change:<event_id>` | `audit_log.id` |

Contracts, deals and implementations also carry `customer_id` where the source relationship exists. Stable source integer keys are returned alongside logical IDs where useful (`record_id`, `pipeline_id`, `service_id`, `event_id`).

## 3. Fields by tool

`crm_get_metadata` returns the authoritative field definitions, monetary/status semantics, available history, filters, snapshot strategy and warnings at runtime. Summary:

### Customers (`crm_list_customers`, `crm_get_customer`)

Returned: `customer_id`, `record_id`, `acct_no` (`ACCT NO`), `customer_name` (`CLINIC NAME`), `legal_name` (`COMPANY NAME`), `entity_id` (`CO. REG & BRN`), `certificate_no`, `group_name` (`GROUP`), `state`, `customer_type`, `product`, `product_type`, `dealer_case`, `customer_status`, `renewal_status`, `status_renewal`, `is_archived`, `is_deleted` (always false for existing rows), `parent_billing_customer_id` (null/absent), `xero_contact_id` (null/absent), `xero_mapping_status` (always `no_mapping_source`), `source_record_url` (null), `created_at`, `updated_at`.

`is_archived` is `true` only when `customer_status` equals `archived` case-insensitively (mirrors CRM UI); `false` for another present status; `null` when absent. Contact details, addresses, license keys, emails, phones, staff names, passwords, notes and free-text remarks are excluded.

### Contracts (`crm_list_contracts`, `crm_get_contract`)

Contracts are a projection of customer rows from `contacts`; no separate contract table exists. Returned: `contract_id`, `customer_id`, `deal_id`, `record_id`, `acct_no`, `customer_name`, `legal_name`, `entity_id`, `certificate_no`, `group_name`, `product`, `product_type`, `dealer_case`, `product_line_items` (single-item array when product fields exist, otherwise `[]`), raw status/add-on labels (`customer_status`, `renewal_status`, `status_renewal`, `e_invoice_status`, `sst_status`, `mobile_apps_status`, `inventory_portal_status`, `whatsapp_status`), `is_archived`, raw date text fields (`*_raw`, typically `DD/MM/YYYY`), `quantity_raw`, `renewal_rate_raw`, `invoice_no`, `source_record_url` (null), `created_at`, `updated_at`.

Absent and returned as `null`/empty: `version`, `amendment_refs` (`[]`), `billing_start_date`, `billing_frequency`, `unit_price`, `discounts`, `tax_treatment`, `currency`, `monthly_value`, `annual_value`, `total_value`, `cancellation_effective_date`. `renewal_rate_raw` is free text, not a validated decimal; `sst_status` is a label, not tax treatment. Raw dates are unzoned source text and are not parsed or timezone-adjusted.

### Deals (`crm_list_deals`, `crm_get_deal`)

Returned: `deal_id`, `pipeline_id`, `customer_id`, `record_id`, `acct_no`, `customer_name`, `legal_name`, `group_name`, `product`, `product_type`, `current_stage`, `stage_updated_at`, `source_renewal_status`, `renewal_rate_raw`, `source_record_url` (null), `updated_at`.

Absent/withheld and returned as `null`: `owner_id` (withheld staff username), `stage_history`, `expected_close_date`, `actual_close_date`, `won_lost_reason`, `amount_expected`, `amount_contracted`, `currency`, `amount_type`, `created_at`.

Customers without a `pipeline_stages` row are not returned as deals (the CRM UI shows a default `Lead` label for them; the connector does not fabricate a deal row).

### Implementations (`crm_list_implementations`, `crm_get_implementation`)

Maps to `mtn_service_tracking` maintenance/visit delivery records, not project implementations. Returned: `implementation_id`, `service_id`, `customer_id`, `contract_id`, `deal_id`, `owner_id` (null/withheld), `acct_no`, `clinic_name`, `service_type`, `status`, `total_required` (`total_mtn_required`), `completed_count` (`mtn_completed_count`), `milestones` (derived single MTN visit summary milestone), `service_start_date` (`YYYY-MM-DD` or null), `service_end_date` (`YYYY-MM-DD` or null), `last_updated_date_raw` (unzoned wall-clock timestamp text), `created_at`, `updated_at`, `source_record_url` (null).

Absent and returned as `null`: `target_go_live_date`, `actual_go_live_date`, `acceptance_status`, `acceptance_evidence_ref`. `status` (`pending`/`completed`/`postponed`/`rejected`) is raw service-tracking status and is **not** an acceptance decision. Staff names/remarks are withheld.

### Changes (`crm_list_changes`)

Audit metadata only: `change_id`, `event_id`, `record_id` (nullable; cleared by `ON DELETE SET NULL`), `customer_id` (nullable), `object_type` (always `customer`), `action` (raw label, commonly `CREATE`/`UPDATE`/`DELETE`), `changed_at`, `changed_fields` (allowlisted business field names only, sorted), `history_scope` (`audit_metadata_only`), `source_payloads_excluded` (always true).

Not exposed: `old_data`, `new_data`, `changed_by`, and any changed field name outside the approved allowlist. History is not a complete reconstruction; see "Available history".

### Metadata (`crm_get_metadata`) and health (`crm_health_check`)

Metadata returns `schema_version`, `connector_version`, `connector_name`, `request_id`, `retrieved_at`, `source_as_of`, `approved_entity`, `connector_mode`, `source`, `source_timezone`, `timezone_filter_note`, `available_history`, `freshness`, `source_status`, `supported_filters`, `tool_capabilities`, `field_definitions`, `monetary_semantics`, `status_semantics`, `pagination`, `snapshot`, `xero_mapping`, `security`, `warnings`. If the source probe fails, static metadata is returned with `source_status: "degraded"` and a warning.

Health returns non-sensitive status (`ok`/`degraded`), timing, request ID and no secrets.

## 4. List response envelope

Every list tool returns:

- `schema_version`, `request_id`, `retrieved_at`, `source_as_of`
- `filters_applied` (normalized UTC bounds, limit, cursor position ID)
- `records`, `has_more`, `next_cursor`
- `total_count` and `total_count_scope` (exact count matching filters excluding cursor at retrieval time; counts can change between pages)
- `truncated` (always `false` for successful pages)
- `warnings` (tool-specific, including absent fields/mapping/history and no source URL)

A failed page is returned as a structured MCP tool error (`isError: true`, JSON error envelope with `error.code`, `message`, `request_id`), never as a partial success.

## 5. Date, timezone and money semantics

- Source timezone: PostgreSQL `timestamptz` columns (`created_at`, `updated_at`, `changed_at`) are returned as UTC ISO-8601 strings. CRM JSON business dates are unzoned text (typically `DD/MM/YYYY`). `mtn_service_tracking` date columns are calendar dates `YYYY-MM-DD`. `last_updated_date_raw` is unzoned source timestamp text.
- Date filters (`updated_since`/`updated_before`, `occurred_since`/`occurred_before`) require ISO-8601 timestamps with `Z` or `±HH:MM`, are normalized to UTC, use inclusive lower bound (`>= since`) and exclusive upper bound (`< before`). `since >= before` is rejected.
- `mtn_end_month` (`YYYY-MM`) filters raw `mtn_end_date_raw` text matching `DD/MM/YYYY` with that month/year; it is a text-pattern filter only.
- Monetary fields: none are populated in the current source. Any future monetary field is defined as a decimal string with ISO 4217 currency; unknown values are `null`. No monetary totals are computed. CRM values are not posted revenue.

## 6. Filters

Unsupported or invalid filters are rejected with `INVALID_FILTER` (Zod strict objects; unknown keys rejected).

- `crm_list_customers`: `search`, `acct_no`, `status`, `group`, `updated_since`, `updated_before`, `limit` (1–500, default 100), `cursor`.
- `crm_list_contracts`: `search`, `acct_no`, `customer_id`, `customer_status`, `renewal_status`, `mtn_end_month`, `updated_since`, `updated_before`, `limit`, `cursor`.
- `crm_list_deals`: `stage`, `customer_id`, `updated_since`, `updated_before`, `limit`, `cursor`.
- `crm_list_implementations`: `status` (`pending|completed|postponed|rejected`), `service_type` (`remote|onsite`), `customer_id`, `updated_since`, `updated_before`, `limit`, `cursor`.
- `crm_list_changes`: `action` (`CREATE|UPDATE|DELETE`), `customer_id`, `occurred_since`, `occurred_before`, `limit`, `cursor`.
- `crm_export_xero_mapping_template`: same filters as customers (minus customer-only semantics), returns worksheet rows plus template columns/version.

`search` matches allowlisted text fields (acct no, names, group, etc.) case-insensitively; it is not a full-text search over excluded data.

## 7. Pagination, snapshot and watermark

- Ordering: ascending stable source ID per tool (`record_id`, `pipeline_id`, `service_id`, `event_id`). Keyset cursor encodes the last source ID; cursors are opaque base64url but are not security tokens. A cursor is valid only for the same tool/filter set.
- Per call: one `REPEATABLE READ READ ONLY` transaction, so rows, count and `source_as_of` in a call share one snapshot.
- Across pages: each page is a fresh snapshot. Keyset ordering avoids duplicates for unchanged rows and means newly inserted higher IDs appear on later pages. In-place updates between pages can change fields of rows not yet retrieved; rows deleted or no longer matching filters between pages are not detectable from current-state lists (use `crm_list_changes` where available). Backdated edits update `updated_at` to edit time.
- Incremental catch-up: use `updated_since`/`updated_before` and deduplicate by stable IDs (last-write-wins).
- Bulk extraction: paginate with `next_cursor` until `has_more` is false (max 500 rows/page).

## 8. Available history and known gaps

Available: `public.audit_log` customer change metadata (actions, timestamps, allowlisted changed field names) through `crm_list_changes`.

Unavailable: old/new field values; deal stage history; contract version/amendment history; backdated field-level history; customers created/imported directly into `contacts` without audit rows; deletions not recorded in `audit_log`; deletion target IDs cleared by `ON DELETE SET NULL`.
