import * as z from 'zod/v4';

const nullableString = z.string().nullable();
const nullableBoolean = z.boolean().nullable();
const nullableInt = z.number().int().nullable();
const nullOnly = z.null();

export const customerSchema = z.looseObject({
  customer_id: z.string(),
  record_id: z.number().int(),
  acct_no: nullableString,
  customer_name: nullableString,
  legal_name: nullableString,
  entity_id: nullableString,
  certificate_no: nullableString,
  group_name: nullableString,
  state: nullableString,
  customer_type: nullableString,
  product: nullableString,
  product_type: nullableString,
  dealer_case: nullableString,
  customer_status: nullableString,
  renewal_status: nullableString,
  status_renewal: nullableString,
  is_archived: nullableBoolean,
  is_deleted: z.boolean(),
  parent_billing_customer_id: nullableString,
  xero_contact_id: nullableString,
  xero_mapping_status: z.string(),
  source_record_url: nullOnly,
  created_at: nullableString,
  updated_at: nullableString
});

const productLineItemSchema = z.looseObject({
  product: nullableString,
  product_type: nullableString,
  dealer_case: nullableString,
  quantity_raw: nullableString
});

export const contractSchema = z.looseObject({
  contract_id: z.string(),
  customer_id: z.string(),
  deal_id: nullableString,
  record_id: z.number().int(),
  acct_no: nullableString,
  customer_name: nullableString,
  legal_name: nullableString,
  entity_id: nullableString,
  certificate_no: nullableString,
  group_name: nullableString,
  product: nullableString,
  product_type: nullableString,
  dealer_case: nullableString,
  product_line_items: z.array(productLineItemSchema),
  version: nullableString,
  amendment_refs: z.array(z.string()),
  customer_status: nullableString,
  renewal_status: nullableString,
  status_renewal: nullableString,
  e_invoice_status: nullableString,
  sst_status: nullableString,
  mobile_apps_status: nullableString,
  inventory_portal_status: nullableString,
  whatsapp_status: nullableString,
  is_archived: nullableBoolean,
  mtn_start_date_raw: nullableString,
  mtn_end_date_raw: nullableString,
  mtn_renew_date_raw: nullableString,
  mtn_paid_date_raw: nullableString,
  hybrid_end_date_raw: nullableString,
  cloud_start_date_raw: nullableString,
  cloud_end_date_raw: nullableString,
  cloud_termination_date_raw: nullableString,
  cms_install_live_date_raw: nullableString,
  hyb_live_date_raw: nullableString,
  wspp_live_date_raw: nullableString,
  mobile_apps_live_date_raw: nullableString,
  inventory_portal_live_date_raw: nullableString,
  whatsapp_live_date_raw: nullableString,
  einvoice_po_rcvd_date_raw: nullableString,
  einvoice_lhdn_submit_date_raw: nullableString,
  kiosk_po_date_raw: nullableString,
  billing_start_date: nullableString,
  billing_frequency: nullableString,
  quantity_raw: nullableString,
  unit_price: nullableString,
  renewal_rate_raw: nullableString,
  discounts: nullableString,
  tax_treatment: nullableString,
  currency: nullableString,
  monthly_value: nullableString,
  annual_value: nullableString,
  total_value: nullableString,
  cancellation_effective_date: nullableString,
  invoice_no: nullableString,
  source_record_url: nullOnly,
  created_at: nullableString,
  updated_at: nullableString
});

export const dealSchema = z.looseObject({
  deal_id: z.string(),
  pipeline_id: z.number().int(),
  customer_id: z.string(),
  record_id: z.number().int(),
  acct_no: nullableString,
  customer_name: nullableString,
  legal_name: nullableString,
  group_name: nullableString,
  product: nullableString,
  product_type: nullableString,
  owner_id: nullableString,
  current_stage: z.string(),
  stage_history: nullOnly,
  stage_updated_at: nullableString,
  expected_close_date: nullableString,
  actual_close_date: nullableString,
  won_lost_reason: nullableString,
  amount_expected: nullableString,
  amount_contracted: nullableString,
  currency: nullableString,
  amount_type: nullableString,
  source_renewal_status: nullableString,
  renewal_rate_raw: nullableString,
  source_record_url: nullOnly,
  created_at: nullableString,
  updated_at: nullableString
});

const milestoneSchema = z.looseObject({
  milestone_id: z.string(),
  name: z.string(),
  status: nullableString,
  required_count: nullableInt,
  completed_count: nullableInt,
  target_start_date: nullableString,
  target_end_date: nullableString,
  actual_completion_date: nullableString
});

export const implementationSchema = z.looseObject({
  implementation_id: z.string(),
  service_id: z.number().int(),
  customer_id: z.string(),
  contract_id: z.string(),
  deal_id: nullableString,
  owner_id: nullableString,
  acct_no: nullableString,
  clinic_name: nullableString,
  service_type: nullableString,
  status: nullableString,
  total_required: nullableInt,
  completed_count: nullableInt,
  milestones: z.array(milestoneSchema),
  service_start_date: nullableString,
  service_end_date: nullableString,
  target_go_live_date: nullableString,
  actual_go_live_date: nullableString,
  acceptance_status: nullableString,
  acceptance_evidence_ref: nullableString,
  last_updated_date_raw: nullableString,
  created_at: nullableString,
  updated_at: nullableString,
  source_record_url: nullOnly
});

export const changeSchema = z.looseObject({
  change_id: z.string(),
  event_id: z.number().int(),
  record_id: nullableInt,
  customer_id: nullableString,
  object_type: z.string(),
  action: z.string(),
  changed_at: nullableString,
  changed_fields: z.array(z.string()),
  history_scope: z.string(),
  source_payloads_excluded: z.boolean()
});

export const mappingRowSchema = z.looseObject({
  customer_id: z.string(),
  record_id: z.number().int(),
  acct_no: nullableString,
  customer_name: nullableString,
  legal_name: nullableString,
  entity_id: nullableString,
  group_name: nullableString,
  state: nullableString,
  xero_contact_id: nullableString,
  xero_tenant_id: nullableString,
  mapping_status: z.string(),
  effective_from: nullableString,
  effective_to: nullableString,
  evidence_reference: nullableString,
  confirmed_by: nullableString,
  confirmed_at: nullableString,
  notes: nullableString
});

export const filtersAppliedSchema = z.looseObject({
  limit: z.number().int(),
  after_record_id: nullableInt.optional(),
  after_pipeline_id: nullableInt.optional(),
  after_service_id: nullableInt.optional(),
  after_event_id: nullableInt.optional()
});

const warningList = z.array(z.string());
const getFiltersAppliedSchema = z.looseObject({});

function listEnvelope(recordSchema) {
  return z.looseObject({
    schema_version: z.string(),
    request_id: z.string(),
    retrieved_at: z.string(),
    source_as_of: nullableString,
    filters_applied: filtersAppliedSchema,
    total_count: z.number().int().nonnegative(),
    total_count_scope: z.string(),
    records: z.array(recordSchema),
    has_more: z.boolean(),
    next_cursor: nullableString,
    truncated: z.boolean(),
    warnings: warningList
  });
}

export const customerListSchema = listEnvelope(customerSchema);
export const contractListSchema = listEnvelope(contractSchema);
export const dealListSchema = listEnvelope(dealSchema);
export const implementationListSchema = listEnvelope(implementationSchema);
export const changeListSchema = listEnvelope(changeSchema);

export const mappingListSchema = listEnvelope(mappingRowSchema).extend({
  template_version: z.string(),
  template_columns: z.array(z.string())
});

export const customerGetSchema = z.looseObject({
  schema_version: z.string(),
  request_id: z.string(),
  retrieved_at: z.string(),
  source_as_of: nullableString,
  filters_applied: getFiltersAppliedSchema,
  customer: customerSchema,
  warnings: warningList
});

export const contractGetSchema = z.looseObject({
  schema_version: z.string(),
  request_id: z.string(),
  retrieved_at: z.string(),
  source_as_of: nullableString,
  filters_applied: getFiltersAppliedSchema,
  contract: contractSchema,
  warnings: warningList
});

export const dealGetSchema = z.looseObject({
  schema_version: z.string(),
  request_id: z.string(),
  retrieved_at: z.string(),
  source_as_of: nullableString,
  filters_applied: getFiltersAppliedSchema,
  deal: dealSchema,
  warnings: warningList
});

export const implementationGetSchema = z.looseObject({
  schema_version: z.string(),
  request_id: z.string(),
  retrieved_at: z.string(),
  source_as_of: nullableString,
  filters_applied: getFiltersAppliedSchema,
  implementation: implementationSchema,
  warnings: warningList
});

export const healthSchema = z.looseObject({
  schema_version: z.string(),
  connector_version: z.string(),
  request_id: z.string(),
  checked_at: z.string(),
  status: z.enum(['ok', 'degraded']),
  mode: z.string(),
  scope: z.string(),
  source_reachable: z.boolean(),
  read_only_verified: z.boolean(),
  source_as_of: nullableString,
  latency_ms: z.number().nonnegative(),
  error_code: nullableString,
  warnings: warningList
});

const statusSourceSchema = z.looseObject({
  reachable: z.boolean(),
  read_only_verified: z.boolean(),
  source_as_of: nullableString,
  error_code: nullableString
});

const fieldDefinitionSchema = z.looseObject({
  field: z.string(),
  type: z.string(),
  nullable: z.boolean(),
  source: z.string(),
  description: z.string()
});

const toolCapabilitySchema = z.looseObject({
  tool: z.string(),
  kind: z.enum(['metadata', 'health', 'list', 'get']),
  read_only: z.boolean(),
  paginated: z.boolean(),
  supports_date_filter: z.boolean(),
  supports_updated_since: z.boolean(),
  filters: z.array(z.string()),
  returns: z.string()
});

export const metadataSchema = z.looseObject({
  schema_version: z.string(),
  connector_version: z.string(),
  connector_name: z.string(),
  approved_entity: z.string(),
  source_as_of: nullableString,
  source: z.looseObject({}),
  source_timezone: z.string(),
  timezone_filter_note: z.string(),
  available_history: z.looseObject({}),
  freshness: z.looseObject({}),
  source_status: statusSourceSchema,
  supported_filters: z.record(z.string(), z.array(z.string())),
  tool_capabilities: z.array(toolCapabilitySchema),
  field_definitions: z.record(z.string(), z.array(fieldDefinitionSchema)),
  monetary_semantics: z.looseObject({}),
  status_semantics: z.looseObject({}),
  pagination: z.looseObject({}),
  snapshot: z.looseObject({}),
  xero_mapping: z.looseObject({}),
  security: z.looseObject({}),
  warnings: warningList
});
