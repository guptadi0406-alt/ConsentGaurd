import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  fetchUserDiscovery,
  scanUserDiscovery,
  type BackendDiscoveryResult,
} from '../lib/api';
import { formatDateTime } from '../lib/format';
import {
  Button,
  Card,
  InlineStatus,
  Input,
  MetricCard,
  PageHeader,
  Select,
} from '../components/ui/Primitives';

const STORE_LABELS: Record<string, string> = {
  sqlite_users: 'Users table',
  sqlite_orders: 'Orders table',
  sqlite_tickets: 'Tickets table',
  sqlite_marketing: 'Marketing list',
  app_log: 'Application logs',
  access_log: 'Access logs',
  cache: 'Session cache',
  analytics: 'Analytics events',
  exports: 'Orders export',
  backups: 'Users backup',
};

export const DataDiscoveryPage: React.FC = () => {
  const { customerOptions, selectedCustomerId, setSelectedCustomerId, navigate, bumpRefresh, pushToast } = useApp();
  const [data, setData] = useState<BackendDiscoveryResult | null>(null);
  const [selectedStore, setSelectedStore] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);

  const load = useCallback(async (uid: string) => {
    setLoading(true);
    const res = await fetchUserDiscovery(uid);
    setLoading(false);
    if (res.ok && res.data) {
      setData(res.data);
    } else {
      pushToast({ title: 'Discovery failed', description: res.error ?? 'Backend error', tone: 'error' });
    }
  }, [pushToast]);

  useEffect(() => {
    setSelectedStore('all');
    void load(selectedCustomerId);
  }, [selectedCustomerId, load]);

  const handleScan = async () => {
    setScanning(true);
    const res = await scanUserDiscovery(selectedCustomerId);
    setScanning(false);
    if (res.ok && res.data) {
      setData(res.data);
      bumpRefresh();
      pushToast({
        title: `Scanned ${selectedCustomerId}`,
        description: `Persisted ${res.data.total_field_findings} field findings across ${res.data.storage_layers_matched} stores.`,
        tone: 'success',
      });
    } else {
      pushToast({ title: 'Scan failed', description: res.error ?? 'Error', tone: 'error' });
    }
  };

  const visibleFindings = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.findings ?? []).filter((f) => {
      if (selectedStore !== 'all' && f.storage_type !== selectedStore) return false;
      if (
        q &&
        !f.data_field.toLowerCase().includes(q) &&
        !f.record_ref.toLowerCase().includes(q) &&
        !f.match_method.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [data, selectedStore, query]);

  const backupHits =
    data?.storage_summary.find((s) => s.storage_type === 'backups')?.records_matched ?? 0;

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Data discovery"
        subtitle="Live scan across SQLite tables, logs, cache, analytics, exports, and backups."
        actions={
          <>
            <Select
              value={selectedCustomerId}
              onChange={(e) => setSelectedCustomerId(e.target.value)}
            >
              <option value="user_402">Ananya Kulkarni (user_402)</option>
              {customerOptions
                .filter((u) => u.id !== 'user_402')
                .slice(0, 80)
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.id})
                  </option>
                ))}
            </Select>
            <Button variant="secondary" onClick={() => navigate('lineage', selectedCustomerId)}>
              Lineage map
            </Button>
            <Button variant="primary" loading={scanning} onClick={() => void handleScan()}>
              Run live scan
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
        <MetricCard
          label="Stores matched"
          value={data ? `${data.storage_layers_matched} / 10` : loading ? '…' : '—'}
          hint={data?.scanned_at || data?.last_scanned_at ? formatDateTime(data.scanned_at ?? data.last_scanned_at) : undefined}
        />
        <MetricCard
          label="Record hits"
          value={data ? data.total_records_matched : loading ? '…' : '—'}
          hint={`Customer ${selectedCustomerId}`}
        />
        <MetricCard
          label="Field findings"
          value={data ? data.total_field_findings : loading ? '…' : '—'}
          hint="Persisted in data_lineage"
        />
        <MetricCard
          label="Manual review items"
          value={data ? backupHits : loading ? '…' : '—'}
          hint={backupHits > 0 ? 'Immutable backup archive' : 'None flagged'}
        />
      </div>

      {data?.collision_shield && (
        <Card className="mb-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2.5">
                <h3 className="text-[13.5px] font-semibold text-[var(--text)]">False-positive collision shield</h3>
                <InlineStatus tone="emerald" className="text-[11px]">strict ID / email / phone</InlineStatus>
              </div>
              <p className="text-[12.5px] text-[var(--text-secondary)] mt-1">
                {data.collision_shield.false_positives_avoided_note}
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-[var(--text-muted)]">
                <span>
                  Database duplicates: <strong className="text-[var(--text)]">{data.collision_shield.global_duplicate_names}</strong> shared names ·{' '}
                  <strong className="text-[var(--text)]">{data.collision_shield.global_duplicate_addresses}</strong> shared addresses
                </span>
                <span>
                  This customer: <strong className="text-[var(--text)]">{data.collision_shield.same_name_count}</strong> same name ·{' '}
                  <strong className="text-[var(--text)]">{data.collision_shield.same_address_count}</strong> same address
                </span>
              </div>
            </div>
            {data.collision_shield.phone_variants_checked.length > 0 && (
              <div className="sm:max-w-[300px] shrink-0">
                <div className="text-[11px] font-medium text-[var(--text-muted)] mb-1">
                  Phone formats matched ({data.collision_shield.phone_variants_checked.length})
                </div>
                <div className="flex flex-wrap gap-1">
                  {data.collision_shield.phone_variants_checked.slice(0, 4).map((v) => (
                    <span
                      key={v}
                      className="rounded border border-[var(--border)] bg-[var(--inset)] px-1.5 py-0.5 text-[10.5px] font-mono-code text-[var(--text-secondary)]"
                    >
                      {v}
                    </span>
                  ))}
                  {data.collision_shield.phone_variants_checked.length > 4 && (
                    <span className="text-[10.5px] text-[var(--text-muted)] self-center">
                      +{data.collision_shield.phone_variants_checked.length - 4} more
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        </Card>
      )}

      <Card padding="none" className="mb-5">
        <div className="px-5 py-3.5 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[14px] font-semibold text-[var(--text)]">Storage summary</h3>
          {selectedStore !== 'all' ? (
            <button
              type="button"
              onClick={() => setSelectedStore('all')}
              className="text-[12px] text-[var(--text-secondary)] hover:text-[var(--text)] cursor-pointer"
            >
              Show all stores
            </button>
          ) : (
            <span className="text-[12px] text-[var(--text-muted)]">Click a row to filter field findings</span>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="h-9 border-b border-[var(--border)] bg-[var(--surface-elevated)]">
                {['Store', 'Location', 'Records', 'Erasure capability', 'Status'].map((h) => (
                  <th key={h} className="px-5 text-[12px] font-medium text-[var(--text-muted)] whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {(data?.storage_summary ?? []).map((s) => {
                const active = selectedStore === s.storage_type;
                return (
                  <tr
                    key={s.storage_type}
                    onClick={() => setSelectedStore((c) => (c === s.storage_type ? 'all' : s.storage_type))}
                    className={`h-11 cursor-pointer transition-colors ${active ? 'bg-[var(--nav-active)]' : 'hover:bg-[var(--surface-hover)]'}`}
                  >
                    <td className="px-5 text-[13px] font-medium text-[var(--text)] whitespace-nowrap">
                      {STORE_LABELS[s.storage_type] ?? s.storage_type}
                    </td>
                    <td className="px-5 text-[12px] font-mono-code text-[var(--text-muted)] whitespace-nowrap">{s.storage_location}</td>
                    <td className="px-5 text-[13px] tabular-nums text-[var(--text)] whitespace-nowrap">{s.records_matched}</td>
                    <td className="px-5 text-[12.5px] text-[var(--text-secondary)] whitespace-nowrap">
                      {s.erasure_capability.replace(/_/g, ' ').toLowerCase()}
                    </td>
                    <td className="px-5 whitespace-nowrap">
                      <InlineStatus tone={s.records_matched === 0 ? 'muted' : s.storage_type === 'backups' ? 'amber' : 'emerald'}>
                        {s.records_matched === 0 ? 'No match' : s.storage_type === 'backups' ? 'Manual review' : 'Found'}
                      </InlineStatus>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card padding="none">
        <div className="px-5 py-3.5 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-[14px] font-semibold text-[var(--text)]">Matched fields ({visibleFindings.length})</h3>
            <p className="text-[12px] text-[var(--text-muted)] mt-0.5">Exact match methods verified by the backend scanner (no name-only collisions).</p>
          </div>
          <div className="flex items-center gap-3">
            <div className="w-56">
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                leftIcon={<Search className="w-3.5 h-3.5" />}
                placeholder="Filter field or ref"
              />
            </div>
            <button
              type="button"
              onClick={() => navigate('erasure')}
              className="hidden sm:inline-flex items-center gap-1 text-[12.5px] text-[var(--text-secondary)] hover:text-[var(--text)] cursor-pointer whitespace-nowrap"
            >
              Erase data
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="h-9 border-b border-[var(--border)] bg-[var(--surface-elevated)]">
                {['Field', 'Store', 'Record reference', 'Match method', 'Purpose', 'Action'].map((h) => (
                  <th key={h} className="px-5 text-[12px] font-medium text-[var(--text-muted)] whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {visibleFindings.map((f, idx) => (
                <tr key={`${f.storage_type}-${f.record_ref}-${f.data_field}-${idx}`} className="h-11 hover:bg-[var(--surface-hover)]/60">
                  <td className="px-5 text-[13px] font-medium text-[var(--text)] whitespace-nowrap">{f.data_field}</td>
                  <td className="px-5 text-[12.5px] text-[var(--text-secondary)] whitespace-nowrap">
                    {STORE_LABELS[f.storage_type] ?? f.storage_type}
                  </td>
                  <td className="px-5 text-[12px] font-mono-code text-[var(--text-muted)] whitespace-nowrap">{f.record_ref}</td>
                  <td className="px-5 text-[12px] text-[var(--text-secondary)] whitespace-nowrap">{f.match_method}</td>
                  <td className="px-5 text-[12px] text-[var(--text-muted)] whitespace-nowrap">{f.processing_purpose}</td>
                  <td className="px-5 whitespace-nowrap">
                    <InlineStatus tone={f.erasure_capability === 'MANUAL_REVIEW' ? 'amber' : 'emerald'}>
                      {f.erasure_capability.replace(/_/g, ' ').toLowerCase()}
                    </InlineStatus>
                  </td>
                </tr>
              ))}
              {visibleFindings.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-[13px] text-[var(--text-muted)]">
                    {loading ? 'Scanning…' : 'No matching findings.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};
