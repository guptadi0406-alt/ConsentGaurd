import type { SeedOrder } from '../types';

export interface ApiEnvelope<T> {
  success: boolean;
  data: T;
  message: string;
  meta?: { page: number; limit: number; total: number };
  error?: { code: string; message: string; details?: unknown };
}

export interface ApiResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  meta?: { page: number; limit: number; total: number };
  message: string;
  error: string | null;
  errorCode: string | null;
  latencyMs: number;
  headers: Record<string, string>;
  endpoint: string;
}

export interface HealthData {
  status: string;
  database: string;
  foreign_keys_enabled: boolean;
  tables_count: number;
  scheduler_enabled: boolean;
  api_key_enabled: boolean;
}

export interface BackendCustomerItem {
  id: string;
  name: string;
  email: string;
  phone: string;
  city: string;
  pincode: string;
  age: number | null;
  is_minor: boolean;
  created_at: string;
}

export interface BackendConsentItem {
  id: number | null;
  user_id: string;
  purpose: 'order_fulfilment' | 'customer_support' | 'marketing' | 'analytics' | 'third_party_sharing';
  label: string;
  description: string;
  lawful_basis: string;
  data_fields: string[];
  status: 'granted' | 'withdrawn' | 'pending';
  granted_at: string | null;
  withdrawn_at: string | null;
  consent_version: string;
  source: string;
  updated_at: string | null;
}

export interface BackendConsentResponse {
  user_id: string;
  is_minor: boolean;
  consents: BackendConsentItem[];
}

export interface BackendConsentEvent {
  id: number;
  consent_id: number | null;
  user_id: string;
  purpose: string;
  event_type: string;
  previous_status: string | null;
  new_status: string;
  actor: string;
  reason: string | null;
  consent_version: string;
  created_at: string;
}

export interface BackendConsentSummary {
  total_users: number;
  recorded_consents: number;
  granted: number;
  withdrawn: number;
  pending: number;
  total_events: number;
  marketing_list_rows: number;
  by_purpose: Record<string, { granted: number; withdrawn: number; pending: number }>;
}

export interface BackendDiscoveryStoreSummary {
  storage_type: string;
  storage_location: string;
  records_matched: number;
  fields: string[];
  purpose: string;
  erasure_capability: string;
  sample_refs: string[];
}

export interface BackendDiscoveryFinding {
  id?: number;
  user_id: string;
  data_field: string;
  storage_type: string;
  storage_location: string;
  record_ref: string;
  processing_purpose: string;
  retention_period: string;
  erasure_capability: string;
  last_scanned_at: string;
  verification_status: string;
  match_method: string;
}

export interface MiddlewareTraceStep {
  stage: string;
  decision: string;
  status: 'ok' | 'blocked' | 'alert';
  ms: number;
}

export interface MiddlewareTrace {
  endpoint: string;
  actor: string;
  role: string;
  http_status: number;
  total_ms: number;
  steps: MiddlewareTraceStep[];
  incidents: string[];
}

export function parseMiddlewareTrace(headers: Record<string, string>): MiddlewareTrace | null {
  const raw = headers['x-consentguard-trace'];
  if (!raw) return null;
  try {
    return JSON.parse(raw) as MiddlewareTrace;
  } catch {
    return null;
  }
}

export interface BackendConsentFairnessAudit {
  score_passed: number;
  score_total: number;
  purposes_count: number;
  minor_accounts_protected: number;
  marketing_blocked_403: number;
  marketing_allowed_200: number;
  audit_chain_valid: boolean;
  checks: { id: string; label: string; status: 'PASS' | 'INFO'; evidence: string }[];
}

export interface BackendCollisionShield {
  match_policy: string;
  same_name_count: number;
  same_address_count: number;
  global_duplicate_names: number;
  global_duplicate_addresses: number;
  phone_variants_checked: string[];
  false_positives_avoided_note: string;
}

export interface BackendDiscoveryResult {
  user_id: string;
  user_exists?: boolean;
  scanned_at?: string;
  last_scanned_at?: string;
  storage_layers_matched: number;
  total_records_matched: number;
  total_field_findings: number;
  storage_summary: BackendDiscoveryStoreSummary[];
  findings: BackendDiscoveryFinding[];
  collision_shield?: BackendCollisionShield;
}

export interface BackendLineageNode {
  id: string;
  kind: 'subject' | 'service' | 'storage';
  label: string;
  records: number;
  storage_type?: string;
  fields?: string[];
  purpose?: string;
  retention_period?: string;
  erasure_capability?: string;
  last_scanned_at?: string;
  verification_status?: string;
}

export interface BackendLineageEdge {
  source: string;
  target: string;
  relation: string;
}

export interface BackendLineageResult {
  user_id: string;
  total_lineage_rows: number;
  storage_nodes_count: number;
  graph: { nodes: BackendLineageNode[]; edges: BackendLineageEdge[] };
  records: BackendDiscoveryFinding[];
}

export interface BackendErasureTask {
  id: number;
  request_id: string;
  storage_type: string;
  storage_location: string;
  record_ref: string;
  action: string;
  status: 'PENDING' | 'COMPLETED' | 'SKIPPED_NOT_FOUND' | 'MANUAL_REVIEW' | 'FAILED';
  records_matched: number;
  records_deleted: number;
  records_anonymised: number;
  attempts: number;
  error_message: string | null;
  executed_at: string | null;
  verified_at: string | null;
  detail: Record<string, unknown> | null;
}

export interface BackendErasureDiffItem {
  storage_type: string;
  label: string;
  action: string;
  before: string;
  after: string;
  status: string;
  preserved_note: string;
}

export interface BackendErasureDiff {
  captured_at: string | null;
  other_customers: {
    total_other_users: number;
    users_untouched_count: number;
    orders_untouched_count: number;
    tickets_untouched_count: number;
    marketing_untouched_count: number;
    checksum_before: string;
    checksum_after: string;
    untouched: boolean;
  };
  items: BackendErasureDiffItem[];
}

export interface BackendErasureRequest {
  id: string;
  user_id: string;
  status: 'REQUESTED' | 'PLANNED' | 'EXECUTING' | 'COMPLETED' | 'PARTIAL_MANUAL_REVIEW' | 'FAILED';
  reason: string | null;
  requested_by: string;
  requested_at: string;
  updated_at: string;
  completed_at: string | null;
  has_demo_snapshot?: boolean;
  summary: {
    records_deleted: number;
    records_anonymised: number;
    tasks_completed: number;
    tasks_manual_review: number;
    tasks_failed: number;
    tasks_skipped: number;
  } | null;
  verification: {
    verification_status: string;
    verified_at: string;
    mutable_residuals: BackendDiscoveryStoreSummary[];
    backup_residuals_manual_review: BackendDiscoveryStoreSummary[];
    external_services_note: string;
    diff?: BackendErasureDiff;
  } | null;
  tasks?: BackendErasureTask[];
}

export interface BackendRetentionPolicy {
  id: string;
  name: string;
  data_category: string;
  storage_type: string;
  storage_location: string;
  retention_days: number;
  advance_notice_days: number;
  action: 'DELETE' | 'ANONYMISE' | 'ARCHIVE_REVIEW' | 'MANUAL_REVIEW';
  active: boolean;
  last_run_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface BackendRetentionExpiring {
  as_of: string;
  policies_checked: number;
  total_expired_records: number;
  total_upcoming_records: number;
  items: {
    policy_id: string;
    policy_name: string;
    storage_type: string;
    storage_location: string;
    retention_days: number;
    advance_notice_days: number;
    action: string;
    expired_cutoff: string;
    notice_cutoff: string;
    expired_records: number;
    upcoming_notice_records: number;
  }[];
}

export interface BackendRetentionEvent {
  id: number;
  policy_id: string;
  event_type: string;
  target_ref: string | null;
  records_affected: number;
  status: string;
  notification_state: string;
  detail: Record<string, unknown> | null;
  created_at: string;
}

export interface BackendBreachRule {
  rule_id: string;
  name: string;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  threshold: string;
  description: string;
}

export interface BackendAccessEvent {
  id: string;
  actor_id: string;
  role: string;
  action: string;
  resource: string;
  table_name: string | null;
  records_accessed: number;
  affected_customers_count: number;
  customer_ids_sample: string[];
  exposed_fields: string[];
  purpose: string;
  outcome: string;
  http_status: number;
  ip_address: string;
  created_at: string;
}

export interface BackendBreachSummary {
  total_access_events: number;
  total_incidents: number;
  by_severity: Record<string, number>;
  distinct_affected_customers: number;
  rules: BackendBreachRule[];
}

export interface BackendIncident {
  id: string;
  access_event_id: string | null;
  rule_id: string;
  rule_name: string;
  reason: string;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  actor_id: string;
  status: 'DETECTED' | 'INVESTIGATING' | 'SCOPED' | 'CONTAINED' | 'RESOLVED';
  exposed_fields: string[];
  affected_count: number;
  evidence: {
    access_event_id?: string;
    matched_rules?: { rule_id: string; rule_name: string; severity: string; reason: string }[];
    resource?: string;
    table_name?: string;
    records_accessed?: number;
    purpose?: string | null;
    outcome?: string;
  };
  detected_at: string;
  updated_at: string;
  resolved_at: string | null;
}

export interface BackendAffectedCustomer {
  user_id: string;
  name: string;
  city: string;
  exposure_details: Record<string, unknown>;
}

export interface BackendIncidentReports {
  label: string;
  incident_id: string;
  generated_at: string;
  delivery_status: string;
  customer_notification_draft: {
    subject: string;
    what_happened: string;
    information_involved: string[];
    investigation_complete: boolean;
    status: string;
    action_taken: string;
    text: string;
  };
  customer_notification_draft_hi?: {
    language: 'hi';
    label: string;
    subject: string;
    what_happened: string;
    information_involved: string[];
    investigation_complete: boolean;
    status: string;
    action_taken: string;
    text: string;
  };
  regulator_report_draft: {
    incident_summary: string;
    detection_method: string[];
    timeline: { detected_at: string; updated_at: string; resolved_at: string | null };
    affected_individuals_count: number;
    data_categories_exposed: string[];
    actor_id: string;
    investigation_status: string;
    remaining_uncertainties: string[];
    text: string;
  };
}

export interface BackendAuditEvent {
  seq: number;
  event_id: string;
  event_type: string;
  actor: string;
  timestamp: string;
  payload: Record<string, unknown>;
  prev_hash: string;
  curr_hash: string;
}

export interface BackendAuditSummary {
  total_events: number;
  events_by_type: Record<string, number>;
  latest_event: { event_id: string; event_type: string; timestamp: string; curr_hash: string } | null;
  integrity_valid: boolean;
  checked_events: number;
  broken_at_event_id: string | null;
  tamper_simulation_active?: boolean;
  tampered_seq?: number | null;
  tampered_event_id?: string | null;
  note: string;
}

export interface BackendAuditVerify {
  valid: boolean;
  checked_events: number;
  broken_at_seq: number | null;
  broken_at_event_id: string | null;
  failure_reason: string | null;
  head_hash: string;
  verified_at: string;
  limitation: string;
}

export interface BackendDashboardOverview {
  total_customers: number;
  minors_count: number;
  active_consents: number;
  withdrawn_consents: number;
  pending_consents: number;
  pending_erasure_requests: number;
  completed_erasures: number;
  partial_manual_review_erasures: number;
  failed_erasures: number;
  security_incidents: number;
  incidents_by_severity: Record<string, number>;
  affected_customers: number;
  audit_events_total: number;
  audit_integrity_valid: boolean;
  storage_stores_count: number;
}

export interface BackendStorageStats {
  scanned_users: number;
  stores: { storage_type: string; location: string; records: number; files?: number }[];
}

export interface SeedApiUserResponse {
  id?: string;
  name?: string;
  email?: string;
  phone?: string;
  dob?: string;
  city?: string;
  pincode?: string;
  address?: string;
  created_at?: string;
}

export interface MarketingSendResult {
  sent_to: string;
  message: string;
}

function headersToObj(h: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  h.forEach((v, k) => {
    out[k.toLowerCase()] = v;
  });
  return out;
}

function authHeaders(): Record<string, string> {
  const key = import.meta.env.VITE_CONSENTGUARD_API_KEY;
  return key ? { 'X-API-Key': key } : {};
}

async function rawFetch<T>(url: string, init?: RequestInit): Promise<ApiResult<T>> {
  const start = performance.now();
  try {
    const res = await fetch(url, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...authHeaders(),
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
      },
    });
    const latencyMs = Math.round(performance.now() - start);
    const headers = headersToObj(res.headers);
    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    if (!res.ok) {
      const errObj = parsed as Partial<ApiEnvelope<T>> | null;
      const message = errObj?.error?.message || errObj?.message || `HTTP ${res.status} (${url})`;
      return {
        ok: false,
        status: res.status,
        data: (errObj?.data as T) ?? null,
        message,
        error: message,
        errorCode: errObj?.error?.code ?? null,
        latencyMs,
        headers,
        endpoint: url,
      };
    }
    return {
      ok: true,
      status: res.status,
      data: parsed as T,
      message: 'OK',
      error: null,
      errorCode: null,
      latencyMs,
      headers,
      endpoint: url,
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - start);
    const msg =
      err instanceof Error
        ? `${err.message} — ensure python3 -m backend.app is running on port 8000`
        : 'Backend unreachable on port 8000';
    return {
      ok: false,
      status: 0,
      data: null,
      message: msg,
      error: msg,
      errorCode: 'NETWORK_ERROR',
      latencyMs,
      headers: {},
      endpoint: url,
    };
  }
}

async function apiFetch<T>(url: string, init?: RequestInit): Promise<ApiResult<T>> {
  const start = performance.now();
  try {
    const res = await fetch(url, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...authHeaders(),
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
      },
    });
    const latencyMs = Math.round(performance.now() - start);
    const headers = headersToObj(res.headers);
    const text = await res.text();
    let parsed: ApiEnvelope<T> | null = null;
    try {
      parsed = text ? (JSON.parse(text) as ApiEnvelope<T>) : null;
    } catch {
      parsed = null;
    }
    if (!res.ok) {
      const msg = parsed?.error?.message || parsed?.message || `HTTP ${res.status} (${url})`;
      return {
        ok: false,
        status: res.status,
        data: (parsed?.data as T) ?? null,
        meta: parsed?.meta,
        message: msg,
        error: msg,
        errorCode: parsed?.error?.code ?? null,
        latencyMs,
        headers,
        endpoint: url,
      };
    }
    return {
      ok: true,
      status: res.status,
      data: parsed ? parsed.data : null,
      meta: parsed?.meta,
      message: parsed?.message ?? 'OK',
      error: null,
      errorCode: null,
      latencyMs,
      headers,
      endpoint: url,
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - start);
    const msg =
      err instanceof Error
        ? `${err.message} — ensure python3 -m backend.app is running on port 8000`
        : 'Backend unreachable on port 8000';
    return {
      ok: false,
      status: 0,
      data: null,
      message: msg,
      error: msg,
      errorCode: 'NETWORK_ERROR',
      latencyMs,
      headers: {},
      endpoint: url,
    };
  }
}

/* ---------------- Health & original seed endpoints ---------------- */
export const fetchHealth = () => apiFetch<HealthData>('/api/privacy/health');
export const probeSeedBackend = () => rawFetch<SeedOrder[]>('/api/orders/user_402');
export const fetchLiveUser = (userId: string) =>
  rawFetch<SeedApiUserResponse>(`/api/users/${encodeURIComponent(userId)}`, {
    headers: { 'X-Actor-Id': 'dpo_ui', 'X-Actor-Role': 'dpo', 'X-Purpose': 'customer_support' },
  });
export const fetchLiveOrders = (userId: string) =>
  rawFetch<SeedOrder[]>(`/api/orders/${encodeURIComponent(userId)}`);
export const triggerSeedBulkExport = (table: 'users' | 'orders' | 'tickets' = 'users') =>
  rawFetch<Record<string, unknown>[]>(`/api/admin/export?table=${table}`, {
    headers: { 'X-Actor-Id': 'staff_9', 'X-Actor-Role': 'staff' },
  });
export const sendSeedMarketingSms = (userId: string) =>
  rawFetch<MarketingSendResult>(`/api/marketing/send/${encodeURIComponent(userId)}`, {
    method: 'POST',
    headers: { 'X-Actor-Id': 'marketing_ui', 'X-Actor-Role': 'service', 'X-Purpose': 'marketing' },
  });

/* ---------------- Customers ---------------- */
export const fetchCustomers = (params: { search?: string; minor?: boolean; mask?: boolean; page?: number; limit?: number } = {}) => {
  const sp = new URLSearchParams();
  if (params.search) sp.set('search', params.search);
  if (params.minor) sp.set('minor', 'true');
  sp.set('mask', params.mask === false ? 'false' : 'true');
  sp.set('page', String(params.page ?? 1));
  sp.set('limit', String(params.limit ?? 20));
  return apiFetch<BackendCustomerItem[]>(`/api/privacy/customers?${sp.toString()}`);
};

/* ---------------- Consent ---------------- */
export const fetchUserConsent = (userId: string) =>
  apiFetch<BackendConsentResponse>(`/api/privacy/consent/${encodeURIComponent(userId)}`);
export const grantConsentApi = (body: {
  user_id: string;
  purpose: string;
  reason?: string;
  parental_consent_verified?: boolean;
}) =>
  apiFetch<BackendConsentItem>('/api/privacy/consent/grant', {
    method: 'POST',
    headers: { 'X-Actor-Id': body.user_id },
    body: JSON.stringify(body),
  });
export const withdrawConsentApi = (body: { user_id: string; purpose: string; reason?: string }) =>
  apiFetch<BackendConsentItem>('/api/privacy/consent/withdraw', {
    method: 'POST',
    headers: { 'X-Actor-Id': body.user_id },
    body: JSON.stringify(body),
  });
export const fetchConsentHistory = (userId: string, purpose?: string) => {
  const q = purpose ? `?purpose=${encodeURIComponent(purpose)}` : '';
  return apiFetch<{ user_id: string; events: BackendConsentEvent[]; total: number }>(
    `/api/privacy/consent/history/${encodeURIComponent(userId)}${q}`
  );
};
export const fetchConsentSummary = () => apiFetch<BackendConsentSummary>('/api/privacy/consent/summary');
export const fetchConsentFairnessAudit = () =>
  apiFetch<BackendConsentFairnessAudit>('/api/privacy/consent/fairness-audit');

/* ---------------- Discovery & Lineage ---------------- */
export const scanUserDiscovery = (userId: string) =>
  apiFetch<BackendDiscoveryResult>(`/api/privacy/discovery/scan/${encodeURIComponent(userId)}`, {
    method: 'POST',
    headers: { 'X-Actor-Id': 'dpo_ui' },
  });
export const fetchUserDiscovery = (userId: string) =>
  apiFetch<BackendDiscoveryResult>(`/api/privacy/discovery/${encodeURIComponent(userId)}`);
export const fetchDiscoverySummary = () => apiFetch<BackendStorageStats>('/api/privacy/discovery/summary');

export const fetchUserLineage = (userId: string) =>
  apiFetch<BackendLineageResult>(`/api/privacy/lineage/${encodeURIComponent(userId)}`);
export const fetchLineageSummary = () =>
  apiFetch<Record<string, unknown>>('/api/privacy/lineage/summary');
export const refreshUserLineage = (userId: string) =>
  apiFetch<BackendLineageResult>(`/api/privacy/lineage/refresh/${encodeURIComponent(userId)}`, {
    method: 'POST',
    headers: { 'X-Actor-Id': 'dpo_ui' },
  });

/* ---------------- Erasure & Certificates ---------------- */
export const createErasureRequest = (userId: string, reason: string) =>
  apiFetch<BackendErasureRequest>('/api/privacy/erasure/request', {
    method: 'POST',
    headers: { 'X-Actor-Id': 'dpo_ui' },
    body: JSON.stringify({ user_id: userId, reason }),
  });
export const fetchErasureRequests = (params: { status?: string; user_id?: string } = {}) => {
  const sp = new URLSearchParams();
  if (params.status) sp.set('status', params.status);
  if (params.user_id) sp.set('user_id', params.user_id);
  const q = sp.toString() ? `?${sp.toString()}` : '';
  return apiFetch<BackendErasureRequest[]>(`/api/privacy/erasure/requests${q}`);
};
export const fetchErasureDetail = (requestId: string) =>
  apiFetch<BackendErasureRequest>(`/api/privacy/erasure/${encodeURIComponent(requestId)}`);
export const executeErasureRequest = (requestId: string) =>
  apiFetch<BackendErasureRequest>(`/api/privacy/erasure/${encodeURIComponent(requestId)}/execute`, {
    method: 'POST',
    headers: { 'X-Actor-Id': 'dpo_ui' },
  });
export const restoreErasureDemo = (requestId: string) =>
  apiFetch<BackendErasureRequest>(`/api/privacy/erasure/${encodeURIComponent(requestId)}/restore-demo`, {
    method: 'POST',
    headers: { 'X-Actor-Id': 'dpo_ui' },
  });
export const erasureCertificatePdfUrl = (requestId: string) =>
  `/api/privacy/erasure/certificate/${encodeURIComponent(requestId)}`;
export const fetchErasureCertificateMeta = (requestId: string) =>
  apiFetch<Record<string, unknown>>(`/api/privacy/erasure/certificate/${encodeURIComponent(requestId)}?format=json`);

/* ---------------- Retention ---------------- */
export const fetchRetentionPolicies = () =>
  apiFetch<BackendRetentionPolicy[]>('/api/privacy/retention/policies');
export const createRetentionPolicy = (body: {
  name: string;
  data_category: string;
  storage_type: string;
  storage_location: string;
  retention_days: number;
  advance_notice_days: number;
  action: string;
}) =>
  apiFetch<BackendRetentionPolicy>('/api/privacy/retention/policies', {
    method: 'POST',
    headers: { 'X-Actor-Id': 'dpo_ui' },
    body: JSON.stringify(body),
  });
export const deleteRetentionPolicy = (policyId: string) =>
  apiFetch<{ deleted: boolean; policy_id: string }>(
    `/api/privacy/retention/policies/${encodeURIComponent(policyId)}`,
    { method: 'DELETE', headers: { 'X-Actor-Id': 'dpo_ui' } }
  );
export const updateRetentionPolicy = (
  policyId: string,
  body: Partial<{
    name: string;
    data_category: string;
    storage_type: string;
    storage_location: string;
    retention_days: number;
    advance_notice_days: number;
    action: string;
    active: boolean;
  }>
) =>
  apiFetch<BackendRetentionPolicy>(
    `/api/privacy/retention/policies/${encodeURIComponent(policyId)}`,
    { method: 'PUT', headers: { 'X-Actor-Id': 'dpo_ui' }, body: JSON.stringify(body) }
  );
export const fetchRetentionExpiring = (asOf?: string) =>
  apiFetch<BackendRetentionExpiring>(
    `/api/privacy/retention/expiring${asOf ? `?as_of=${encodeURIComponent(asOf)}` : ''}`
  );
export const runRetentionPolicies = (body: { policy_id?: string; as_of?: string; dry_run?: boolean }) =>
  apiFetch<{ as_of: string; dry_run: boolean; results: Record<string, unknown>[] }>('/api/privacy/retention/run', {
    method: 'POST',
    headers: { 'X-Actor-Id': 'dpo_ui' },
    body: JSON.stringify(body),
  });
export const fetchRetentionHistory = (policyId?: string) =>
  apiFetch<BackendRetentionEvent[]>(
    `/api/privacy/retention/history${policyId ? `?policy_id=${encodeURIComponent(policyId)}` : ''}`
  );

/* ---------------- Breach Detection & Incidents ---------------- */
export const fetchBreachRules = () => apiFetch<BackendBreachRule[]>('/api/privacy/breach/rules');
export const fetchBreachEvents = (actor?: string) =>
  apiFetch<BackendAccessEvent[]>(`/api/privacy/breach/events${actor ? `?actor=${encodeURIComponent(actor)}` : ''}`);
export const fetchBreachSummary = () => apiFetch<BackendBreachSummary>('/api/privacy/breach/summary');
export const scanAccessLogsApi = () =>
  apiFetch<{ imported: number; incidents_created: number }>('/api/privacy/breach/scan-logs', {
    method: 'POST',
    headers: { 'X-Actor-Id': 'dpo_ui' },
  });

export const fetchIncidents = (params: { status?: string; severity?: string; page?: number; limit?: number } = {}) => {
  const sp = new URLSearchParams();
  if (params.status) sp.set('status', params.status);
  if (params.severity) sp.set('severity', params.severity);
  sp.set('page', String(params.page ?? 1));
  sp.set('limit', String(params.limit ?? 50));
  return apiFetch<BackendIncident[]>(`/api/privacy/incidents?${sp.toString()}`);
};
export const fetchIncidentDetail = (incidentId: string) =>
  apiFetch<BackendIncident>(`/api/privacy/incidents/${encodeURIComponent(incidentId)}`);
export const updateIncidentStatusApi = (incidentId: string, status: BackendIncident['status']) =>
  apiFetch<BackendIncident>(`/api/privacy/incidents/${encodeURIComponent(incidentId)}/status`, {
    method: 'POST',
    headers: { 'X-Actor-Id': 'dpo_ui' },
    body: JSON.stringify({ status }),
  });
export const fetchIncidentAffected = (incidentId: string, page = 1, limit = 50) =>
  apiFetch<{ incident_id: string; items: BackendAffectedCustomer[] }>(
    `/api/privacy/incidents/${encodeURIComponent(incidentId)}/affected-customers?page=${page}&limit=${limit}`
  );
export const fetchIncidentReports = (incidentId: string) =>
  apiFetch<BackendIncidentReports>(`/api/privacy/incidents/${encodeURIComponent(incidentId)}/report`);
export const incidentReportDownloadUrl = (incidentId: string, kind: 'customer' | 'customer_hi' | 'regulator') =>
  `/api/privacy/incidents/${encodeURIComponent(incidentId)}/report?download=${kind}`;

/* ---------------- Audit Trail ---------------- */
export const fetchAuditEvents = (params: { event_type?: string; actor?: string; search?: string; page?: number; limit?: number } = {}) => {
  const sp = new URLSearchParams();
  if (params.event_type) sp.set('event_type', params.event_type);
  if (params.actor) sp.set('actor', params.actor);
  if (params.search) sp.set('search', params.search);
  sp.set('page', String(params.page ?? 1));
  sp.set('limit', String(params.limit ?? 50));
  return apiFetch<BackendAuditEvent[]>(`/api/privacy/audit?${sp.toString()}`);
};
export const fetchAuditSummary = () => apiFetch<BackendAuditSummary>('/api/privacy/audit/summary');
export const verifyAuditChainApi = () =>
  apiFetch<BackendAuditVerify>('/api/privacy/audit/verify', { method: 'POST' });
export const simulateAuditTamperApi = (seq?: number) =>
  apiFetch<{ tampered: boolean; seq: number; event_id: string; tampered_at: string }>(
    '/api/privacy/audit/simulate-tamper',
    { method: 'POST', body: JSON.stringify(seq !== undefined ? { seq } : {}) }
  );
export const restoreAuditTamperApi = () =>
  apiFetch<{ restored: boolean; seq: number; event_id: string; verification: BackendAuditVerify }>(
    '/api/privacy/audit/restore-tamper',
    { method: 'POST' }
  );

/* ---------------- Dashboard Aggregates ---------------- */
export const fetchDashboardOverview = () => apiFetch<BackendDashboardOverview>('/api/privacy/dashboard/overview');
export const fetchDashboardConsentStats = () => apiFetch<BackendConsentSummary>('/api/privacy/dashboard/consent-stats');
export const fetchDashboardErasureStats = () => apiFetch<Record<string, unknown>>('/api/privacy/dashboard/erasure-stats');
export const fetchDashboardBreachStats = () => apiFetch<BackendBreachSummary>('/api/privacy/dashboard/breach-stats');
export const fetchDashboardStorageStats = () => apiFetch<BackendStorageStats>('/api/privacy/dashboard/storage-stats');
export const fetchDashboardRecentActivity = (limit = 10) =>
  apiFetch<BackendAuditEvent[]>(`/api/privacy/dashboard/recent-activity?limit=${limit}`);

/* ---------------- Endpoint documentation matrix ---------------- */
export const BACKEND_ENDPOINT_INVENTORY = [
  { method: 'GET', path: '/api/privacy/health', available: true, sideEffect: 'None', notes: 'SQLite integrity, FK status, table count.' },
  { method: 'GET', path: '/api/privacy/customers', available: true, sideEffect: 'None', notes: 'Paginated search, minor filter, PII masking.' },
  { method: 'GET/POST', path: '/api/privacy/consent/*', available: true, sideEffect: 'Writes consents + audit chain', notes: 'Independent purposes, minor parental gate, history.' },
  { method: 'POST', path: '/api/marketing/send/<id>', available: true, sideEffect: 'Enforces marketing consent', notes: 'Returns 403 when missing/withdrawn; 200 when granted.' },
  { method: 'GET/POST', path: '/api/privacy/discovery/*', available: true, sideEffect: 'Persists data_lineage', notes: 'Real scan across 10 stores with collision guards.' },
  { method: 'GET/POST', path: '/api/privacy/lineage/*', available: true, sideEffect: 'Persists graph nodes/edges', notes: 'Real discovery-backed lineage graph & summary.' },
  { method: 'GET/POST', path: '/api/privacy/erasure/*', available: true, sideEffect: 'Modifies DB/logs/JSON + PDF', notes: 'Atomic erasure, rescan verification, real PDF certificate.' },
  { method: 'CRUD/POST', path: '/api/privacy/retention/*', available: true, sideEffect: 'Manages policies & runs', notes: 'Expiry scan, dry-run/live execution, notice history.' },
  { method: 'GET/POST', path: '/api/privacy/breach/*', available: true, sideEffect: 'Imports access.log exports', notes: '5 explainable rules + real access_events.' },
  { method: 'GET/POST', path: '/api/admin/export?table=*', available: true, sideEffect: 'Logs event & fires incident', notes: 'Triggers RULE-01..05 and X-ConsentGuard-Incidents.' },
  { method: 'GET/POST', path: '/api/privacy/incidents/*', available: true, sideEffect: 'Updates status + audit', notes: 'Exact affected customers + draft notice downloads.' },
  { method: 'GET/POST', path: '/api/privacy/audit/*', available: true, sideEffect: 'None (read/verify)', notes: 'Canonical SHA-256 chain & tamper verification.' },
  { method: 'GET', path: '/api/privacy/dashboard/*', available: true, sideEffect: 'None', notes: '6 live SQL-aggregated dashboard endpoints.' },
] as const;
