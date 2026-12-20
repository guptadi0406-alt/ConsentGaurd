import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, Download, GitBranch, RefreshCw, Trash2, Users } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  fetchDashboardConsentStats,
  fetchDashboardOverview,
  fetchDashboardRecentActivity,
  fetchUserDiscovery,
  scanUserDiscovery,
  type BackendAuditEvent,
  type BackendConsentSummary,
  type BackendDashboardOverview,
  type BackendDiscoveryResult,
} from '../lib/api';
import { downloadTextFile, formatDateTime, formatNumber, truncateHash } from '../lib/format';
import {
  Button,
  Card,
  InlineStatus,
  MetricCard,
  PageHeader,
} from '../components/ui/Primitives';

export const OverviewPage: React.FC = () => {
  const { navigate, refreshVersion, bumpRefresh, pushToast, liveApi, selectedCustomerId } = useApp();

  const [overview, setOverview] = useState<BackendDashboardOverview | null>(null);
  const [consentStats, setConsentStats] = useState<BackendConsentSummary | null>(null);
  const [u402Discovery, setU402Discovery] = useState<BackendDiscoveryResult | null>(null);
  const [recentEvents, setRecentEvents] = useState<BackendAuditEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [ovRes, csRes, discRes, actRes] = await Promise.all([
      fetchDashboardOverview(),
      fetchDashboardConsentStats(),
      fetchUserDiscovery(selectedCustomerId),
      fetchDashboardRecentActivity(6),
    ]);
    setLoading(false);

    if (!ovRes.ok) {
      setError(ovRes.error ?? 'Backend unreachable');
      return;
    }
    setOverview(ovRes.data);
    if (csRes.ok && csRes.data) setConsentStats(csRes.data);
    if (discRes.ok && discRes.data) setU402Discovery(discRes.data);
    if (actRes.ok && actRes.data) setRecentEvents(actRes.data);
  }, [selectedCustomerId]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshVersion]);

  const handleScan = async () => {
    setScanning(true);
    const res = await scanUserDiscovery(selectedCustomerId);
    setScanning(false);
    if (res.ok && res.data) {
      setU402Discovery(res.data);
      bumpRefresh();
      pushToast({
        title: 'Scan completed',
        description: `Found ${res.data.total_records_matched} records for ${selectedCustomerId} across ${res.data.storage_layers_matched} stores.`,
        tone: 'success',
      });
    } else {
      pushToast({ title: 'Scan failed', description: res.error ?? 'Backend error', tone: 'error' });
    }
  };

  const handleExport = () => {
    if (!overview) return;
    const summary = {
      note: 'Operational summary from live ConsentGuard backend — guidance only, not legal advice.',
      exported_at: new Date().toISOString(),
      backend_status: liveApi.status,
      overview,
      consent_stats: consentStats,
      user_402_storage: u402Discovery?.storage_summary ?? [],
    };
    downloadTextFile('consentguard-summary-DRAFT.json', JSON.stringify(summary, null, 2), 'application/json');
    pushToast({ title: 'Summary downloaded', description: 'Saved as a live snapshot JSON file.', tone: 'info' });
  };

  const granted = consentStats?.granted ?? overview?.active_consents ?? 0;
  const withdrawn = consentStats?.withdrawn ?? overview?.withdrawn_consents ?? 0;
  const pending = consentStats?.pending ?? overview?.pending_consents ?? 0;
  const totalRecorded = Math.max(1, granted + withdrawn + pending);
  const hasConsentRecords = granted + withdrawn + pending > 0;
  const grantedPct = hasConsentRecords ? (granted / totalRecorded) * 100 : 0;
  const withdrawnPct = hasConsentRecords ? (withdrawn / totalRecorded) * 100 : 0;
  const pendingPct = hasConsentRecords ? (pending / totalRecorded) * 100 : 0;

  const groupedFootprint = (() => {
    const byType = Object.fromEntries(
      (u402Discovery?.storage_summary ?? []).map((s) => [s.storage_type, s.records_matched])
    );
    const dbCount = (byType.sqlite_users ?? 0) + (byType.sqlite_orders ?? 0) + (byType.sqlite_tickets ?? 0) + (byType.sqlite_marketing ?? 0);
    const logCount = (byType.app_log ?? 0) + (byType.access_log ?? 0);
    const expCount = byType.exports ?? 0;
    const bakCache = (byType.cache ?? 0) + (byType.backups ?? 0);
    const items = [
      { label: 'Customer database', count: dbCount, unit: 'records', color: 'var(--accent)' },
      { label: 'Activity logs', count: logCount, unit: 'entries', color: 'var(--accent)' },
      { label: 'Exported orders', count: expCount, unit: 'records', color: 'var(--slate-blue)' },
      { label: 'Cache & backup', count: bakCache, unit: 'copies', color: 'var(--warning-fill)' },
    ];
    const max = Math.max(1, ...items.map((i) => i.count));
    return items.map((i) => ({ ...i, pct: i.count > 0 ? Math.max(10, (i.count / max) * 100) : 0 }));
  })();

  const analyticsCount =
    u402Discovery?.storage_summary.find((s) => s.storage_type === 'analytics')?.records_matched ?? 0;

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Overview"
        subtitle="Real-time consent posture, data footprint, erasure progress, and security alerts."
        actions={
          <>
            <Button
              variant="secondary"
              loading={scanning}
              icon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={() => void handleScan()}
            >
              Scan {selectedCustomerId}
            </Button>
            <Button
              variant="primary"
              disabled={!overview}
              icon={<Download className="w-3.5 h-3.5" />}
              onClick={handleExport}
            >
              Download summary
            </Button>
          </>
        }
      />

      {error && (
        <div className="mb-5 rounded-lg border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-4 py-3 text-[13px] text-[var(--danger)] flex flex-wrap items-center justify-between gap-2">
          <span>{error}</span>
          <Button variant="outline" size="xs" onClick={() => void loadData()}>
            Retry
          </Button>
        </div>
      )}

      {/* Compliance Posture & Judge Demo Flow */}
      <Card className="mb-5 overflow-hidden bg-gradient-to-br from-[var(--surface)] via-[var(--surface)] to-[var(--accent-soft)]/35">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            {/* SVG Consent Ring Gauge */}
            <div className="relative w-16 h-16 shrink-0 flex items-center justify-center">
              <svg viewBox="0 0 64 64" className="w-16 h-16 -rotate-90">
                <circle
                  cx="32"
                  cy="32"
                  r="26"
                  fill="none"
                  stroke="var(--inset)"
                  strokeWidth="6"
                />
                <circle
                  cx="32"
                  cy="32"
                  r="26"
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth="6"
                  strokeLinecap="round"
                  strokeDasharray={`${(Math.min(100, Math.max(0, grantedPct)) / 100) * 163.36} 163.36`}
                  className="transition-all duration-500"
                />
              </svg>
              <span className="absolute text-[13px] font-semibold tabular-nums text-[var(--text)]">
                {hasConsentRecords ? `${grantedPct.toFixed(0)}%` : '—'}
              </span>
            </div>

            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] cg-pulse-ring" />
                  DPDP Governance Active
                </span>
              </div>
              <h2 className="text-[15px] font-semibold text-[var(--text)] mt-1">
                End-to-End Privacy Lifecycle
              </h2>
              <p className="text-[12.5px] text-[var(--text-muted)] mt-0.5">
                {u402Discovery
                  ? `Active subject ${selectedCustomerId} spans ${u402Discovery.total_records_matched} records across ${u402Discovery.storage_layers_matched} storage layers.`
                  : 'Real-time discovery, consent propagation, cascading erasure, and hash-chained audit.'}
              </p>
            </div>
          </div>

          {/* 4-Step Demo Walkthrough */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 shrink-0">
            {[
              {
                step: '01',
                label: 'Scan PII',
                sub: 'Multi-store',
                icon: RefreshCw,
                onClick: () => void handleScan(),
              },
              {
                step: '02',
                label: 'Data Lineage',
                sub: 'Live graph',
                icon: GitBranch,
                onClick: () => navigate('lineage', selectedCustomerId),
              },
              {
                step: '03',
                label: 'Consent',
                sub: 'Grant / revoke',
                icon: CheckCircle2,
                onClick: () => navigate('consent', selectedCustomerId),
              },
              {
                step: '04',
                label: 'Erasure',
                sub: 'Delete & verify',
                icon: Trash2,
                onClick: () => navigate('erasure'),
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.step}
                  type="button"
                  onClick={item.onClick}
                  className="group text-left rounded-lg border border-[var(--border)] bg-[var(--surface)]/90 hover:border-[var(--accent)]/60 hover:bg-[var(--surface-hover)] px-3 py-2 transition-all cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono-code text-[var(--text-muted)]">{item.step}</span>
                    <Icon className="w-3.5 h-3.5 text-[var(--text-muted)] group-hover:text-[var(--accent)] transition-colors" />
                  </div>
                  <div className="text-[12.5px] font-medium text-[var(--text)] mt-1">{item.label}</div>
                  <div className="text-[11px] text-[var(--text-muted)]">{item.sub}</div>
                </button>
              );
            })}
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-5">
        <MetricCard
          label="Customers"
          value={overview ? formatNumber(overview.total_customers) : loading ? '…' : '—'}
          hint={overview ? `${overview.minors_count} under 18` : 'Loading'}
          icon={<Users className="w-3.5 h-3.5" />}
          accent="blue"
          onClick={() => navigate('customers')}
        />
        <MetricCard
          label="Consents granted"
          value={overview ? formatNumber(overview.active_consents) : loading ? '…' : '—'}
          hint={
            hasConsentRecords
              ? `${grantedPct.toFixed(0)}% of ${granted + withdrawn + pending} recorded`
              : 'No choices recorded yet'
          }
          icon={<CheckCircle2 className="w-3.5 h-3.5" />}
          accent="emerald"
          onClick={() => navigate('consent')}
        />
        <MetricCard
          label="Delete requests"
          value={overview ? formatNumber(overview.pending_erasure_requests + overview.partial_manual_review_erasures) : loading ? '…' : '—'}
          hint={
            overview
              ? `${overview.completed_erasures} done · ${overview.failed_erasures} failed`
              : 'Loading'
          }
          icon={<Trash2 className="w-3.5 h-3.5" />}
          accent="amber"
          onClick={() => navigate('erasure')}
        />
        <MetricCard
          label="Incidents"
          value={overview ? formatNumber(overview.security_incidents) : loading ? '…' : '—'}
          hint={
            overview
              ? `${overview.incidents_by_severity?.CRITICAL ?? 0} critical · ${overview.affected_customers} affected`
              : 'Loading'
          }
          icon={<AlertTriangle className="w-3.5 h-3.5" />}
          accent={overview && overview.security_incidents > 0 ? 'red' : 'neutral'}
          onClick={() => navigate('incidents')}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-5">
        <Card className="flex flex-col justify-between">
          <div>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-[14px] font-semibold text-[var(--text)]">Customer consent</h3>
                <p className="text-[12.5px] text-[var(--text-muted)] mt-0.5">
                  Distribution of recorded purpose permissions.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('consent')}
                className="inline-flex items-center gap-1 text-[12.5px] text-[var(--text-secondary)] hover:text-[var(--text)] cursor-pointer shrink-0"
              >
                Manage
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            <div className="h-2 w-full rounded-full overflow-hidden flex gap-0.5 bg-[var(--inset)] mt-5 mb-4">
              <div className="h-full" style={{ width: `${grantedPct}%`, backgroundColor: 'var(--accent)' }} />
              <div className="h-full" style={{ width: `${withdrawnPct}%`, backgroundColor: 'var(--danger-fill)' }} />
              <div className="h-full" style={{ width: `${pendingPct}%`, backgroundColor: 'var(--warning-fill)' }} />
            </div>

            <div className="divide-y divide-[var(--border-subtle)]">
              {[
                { label: 'Granted', pct: grantedPct, count: granted, color: 'var(--accent)' },
                { label: 'Withdrawn', pct: withdrawnPct, count: withdrawn, color: 'var(--danger-fill)' },
                { label: 'Pending', pct: pendingPct, count: pending, color: 'var(--warning-fill)' },
              ].map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="flex items-center gap-2.5">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: row.color }} />
                    <span className="text-[13px] text-[var(--text)]">{row.label}</span>
                  </div>
                  <div className="flex items-center gap-4 text-[13px] tabular-nums">
                    <span className="text-[var(--text)] font-medium w-9 text-right">{row.pct.toFixed(0)}%</span>
                    <span className="text-[var(--text-muted)] w-12 text-right">{formatNumber(row.count)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <p className="mt-4 pt-3 border-t border-[var(--border-subtle)] text-[12px] text-[var(--text-muted)]">
            {consentStats
              ? `${consentStats.total_events} consent events recorded · ${consentStats.marketing_list_rows} subscribed to marketing`
              : 'Grant or withdraw consent in the Consent page to update live totals.'}
          </p>
        </Card>

        <Card className="flex flex-col justify-between">
          <div>
            <div className="flex items-start justify-between gap-4 mb-3">
              <div>
                <h3 className="text-[14px] font-semibold text-[var(--text)]">Subject data footprint</h3>
                <p className="text-[12.5px] text-[var(--text-muted)] mt-0.5">
                  Discovered records for {selectedCustomerId} across storage layers.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('lineage', selectedCustomerId)}
                className="inline-flex items-center gap-1 text-[12.5px] text-[var(--text-secondary)] hover:text-[var(--text)] cursor-pointer shrink-0"
              >
                Data flow
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            <div className="divide-y divide-[var(--border-subtle)]">
              {groupedFootprint.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => navigate('discovery', selectedCustomerId)}
                  className="w-full h-11 flex items-center justify-between gap-3 hover:bg-[var(--surface-hover)] -mx-2 px-2 rounded transition-colors cursor-pointer text-left"
                  style={{ width: 'calc(100% + 16px)' }}
                >
                  <span className="text-[13px] text-[var(--text)] truncate">{item.label}</span>
                  <div className="flex items-center gap-3.5 shrink-0">
                    <div className="hidden sm:block w-24 h-1.5 rounded-full bg-[var(--inset)] overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${item.pct}%`, backgroundColor: item.color }} />
                    </div>
                    <span className="text-[12.5px] tabular-nums w-20 text-right text-[var(--text-secondary)]">
                      {item.count} {item.unit}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between text-[12px] text-[var(--text-muted)]">
            <span>{analyticsCount === 0 ? 'No records found in analytics.' : `${analyticsCount} analytics records matched.`}</span>
            <button
              type="button"
              onClick={() => navigate('discovery', selectedCustomerId)}
              className="text-[var(--text-secondary)] hover:text-[var(--text)] cursor-pointer"
            >
              Inspect files
            </button>
          </div>
        </Card>
      </div>

      <Card padding="none">
        <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)]">
          <div>
            <h3 className="text-[14px] font-semibold text-[var(--text)]">Recent audit activity</h3>
            <p className="text-[12.5px] text-[var(--text-muted)] mt-0.5">
              Latest entries from the tamper-evident SHA-256 audit ledger.
            </p>
          </div>
          <div className="flex items-center gap-4">
            {overview && (
              <InlineStatus tone={overview.audit_integrity_valid ? 'emerald' : 'red'} className="text-[12px]">
                {overview.audit_integrity_valid ? 'Chain valid' : 'Chain mismatch'}
              </InlineStatus>
            )}
            <button
              type="button"
              onClick={() => navigate('audit')}
              className="inline-flex items-center gap-1 text-[12.5px] text-[var(--text-secondary)] hover:text-[var(--text)] cursor-pointer"
            >
              Full log
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="h-9 border-b border-[var(--border)] bg-[var(--surface-elevated)]">
                {['Event', 'Actor', 'Time', 'Hash'].map((h) => (
                  <th key={h} className="px-5 text-[12px] font-medium text-[var(--text-muted)] whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {recentEvents.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-5 py-8 text-center text-[13px] text-[var(--text-muted)]">
                    No audit events logged yet. Grant consent, scan data, or run a test export to populate the live ledger.
                  </td>
                </tr>
              ) : (
                recentEvents.map((ev) => (
                  <tr
                    key={ev.event_id}
                    onClick={() => navigate('audit')}
                    className="h-12 hover:bg-[var(--surface-hover)] cursor-pointer transition-colors"
                  >
                    <td className="px-5 text-[13px] font-medium text-[var(--text)] whitespace-nowrap">{ev.event_type}</td>
                    <td className="px-5 text-[13px] text-[var(--text-secondary)] whitespace-nowrap">{ev.actor}</td>
                    <td className="px-5 text-[12.5px] text-[var(--text-muted)] tabular-nums whitespace-nowrap">{formatDateTime(ev.timestamp)}</td>
                    <td className="px-5 font-mono-code text-[12px] text-[var(--text-muted)] whitespace-nowrap">
                      0x{truncateHash(ev.curr_hash, 4).replace('…', '...')}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};
