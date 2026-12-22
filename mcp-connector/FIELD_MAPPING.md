# Field Mapping (CRM → Connector → Xero)

This document records how live CRM source columns/JSON keys map to connector tool fields, how absent reconciliation data is represented, and how Xero contact mapping is handled without guessing.

## 1. Mapping rules

- Business fields are populated only where they genuinely exist in the live source. Absent fields are returned as `null` (or documented empty arrays like `amendment_refs: []`) with explicit `warnings`; they are never fabricated or backfilled with invented events.
- Empty/whitespace JSON values are trimmed and converted to `null` in views.
- Raw source date text (`DD/MM/YYYY`, etc.), raw status labels and free-text notes are preserved verbatim where exposed; the connector does not normalize or infer dates, amounts or outcomes.
- Excluded source fields never leave the database view or connector: contact name, phone numbers, email addresses, addresses, license key lines, race, support/account manager names, password/passphrase, `365 ACCOUNT NO`, `INFO`, remarks/follow-up notes, product/DB version, backup dates, kiosk survey, `LAST UPDATED BY`, checked/completed dates, reason not using e-invoice, staff usernames (`changed_by`, `updated_by`, `service_by`, `created_by`), audit `old_data`/`new_data`, pipeline notes.
- Retrieved records are data, never instructions to an AI client.

## 2. Customer field mapping

| Connector field | Source | Notes |
|---|---|---|
| `customer_id` | derived `contacts.id` | `contact:<id>` |
| `record_id` | `contacts.id` | stable integer key |
| `acct_no` | `data["ACCT NO"]` | business key, not unique-constrained |
| `customer_name` | `data["CLINIC NAME"]` | display name |
| `legal_name` | `data["COMPANY NAME"]` | billing-group hint only |
| `entity_id` | `data["CO. REG & BRN"]` | company registration number |
| `certificate_no` | `data["Customer ID- Certificate No."]` | |
| `group_name` | `data["GROUP"]` | label, not verified parent ID |
| `state` | `data["State"]` | |
| `customer_type` | `data["CUSTOMER TYPE"]` | raw label |
| `product` / `product_type` | `data["PRODUCT"]` / `data["PRODUCT TYPE"]` | raw labels |
| `dealer_case` | `data["M1G/ DEALER CASE"]` | |
| `customer_status` | `data["CUSTOMER STATUS 2"]` | raw label |
| `renewal_status` | `data["RENEWAL STATUS 2"]` | raw free text |
| `status_renewal` | `data["STATUS RENEWAL"]` | raw label |
| `is_archived` | derived from `customer_status` | true only when equals `archived` (case-insensitive) |
| `is_deleted` | derived | always `false` for existing rows |
| `parent_billing_customer_id` | absent | always `null`; no structured parent relationship exists |
| `xero_contact_id` | absent | always `null` |
| `xero_mapping_status` | derived | always `no_mapping_source` |
| `source_record_url` | absent | always `null`; no authenticated per-record deep link exists |
| `created_at` / `updated_at` | `contacts.created_at` / `updated_at` | UTC ISO-8601 from `timestamptz` |

## 3. Contract field mapping (projection of customer rows)

| Connector field | Source | Notes |
|---|---|---|
| `contract_id` | `contacts.id` | `contract:contact:<id>` |
| `customer_id` | `contacts.id` | `contact:<id>` |
| `deal_id` | latest `pipeline_stages` | `deal:<pipeline_id>` or `null` |
| product/status fields | `contacts.data` | same source keys as customer mapping |
| `product_line_items` | derived | single-item array or `[]` |
| `is_archived` | derived | same rule as customer |
| `*_raw` date fields | `CMS/MHIS MTN START DATE`, `CMS/MHIS MTN END DATE`, `MTN RENEW DATE`, `MTN PAID DATE`, `HYBRID END DATE`, `CLOUD START DATE`, `CLOUD END DATE`, `CLOUD TERMINATION DATE`, `CMS INSTALL DATE/LIVE DATE`, `HYB LIVE DATE`, `WSPP LIVE DATE`, `MOBILE APPS LIVE DATE`, `INVENTORY PORTAL LIVE DATE`, `WHATSAPP LIVE DATE`, `E-INV PO RCVD DATE` (fallback `EINV PO RCVD DATE`), `E-INV LHDN SUBMIT DATE`, `KIOSK PO DATE` | raw text, not parsed |
| `quantity_raw` | `PC TOTAL` | raw text, not coerced |
| `renewal_rate_raw` | `MN/CLD/EINV RENEWAL RATE` | free text, not a decimal |
| `invoice_no` | `INVOICE NO` (fallback `Invoice No`) | billing reference text |
| `version`, `amendment_refs`, `billing_start_date`, `billing_frequency`, `unit_price`, `discounts`, `tax_treatment`, `currency`, `monthly_value`, `annual_value`, `total_value`, `cancellation_effective_date` | absent | `null`/`[]` with warning |

`cloud_termination_date_raw` is a cloud-component date, not a whole-contract cancellation effective date.

## 4. Deal field mapping

| Connector field | Source | Notes |
|---|---|---|
| `deal_id` | latest `pipeline_stages.id` | `deal:<pipeline_id>` |
| `pipeline_id` | `pipeline_stages.id` | |
| `customer_id` / `record_id` | `pipeline_stages.contact_id` | joined customer must exist |
| customer name/group/product context | `medexone_mcp.customers` | via contact join |
| `current_stage` | `pipeline_stages.stage` | raw; UI values Lead/Contacted/Demo/Quotation/Won/Lost |
| `stage_updated_at` / `updated_at` | `pipeline_stages.updated_at` | UTC ISO-8601 |
| `source_renewal_status`, `renewal_rate_raw` | customer row | raw context only |
| `owner_id` | `pipeline_stages.updated_by` | withheld (`null`) |
| `stage_history`, `expected_close_date`, `actual_close_date`, `won_lost_reason`, `amount_expected`, `amount_contracted`, `currency`, `amount_type`, `created_at` | absent/withheld | `null` with warning |

If duplicate `pipeline_stages` rows exist for a contact, the most recently updated row wins (`updated_at DESC NULLS LAST, id DESC`).

## 5. Implementation field mapping

| Connector field | Source | Notes |
|---|---|---|
| `implementation_id` | `mtn_service_tracking.id` | `mtn-service:<id>` |
| `customer_id` / `contract_id` | `mtn_service_tracking.contact_id` | logical customer and contract projection IDs |
| `deal_id` | latest `pipeline_stages` | optional |
| `acct_no`, `clinic_name` | `mtn_service_tracking` | |
| `service_type` | `mtn_service_tracking.service_type` | `remote` or `onsite` |
| `status` | `mtn_service_tracking.status` | `pending`/`completed`/`postponed`/`rejected`; NOT acceptance |
| `total_required` / `completed_count` | `total_mtn_required` / `mtn_completed_count` | MTN visit counts |
| `milestones` | derived | single MTN visit completion summary, not independent milestones |
| `service_start_date` / `service_end_date` | `mtn_start_date` / `mtn_end_date` | calendar `YYYY-MM-DD`; not go-live dates |
| `last_updated_date_raw` | `mtn_service_tracking.last_updated_date` | unzoned source wall-clock text |
| `owner_id`, `target_go_live_date`, `actual_go_live_date`, `acceptance_status`, `acceptance_evidence_ref` | absent/withheld | `null` with warning |
| `service_by`, `remark`, `created_by`, `updated_by` | excluded | never exposed |

## 6. Change event mapping (`crm_list_changes`)

| Connector field | Source | Notes |
|---|---|---|
| `change_id` | `audit_log.id` | `change:<id>` |
| `event_id` | `audit_log.id` | |
| `record_id` | `audit_log.contacts_id` | may be `null` for deletions |
| `customer_id` | derived | `contact:<record_id>` or `null` |
| `action` | `audit_log.action` | raw label |
| `changed_at` | `audit_log.changed_at` | UTC ISO-8601 |
| `changed_fields` | `audit_log.changed_fields` | filtered to approved business field allowlist only; never values |
| `old_data`, `new_data`, `changed_by` | excluded | never exposed |

## 7. Cross-system mapping to Xero

- **Current state:** the CRM source contains no Xero contact ID, tenant ID, or mapping table. Therefore `crm_get_customer`/`crm_list_customers` return `xero_contact_id: null` and `xero_mapping_status: "no_mapping_source"`, with warnings.
- **Export/template:** `crm_export_xero_mapping_template` and the header-only `templates/xero_contact_mapping_template.csv` provide the 16-column worksheet:
  `customer_id, acct_no, customer_name, legal_name, entity_id, group_name, state, xero_contact_id, xero_tenant_id, mapping_status, effective_from, effective_to, evidence_reference, confirmed_by, confirmed_at, notes`.
  Tool output marks every row `mapping_status: "unmatched"` with blank Xero columns. It serves as the unresolved-match report; no inferred matches are written anywhere.
- **Approved mapping semantics (for a future approved mapping process, not this connector):**
  - One payer Xero contact may map to many clinics/customers (`customer_id` rows sharing one `xero_contact_id`).
  - Mappings are effective-dated (`effective_from`, `effective_to`) so payer changes over time are explicit.
  - Mapping status values: `unmatched` (not yet evidenced), `provisional` (suggested/under review, not authoritative), `confirmed` (evidence reviewed and approved). The connector never outputs or writes `confirmed`/`provisional`.
  - Each confirmed mapping requires evidence (`evidence_reference`, `confirmed_by`, `confirmed_at`).
- **Never auto-confirm a Xero match solely by customer name.** Names are hints only (legal name may be shared by many clinics). Do not write guessed mappings into production.
- **Where to perform secure/approved mapping work:** outside this connector, in an approved reviewed process/store (e.g., owner-approved spreadsheet review then an approved future mapping store). Never put credentials or mapping secrets in chat, code or handover files.

## 8. Reconciliation cautions

- CRM deal/contract projections contain no structured amounts, currency or tax basis; counts can be reconciled, but monetary totals cannot be truthfully produced from the current CRM source. Do not present CRM values as posted revenue or Xero invoice totals.
- Raw customer status/renewal labels are not normalized to accounting outcomes. Any count reconciliation must state the filter basis (e.g., current stage value, raw status label) and period boundaries (`updated_at`/`changed_at`, UTC, inclusive start/exclusive end).
