import { APPROVED_CHANGED_FIELDS } from './constants.js';

export function optionalText(value) {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  return s.length ? s : null;
}

export function toIsoOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function intOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isInteger(n) ? n : null;
}

export function deriveIsArchived(status) {
  const s = optionalText(status);
  if (s === null) return null;
  return s.toLowerCase() === 'archived';
}

export function deriveDealId(dealPipelineId) {
  if (dealPipelineId === null || dealPipelineId === undefined) return null;
  const n = Number(dealPipelineId);
  return Number.isInteger(n) && n > 0 ? `deal:${n}` : null;
}

export function mapCustomerRow(row) {
  const recordId = Number(row.record_id);
  const customerStatus = optionalText(row.customer_status);
  return {
    customer_id: `contact:${recordId}`,
    record_id: recordId,
    acct_no: optionalText(row.acct_no),
    customer_name: optionalText(row.customer_name),
    legal_name: optionalText(row.legal_name),
    entity_id: optionalText(row.entity_id),
    certificate_no: optionalText(row.certificate_no),
    group_name: optionalText(row.group_name),
    state: optionalText(row.state),
    customer_type: optionalText(row.customer_type),
    product: optionalText(row.product),
    product_type: optionalText(row.product_type),
    dealer_case: optionalText(row.dealer_case),
    customer_status: customerStatus,
    renewal_status: optionalText(row.renewal_status),
    status_renewal: optionalText(row.status_renewal),
    is_archived: deriveIsArchived(customerStatus),
    is_deleted: false,
    parent_billing_customer_id: null,
    xero_contact_id: null,
    xero_mapping_status: 'no_mapping_source',
    source_record_url: null,
    created_at: toIsoOrNull(row.source_created_at),
    updated_at: toIsoOrNull(row.source_updated_at)
  };
}

export function mapContractRow(row, dealPipelineId = null) {
  const recordId = Number(row.record_id);
  const product = optionalText(row.product);
  const productType = optionalText(row.product_type);
  const dealerCase = optionalText(row.dealer_case);
  const quantityRaw = optionalText(row.quantity_raw);
  const hasLineItem = Boolean(product || productType || dealerCase || quantityRaw);
  return {
    contract_id: `contract:contact:${recordId}`,
    customer_id: `contact:${recordId}`,
    deal_id: deriveDealId(dealPipelineId),
    record_id: recordId,
    acct_no: optionalText(row.acct_no),
    customer_name: optionalText(row.customer_name),
    legal_name: optionalText(row.legal_name),
    entity_id: optionalText(row.entity_id),
    certificate_no: optionalText(row.certificate_no),
    group_name: optionalText(row.group_name),
    product,
    product_type: productType,
    dealer_case: dealerCase,
    product_line_items: hasLineItem
      ? [{ product, product_type: productType, dealer_case: dealerCase, quantity_raw: quantityRaw }]
      : [],
    version: null,
    amendment_refs: [],
    customer_status: optionalText(row.customer_status),
    renewal_status: optionalText(row.renewal_status),
    status_renewal: optionalText(row.status_renewal),
    e_invoice_status: optionalText(row.e_invoice_status),
    sst_status: optionalText(row.sst_status),
    mobile_apps_status: optionalText(row.mobile_apps_status),
    inventory_portal_status: optionalText(row.inventory_portal_status),
    whatsapp_status: optionalText(row.whatsapp_status),
    is_archived: deriveIsArchived(row.customer_status),
    mtn_start_date_raw: optionalText(row.mtn_start_date_raw),
    mtn_end_date_raw: optionalText(row.mtn_end_date_raw),
    mtn_renew_date_raw: optionalText(row.mtn_renew_date_raw),
    mtn_paid_date_raw: optionalText(row.mtn_paid_date_raw),
    hybrid_end_date_raw: optionalText(row.hybrid_end_date_raw),
    cloud_start_date_raw: optionalText(row.cloud_start_date_raw),
    cloud_end_date_raw: optionalText(row.cloud_end_date_raw),
    cloud_termination_date_raw: optionalText(row.cloud_termination_date_raw),
    cms_install_live_date_raw: optionalText(row.cms_install_live_date_raw),
    hyb_live_date_raw: optionalText(row.hyb_live_date_raw),
    wspp_live_date_raw: optionalText(row.wspp_live_date_raw),
    mobile_apps_live_date_raw: optionalText(row.mobile_apps_live_date_raw),
    inventory_portal_live_date_raw: optionalText(row.inventory_portal_live_date_raw),
    whatsapp_live_date_raw: optionalText(row.whatsapp_live_date_raw),
    einvoice_po_rcvd_date_raw: optionalText(row.einvoice_po_rcvd_date_raw),
    einvoice_lhdn_submit_date_raw: optionalText(row.einvoice_lhdn_submit_date_raw),
    kiosk_po_date_raw: optionalText(row.kiosk_po_date_raw),
    billing_start_date: null,
    billing_frequency: null,
    quantity_raw: quantityRaw,
    unit_price: null,
    renewal_rate_raw: optionalText(row.renewal_rate_raw),
    discounts: null,
    tax_treatment: null,
    currency: null,
    monthly_value: null,
    annual_value: null,
    total_value: null,
    cancellation_effective_date: null,
    invoice_no: optionalText(row.invoice_no),
    source_record_url: null,
    created_at: toIsoOrNull(row.source_created_at),
    updated_at: toIsoOrNull(row.source_updated_at)
  };
}

export function mapDealRow(row) {
  const pipelineId = Number(row.pipeline_id);
  const contactId = Number(row.contact_id);
  const stageUpdatedAt = toIsoOrNull(row.stage_updated_at);
  return {
    deal_id: `deal:${pipelineId}`,
    pipeline_id: pipelineId,
    customer_id: `contact:${contactId}`,
    record_id: contactId,
    acct_no: optionalText(row.acct_no),
    customer_name: optionalText(row.customer_name),
    legal_name: optionalText(row.legal_name),
    group_name: optionalText(row.group_name),
    product: optionalText(row.product),
    product_type: optionalText(row.product_type),
    owner_id: null,
    current_stage: optionalText(row.current_stage) ?? 'Lead',
    stage_history: null,
    stage_updated_at: stageUpdatedAt,
    expected_close_date: null,
    actual_close_date: null,
    won_lost_reason: null,
    amount_expected: null,
    amount_contracted: null,
    currency: null,
    amount_type: null,
    source_renewal_status: optionalText(row.source_renewal_status),
    renewal_rate_raw: optionalText(row.renewal_rate_raw),
    source_record_url: null,
    created_at: null,
    updated_at: stageUpdatedAt
  };
}

export function mapImplementationRow(row, dealPipelineId = null) {
  const serviceId = Number(row.service_id);
  const contactId = Number(row.contact_id);
  const total = intOrNull(row.total_mtn_required);
  const completed = intOrNull(row.mtn_completed_count);
  const status = optionalText(row.status);
  const startDate = optionalText(row.service_start_date);
  const endDate = optionalText(row.service_end_date);
  return {
    implementation_id: `mtn-service:${serviceId}`,
    service_id: serviceId,
    customer_id: `contact:${contactId}`,
    contract_id: `contract:contact:${contactId}`,
    deal_id: deriveDealId(dealPipelineId),
    owner_id: null,
    acct_no: optionalText(row.acct_no),
    clinic_name: optionalText(row.clinic_name),
    service_type: optionalText(row.service_type),
    status,
    total_required: total,
    completed_count: completed,
    milestones: [
      {
        milestone_id: 'mtn-service-visits',
        name: 'MTN service visits',
        status,
        required_count: total,
        completed_count: completed,
        target_start_date: startDate,
        target_end_date: endDate,
        actual_completion_date: null
      }
    ],
    service_start_date: startDate,
    service_end_date: endDate,
    target_go_live_date: null,
    actual_go_live_date: null,
    acceptance_status: null,
    acceptance_evidence_ref: null,
    last_updated_date_raw: optionalText(row.last_updated_date_raw),
    created_at: toIsoOrNull(row.created_at),
    updated_at: toIsoOrNull(row.updated_at),
    source_record_url: null
  };
}

export function mapChangeRow(row) {
  const eventId = Number(row.event_id);
  const recordId = intOrNull(row.record_id);
  const rawFields = Array.isArray(row.changed_fields) ? row.changed_fields : [];
  const changedFields = [...new Set(rawFields.filter((f) => typeof f === 'string' && APPROVED_CHANGED_FIELDS.includes(f)))].sort();
  return {
    change_id: `change:${eventId}`,
    event_id: eventId,
    record_id: recordId,
    customer_id: recordId !== null ? `contact:${recordId}` : null,
    object_type: 'customer',
    action: optionalText(row.action) ?? 'UNKNOWN',
    changed_at: toIsoOrNull(row.occurred_at),
    changed_fields: changedFields,
    history_scope: 'audit_metadata_only',
    source_payloads_excluded: true
  };
}

export function mapMappingRow(customerRecord) {
  return {
    customer_id: customerRecord.customer_id,
    record_id: customerRecord.record_id,
    acct_no: customerRecord.acct_no,
    customer_name: customerRecord.customer_name,
    legal_name: customerRecord.legal_name,
    entity_id: customerRecord.entity_id,
    group_name: customerRecord.group_name,
    state: customerRecord.state,
    xero_contact_id: null,
    xero_tenant_id: null,
    mapping_status: 'unmatched',
    effective_from: null,
    effective_to: null,
    evidence_reference: null,
    confirmed_by: null,
    confirmed_at: null,
    notes: null
  };
}
