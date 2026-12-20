import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import {
  fetchBreachEvents,
  fetchBreachSummary,
  parseMiddlewareTrace,
  scanAccessLogsApi,
  triggerSeedBulkExport,
  type BackendAccessEvent,
  type BackendBreachSummary,
  type MiddlewareTrace,
} from '../lib/api';
import { MiddlewareTracePanel } from '../components/MiddlewareTracePanel';
import { formatDateTime } from '../lib/format';
import {
  Button,
  Card,
  InlineStatus,
  MetricCard,
  PageHeader,
  Select,
} from '../components/ui/Primitives';
import { ConfirmDialog } from '../components/ui/Modal';

export const BreachDetectionPage: React.FC = () => {
  const { navigate, bumpRefresh, pushToast } = useApp();
  const [summary, setSummary] = useState<BackendBreachSummary | null>(null);
  const [events, setEvents] = useState<BackendAccessEvent[]>([]);
  const [exportTable, setExportTable] = useState<'users' | 'orders' | 'tickets'>('users');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [scanningLogs, setScanningLogs] = useState(false);
  const [lastResult, setLastResult] = useState<{
    ok: boolean;
    status: number;
    rowCount: number;
    incidentIds: string[];
    error: string | null;
    table: string;
    trace: MiddlewareTrace | null;
  } | null>(null);

  const load = useCallback(async () => {
    const [sRes, eRes] = await Promise.all([fetchBreachSummary(), fetchBreachEvents()]);
    if (sRes.ok && sRes.data) setSummary(sRes.data);
    if (eRes.ok && eRes.data) setEvents(eRes.data);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleScanLogs = async () => {
    setScanningLogs(true);
    const res = await scanAccessLogsApi();
    setScanningLogs(false);
    if (!res.ok || !res.data) {
      pushToast({ title: 'Log scan failed', description: res.error ?? 'Error', tone: 'error' });
      return;
    }
    await load();
    bumpRefresh();
    pushToast({
      title: `Scanned access.log`,
      description: `Imported ${res.data.imported} export events; created ${res.data.incidents_created} incidents.`,
      tone: 'success',
    });
  };

  const handleSimulateExport = async () => {
    setConfirmOpen(false);
    setLoading(true);
    const res = await triggerSeedBulkExport(exportTable);
    setLoading(false);

    if (res.ok && Array.isArray(res.data)) {
      const idsHeader = res.headers['x-consentguard-incidents'] ?? '';
      const incidentIds = idsHeader ? idsHeader.split(',').filter(Boolean) : [];
      setLastResult({
        ok: true,
        status: res.status,
        rowCount: res.data.length,
        incidentIds,
        error: null,
        table: exportTable,
        trace: parseMiddlewareTrace(res.headers),
      });
      await load();
      bumpRefresh();
      pushToast({
        title: `Export returned ${res.data.length} rows`,
        description: incidentIds.length
          ? `Server created incident ${incidentIds.join(', ')}.`
          : 'Access event recorded.',
        tone: incidentIds.length ? 'warning' : 'info',
      });
    } else {
      setLastResult({
        ok: false,
        status: res.status,
        rowCount: 0,
        incidentIds: [],
        error: res.error,
        table: exportTable,
        trace: parseMiddlewareTrace(res.headers),
      });
      pushToast({ title: 'Export failed', description: res.error ?? 'Error', tone: 'error' });
    }
  };

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Breach monitor"
        subtitle="Explainable server-side rules monitoring real access_events and bulk exports."
        actions={
          <>
            <Button variant="secondary" loading={scanningLogs} onClick={() => void handleScanLogs()}>
              Import access.log
            </Button>
            <Select value={exportTable} onChange={(e) => setExportTable(e.target.value as typeof exportTable)}>
              <option value="users">users (500 rows)</option>
              <option value="orders">orders (1,037 rows)</option>
              <option value="tickets">tickets (191 rows)</option>
            </Select>
            <Button variant="danger" loading={loading} onClick={() => setConfirmOpen(true)}>
              Test bulk export
            </Button>
          </>
        }
      />

      {lastResult && (
        <div className="mb-5 space-y-2.5">
          <div className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-[13px]">
            <span className="text-[var(--text)]">
              {lastResult.ok
                ? `HTTP ${lastResult.status}: returned ${lastResult.rowCount} rows from ${lastResult.table}. ${
                    lastResult.incidentIds.length
                      ? `Server triggered ${lastResult.incidentIds.join(', ')}.`
                      : 'No rule fired.'
                  }`
                : `Error: ${lastResult.error}`}
            </span>
            {lastResult.incidentIds[0] && (
              <Button variant="outline" size="xs" onClick={() => navigate('incidents', lastResult.incidentIds[0])}>
                Inspect {lastResult.incidentIds[0]}
              </Button>
            )}
          </div>
          {lastResult.trace && <MiddlewareTracePanel trace={lastResult.trace} />}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-5">
        <MetricCard label="Access events" value={summary?.total_access_events ?? 0} />
        <MetricCard label="Incidents" value={summary?.total_incidents ?? 0} />
        <MetricCard label="Critical" value={summary?.by_severity?.CRITICAL ?? 0} />
        <MetricCard label="High" value={summary?.by_severity?.HIGH ?? 0} />
        <MetricCard label="Customers affected" value={summary?.distinct_affected_customers ?? 0} />
      </div>

      <Card padding="none" className="mb-5">
        <div className="px-5 py-3.5 border-b border-[var(--border)]">
          <h3 className="text-[14px] font-semibold text-[var(--text)]">Detection rules</h3>
          <p className="text-[12px] text-[var(--text-muted)] mt-0.5">Live thresholds loaded from /api/privacy/breach/summary.</p>
        </div>
        <div className="divide-y divide-[var(--border-subtle)]">
          {(summary?.rules ?? []).map((rule) => (
            <div key={rule.rule_id} className="px-5 py-3 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-[var(--text)]">
                  {rule.rule_id} · {rule.name}
                </div>
                <p className="text-[12px] text-[var(--text-muted)] mt-0.5">{rule.description}</p>
              </div>
              <div className="text-right shrink-0">
                <div className="text-[12px] text-[var(--text-secondary)]">{rule.threshold}</div>
                <InlineStatus
                  tone={rule.severity === 'CRITICAL' ? 'red' : rule.severity === 'HIGH' ? 'amber' : 'blue'}
                  className="text-[11.5px] mt-0.5 justify-end"
                >
                  {rule.severity}
                </InlineStatus>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Card padding="none">
        <div className="px-5 py-3.5 border-b border-[var(--border)]">
          <h3 className="text-[14px] font-semibold text-[var(--text)]">Recorded access events ({events.length})</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="h-9 border-b border-[var(--border)] bg-[var(--surface-elevated)]">
                {['Event', 'Actor', 'Action', 'Resource', 'Rows', 'Outcome', 'Time'].map((h) => (
                  <th key={h} className="px-5 text-[12px] font-medium text-[var(--text-muted)] whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {events.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-[13px] text-[var(--text-muted)]">
                    No access events recorded yet. Click &ldquo;Import access.log&rdquo; or run a bulk export test.
                  </td>
                </tr>
              ) : (
                events.map((ev) => (
                  <tr key={ev.id} className="h-11 hover:bg-[var(--surface-hover)]/60">
                    <td className="px-5 text-[12px] font-mono-code text-[var(--text-muted)] whitespace-nowrap">{ev.id}</td>
                    <td className="px-5 text-[13px] text-[var(--text)] whitespace-nowrap">{ev.actor_id}</td>
                    <td className="px-5 text-[12.5px] text-[var(--text-secondary)] whitespace-nowrap">{ev.action}</td>
                    <td className="px-5 text-[12px] font-mono-code text-[var(--text-muted)] whitespace-nowrap">{ev.resource}</td>
                    <td className="px-5 text-[12.5px] tabular-nums text-[var(--text)] whitespace-nowrap">{ev.records_accessed}</td>
                    <td className="px-5 whitespace-nowrap">
                      <InlineStatus tone={ev.outcome.includes('BLOCKED') ? 'amber' : 'muted'}>
                        {ev.outcome}
                      </InlineStatus>
                    </td>
                    <td className="px-5 text-[12px] tabular-nums text-[var(--text-muted)] whitespace-nowrap">{formatDateTime(ev.created_at)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => void handleSimulateExport()}
        tone="danger"
        title="Run real bulk export?"
        confirmLabel={`Export ${exportTable}`}
        description={
          <>
            Calls <span className="font-mono-code">GET /api/admin/export?table={exportTable}</span> on the live backend, records an <span className="font-mono-code">access_events</span> row, evaluates RULE-01..05, and creates a scoped incident if triggered.
          </>
        }
      />
    </div>
  );
};
