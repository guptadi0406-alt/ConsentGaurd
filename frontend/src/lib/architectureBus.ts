export type ArchCategory =
  | 'Discovery'
  | 'Consent'
  | 'Lineage'
  | 'Erasure'
  | 'Retention'
  | 'Breach'
  | 'Incident'
  | 'Audit'
  | 'System';

export interface ArchStage {
  id: 'ui' | 'api' | 'storage' | 'audit';
  label: string;
  actor: string;
  detail: string;
  items?: string[];
}

export interface ArchitectureTrace {
  id: string;
  timestamp: string;
  category: ArchCategory;
  title: string;
  method: string;
  endpoint: string;
  isMutation: boolean;
  phase: 'running' | 'success' | 'error';
  status: number | null;
  latencyMs: number | null;
  summary: string;
  stages: ArchStage[];
}

type Listener = (traces: ArchitectureTrace[]) => void;

const MAX_TRACES = 16;
let traces: ArchitectureTrace[] = [];
const listeners = new Set<Listener>();

function notify() {
  for (const fn of listeners) fn(traces);
}

export function subscribeArchitectureTraces(fn: Listener): () => void {
  listeners.add(fn);
  fn(traces);
  return () => {
    listeners.delete(fn);
  };
}

export function clearArchitectureTraces() {
  traces = [];
  notify();
}

function classifyOperation(
  method: string,
  endpoint: string,
  data?: unknown
): {
  category: ArchCategory;
  title: string;
  isMutation: boolean;
  engine: string;
  stores: string[];
  auditNote: string;
  summary: string;
} {
  const m = method.toUpperCase();
  const ep = endpoint.split('?')[0];
  const isMutation = m !== 'GET';

  if (ep.includes('/discovery')) {
    const d = data as { total_records_matched?: number; storage_layers_matched?: number; storage_summary?: { storage_type: string }[] } | null;
    const dynamicStores = d?.storage_summary?.map((s) => s.storage_type).slice(0, 6);
    return {
      category: 'Discovery',
      title: ep.includes('/scan') ? 'Live Multi-Store PII Scan' : 'Load PII Discovery Footprint',
      isMutation: ep.includes('/scan') || isMutation,
      engine: 'DiscoveryScanner · regex + SQLite inspector',
      stores: dynamicStores?.length
        ? dynamicStores
        : ['shop.db (users, orders, tickets)', 'logs (app.log, access.log)', 'data/exports, cache, backups'],
      auditNote: ep.includes('/scan')
        ? 'Persisted findings to discovery_results + audit_events'
        : 'Read persisted discovery snapshot',
      summary:
        d && typeof d.total_records_matched === 'number'
          ? `Matched ${d.total_records_matched} records across ${d.storage_layers_matched ?? 0} storage layers`
          : 'Scanning SQLite tables, logs, exports, cache & backups',
    };
  }

  if (ep.includes('/lineage')) {
    const d = data as { storage_nodes_count?: number; total_lineage_rows?: number } | null;
    return {
      category: 'Lineage',
      title: ep.includes('/refresh') ? 'Rebuild Data Lineage Graph' : 'Fetch Data Lineage Graph',
      isMutation: ep.includes('/refresh') || isMutation,
      engine: 'LineageMapper · graph builder',
      stores: ['data_lineage table', 'shop.db primary stores', 'downstream copies'],
      auditNote: ep.includes('/refresh')
        ? 'Updated lineage edges + SHA-256 audit log'
        : 'Served live lineage graph nodes & edges',
      summary:
        d && typeof d.storage_nodes_count === 'number'
          ? `Mapped ${d.storage_nodes_count} active stores · ${d.total_lineage_rows ?? 0} field links`
          : 'Mapping subject → primary SQLite → downstream copies',
    };
  }

  if (ep.includes('/consent')) {
    const isWrite = m === 'POST' || m === 'PUT' || m === 'PATCH';
    const actionName = ep.includes('/withdraw')
      ? 'Withdraw Consent & Propagate'
      : ep.includes('/grant')
        ? 'Grant Purpose Consent'
        : 'Fetch Consent Preferences';
    return {
      category: 'Consent',
      title: actionName,
      isMutation: isWrite,
      engine: 'ConsentEngine · lawful basis validator',
      stores: isWrite
        ? ['shop.db: consents', 'shop.db: consent_events', 'shop.db: marketing_list (synced)']
        : ['shop.db: consents', 'shop.db: consent_events'],
      auditNote: isWrite
        ? 'Appended immutable consent_event + SHA-256 audit_events'
        : 'Read current consent state & history',
      summary: isWrite
        ? 'Updated consent record and synced downstream marketing list'
        : 'Loaded purpose-level consent states from SQLite',
    };
  }

  if (ep.includes('/erasure')) {
    const d = data as {
      id?: string;
      status?: string;
      summary?: { records_deleted?: number; records_anonymised?: number; tasks_manual_review?: number };
    } | null;
    const isExec = ep.includes('/execute');
    const isCreate = m === 'POST' && !isExec;
    return {
      category: 'Erasure',
      title: isExec
        ? 'Execute Cascading Erasure Plan'
        : isCreate
          ? 'Build Right-to-Erasure Plan'
          : 'Inspect Erasure Requests',
      isMutation: isExec || isCreate,
      engine: 'ErasureOrchestrator · delete / anonymise / verify',
      stores: isExec
        ? ['shop.db (delete/anonymise)', 'logs & exports (scrub)', 'data/cache (evict)', 'data/backups (flag review)']
        : ['erasure_requests', 'erasure_tasks', 'discovery_results'],
      auditNote: isExec
        ? 'Post-erasure verification + SHA-256 audit_events'
        : isCreate
          ? 'Generated task plan + logged erasure request'
          : 'Loaded erasure workflow state',
      summary:
        d?.summary && isExec
          ? `Status ${d.status}: ${d.summary.records_deleted ?? 0} deleted, ${d.summary.records_anonymised ?? 0} anonymised, ${d.summary.tasks_manual_review ?? 0} manual review`
          : d?.id
            ? `Request ${d.id} · ${d.status ?? 'PLANNED'}`
            : 'Processing DPDP right-to-erasure pipeline',
    };
  }

  if (ep.includes('/retention')) {
    const isRun = ep.includes('/run') || m === 'POST';
    return {
      category: 'Retention',
      title: isRun ? 'Enforce Retention Policies' : 'Check Retention Schedules',
      isMutation: isRun,
      engine: 'RetentionScheduler · cutoff evaluator',
      stores: ['retention_policies', 'retention_events', 'expired records in shop.db & logs'],
      auditNote: isRun ? 'Logged retention enforcement in audit_events' : 'Evaluated expiry cutoffs',
      summary: isRun ? 'Executed retention sweep across configured stores' : 'Checked upcoming & expired record counts',
    };
  }

  if (ep.includes('/breach')) {
    const isScan = ep.includes('/scan') || m === 'POST';
    return {
      category: 'Breach',
      title: isScan ? 'Run Breach Anomaly Detection' : 'Inspect Access Telemetry',
      isMutation: isScan,
      engine: 'BreachDetector · threshold & anomaly rules',
      stores: ['access_events', 'security_incidents', 'logs/access.log'],
      auditNote: isScan ? 'Evaluated rules & created incident alerts if triggered' : 'Read telemetry & detection rules',
      summary: isScan ? 'Evaluated bulk-export, off-hours & brute-force rules' : 'Loaded breach rules & access events',
    };
  }

  if (ep.includes('/incidents')) {
    return {
      category: 'Incident',
      title: isMutation ? 'Update Security Incident' : 'Load Security Incidents',
      isMutation,
      engine: 'IncidentResponse · triage & 72h notification',
      stores: ['security_incidents', 'affected_subjects'],
      auditNote: isMutation ? 'Recorded incident state transition in audit_events' : 'Read active incidents',
      summary: isMutation ? 'Updated incident status & response timeline' : 'Loaded security incident queue',
    };
  }

  if (ep.includes('/audit')) {
    return {
      category: 'Audit',
      title: ep.includes('/verify') ? 'Verify SHA-256 Hash Chain' : 'Query Immutable Audit Log',
      isMutation: ep.includes('/verify'),
      engine: 'AuditLedger · SHA-256 chain verifier',
      stores: ['audit_events (prev_hash → event_hash)'],
      auditNote: 'Cryptographic integrity check across all governance events',
      summary: ep.includes('/verify') ? 'Recomputed SHA-256 chain links across audit_events' : 'Loaded tamper-evident audit log',
    };
  }

  return {
    category: 'System',
    title: ep.includes('/health') ? 'Backend Health Check' : ep.includes('/dashboard') ? 'Sync Dashboard Metrics' : 'API Request',
    isMutation,
    engine: 'FastAPI Privacy Router',
    stores: ['shop.db (SQLite WAL)'],
    auditNote: 'Read-only telemetry',
    summary: 'Synchronized live governance state',
  };
}

export function emitArchitectureStart(id: string, method: string, endpoint: string) {
  const info = classifyOperation(method, endpoint);
  const trace: ArchitectureTrace = {
    id,
    timestamp: new Date().toISOString(),
    category: info.category,
    title: info.title,
    method: method.toUpperCase(),
    endpoint,
    isMutation: info.isMutation,
    phase: 'running',
    status: null,
    latencyMs: null,
    summary: info.summary,
    stages: [
      { id: 'ui', label: '1. Frontend Action', actor: 'React Dashboard', detail: `${method.toUpperCase()} ${endpoint}` },
      { id: 'api', label: '2. Privacy Engine', actor: info.engine, detail: 'Validating & executing…' },
      { id: 'storage', label: '3. Storage Layers', actor: 'Multi-store target', detail: info.stores.join(' · '), items: info.stores },
      { id: 'audit', label: '4. Audit Ledger', actor: 'SHA-256 Chain', detail: info.auditNote },
    ],
  };

  traces = [trace, ...traces].slice(0, MAX_TRACES);
  notify();
}

export function emitArchitectureComplete(
  id: string,
  method: string,
  endpoint: string,
  ok: boolean,
  status: number,
  latencyMs: number,
  message: string,
  data?: unknown
) {
  const info = classifyOperation(method, endpoint, data);
  const nextTrace: ArchitectureTrace = {
    id,
    timestamp: new Date().toISOString(),
    category: info.category,
    title: info.title,
    method: method.toUpperCase(),
    endpoint,
    isMutation: info.isMutation,
    phase: ok ? 'success' : 'error',
    status,
    latencyMs,
    summary: ok ? info.summary : message,
    stages: [
      { id: 'ui', label: '1. Frontend Action', actor: 'React Dashboard', detail: `${method.toUpperCase()} ${endpoint}` },
      { id: 'api', label: '2. Privacy Engine', actor: info.engine, detail: ok ? `HTTP ${status} in ${latencyMs} ms` : `Failed (${status}): ${message}` },
      { id: 'storage', label: '3. Storage Layers', actor: `${info.stores.length} store(s)`, detail: info.stores.join(' · '), items: info.stores },
      { id: 'audit', label: '4. Audit Ledger', actor: 'SHA-256 Chain', detail: ok ? info.auditNote : 'Error logged' },
    ],
  };

  const idx = traces.findIndex((t) => t.id === id);
  if (idx >= 0) {
    traces = traces.map((t, i) => (i === idx ? nextTrace : t));
  } else {
    traces = [nextTrace, ...traces].slice(0, MAX_TRACES);
  }
  notify();
}
