import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  fetchUserLineage,
  refreshUserLineage,
  type BackendLineageNode,
  type BackendLineageResult,
} from '../lib/api';
import { formatDateTime } from '../lib/format';
import { Button, Card, InlineStatus, PageHeader, Select } from '../components/ui/Primitives';

export const DataLineagePage: React.FC = () => {
  const { customerOptions, selectedCustomerId, setSelectedCustomerId, navigate, bumpRefresh, pushToast } = useApp();
  const [data, setData] = useState<BackendLineageResult | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (uid: string) => {
    setLoading(true);
    const res = await fetchUserLineage(uid);
    setLoading(false);
    if (res.ok && res.data) {
      setData(res.data);
      const firstStore = res.data.graph.nodes.find((n) => n.kind === 'storage');
      setSelectedNodeId((curr) =>
        curr && res.data!.graph.nodes.some((n) => n.id === curr) ? curr : firstStore?.id ?? null
      );
    } else {
      pushToast({ title: 'Lineage load failed', description: res.error ?? 'Error', tone: 'error' });
    }
  }, [pushToast]);

  useEffect(() => {
    void load(selectedCustomerId);
  }, [selectedCustomerId, load]);

  const handleRefresh = async () => {
    setRefreshing(true);
    const res = await refreshUserLineage(selectedCustomerId);
    setRefreshing(false);
    if (res.ok && res.data) {
      setData(res.data);
      bumpRefresh();
      pushToast({
        title: 'Lineage refreshed',
        description: `${res.data.storage_nodes_count} active storage nodes mapped.`,
        tone: 'success',
      });
    } else {
      pushToast({ title: 'Refresh failed', description: res.error ?? 'Error', tone: 'error' });
    }
  };

  const storageNodes = (data?.graph.nodes ?? []).filter((n) => n.kind === 'storage');
  const primaryNodes = storageNodes.filter((n) => (n.storage_type ?? '').startsWith('sqlite_'));
  const downstreamNodes = storageNodes.filter((n) => !(n.storage_type ?? '').startsWith('sqlite_'));
  const activeNode: BackendLineageNode | undefined =
    storageNodes.find((n) => n.id === selectedNodeId) ?? storageNodes[0];

  const rowHeight = 52;
  const maxRows = Math.max(primaryNodes.length, downstreamNodes.length, 1);
  const svgH = Math.max(260, 72 + maxRows * rowHeight);
  const midY = svgH / 2;

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Data lineage"
        subtitle="Live graph generated strictly from persisted backend discovery results."
        actions={
          <>
            <Select value={selectedCustomerId} onChange={(e) => setSelectedCustomerId(e.target.value)}>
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
            <Button variant="secondary" onClick={() => navigate('discovery', selectedCustomerId)}>
              Field inventory
            </Button>
            <Button variant="primary" loading={refreshing} onClick={() => void handleRefresh()}>
              Refresh lineage
            </Button>
          </>
        }
      />

      <Card className="mb-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4">
          <div>
            <h3 className="text-[14px] font-semibold text-[var(--text)]">Flow map — {selectedCustomerId}</h3>
            <p className="text-[12.5px] text-[var(--text-muted)] mt-0.5">
              Only storage layers containing actual records appear below (zero invented nodes).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11.5px] text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[var(--accent)]" />
              Auto-erasable / anonymisable
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[var(--warning-fill)]" />
              Manual review (backups)
            </span>
            <span className="font-mono-code">
              {data ? `${data.storage_nodes_count} stores · ${data.total_lineage_rows} field links` : loading ? 'Loading…' : '—'}
            </span>
          </div>
        </div>

        <div className="rounded-md border border-[var(--border)] bg-[var(--inset)] cg-subtle-grid p-4 overflow-x-auto">
          {storageNodes.length === 0 ? (
            <div className="py-10 text-center text-[13px] text-[var(--text-muted)]">
              {loading ? 'Loading graph from backend…' : 'No active personal data nodes found for this customer.'}
            </div>
          ) : (
            <div className="min-w-[820px]">
              <svg
                viewBox={`0 0 920 ${svgH}`}
                className="w-full h-auto block"
                style={{ fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif' }}
              >
                <defs>
                  <marker id="lin-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="var(--text-muted)" fillOpacity="0.6" />
                  </marker>
                </defs>

                <text x="95" y="20" textAnchor="middle" fill="var(--text-muted)" fontSize="11" fontWeight="500">Customer</text>
                <text x="330" y="20" textAnchor="middle" fill="var(--text-muted)" fontSize="11" fontWeight="500">SQLite primary stores</text>
                <text x="565" y="20" textAnchor="middle" fill="var(--text-muted)" fontSize="11" fontWeight="500">Application</text>
                <text x="805" y="20" textAnchor="middle" fill="var(--text-muted)" fontSize="11" fontWeight="500">Downstream copies</text>

                {/* Connectors: Customer -> Primary (or Erased placeholder) */}
                {primaryNodes.length === 0 ? (
                  <g>
                    <path
                      d={`M 176 ${midY} L 238 ${midY}`}
                      stroke="var(--text-muted)"
                      strokeWidth="1.25"
                      strokeDasharray="4 4"
                      strokeOpacity="0.5"
                      fill="none"
                      markerEnd="url(#lin-arrow)"
                    />
                    <path
                      d={`M 422 ${midY} L 488 ${midY}`}
                      stroke="var(--text-muted)"
                      strokeWidth="1.25"
                      strokeDasharray="4 4"
                      strokeOpacity="0.5"
                      fill="none"
                      markerEnd="url(#lin-arrow)"
                    />
                    <g transform={`translate(240, ${midY - 22})`}>
                      <rect
                        width="182"
                        height="44"
                        rx="7"
                        fill="var(--surface)"
                        stroke="var(--border)"
                        strokeDasharray="4 4"
                        strokeWidth="1.1"
                      />
                      <text x="91" y="20" textAnchor="middle" fill="var(--text-secondary)" fontSize="11.5" fontWeight="500">
                        0 primary records
                      </text>
                      <text x="91" y="34" textAnchor="middle" fill="var(--text-muted)" fontSize="10">
                        Erased / anonymised in SQLite
                      </text>
                    </g>
                  </g>
                ) : (
                  primaryNodes.map((n, idx) => {
                    const y = 58 + idx * rowHeight;
                    const active = n.id === activeNode?.id || n.id === hoveredNodeId;
                    const d = `M 176 ${midY} C 208 ${midY}, 206 ${y}, 238 ${y}`;
                    return (
                      <g key={`e1-${n.id}`}>
                        <path
                          d={d}
                          stroke={active ? 'var(--accent)' : 'var(--text-muted)'}
                          strokeWidth={active ? 1.8 : 1.25}
                          strokeOpacity={active ? 0.85 : 0.35}
                          fill="none"
                          markerEnd="url(#lin-arrow)"
                        />
                        <path
                          d={d}
                          className="cg-flow-line"
                          stroke="var(--accent)"
                          strokeWidth={active ? 2 : 1.2}
                          strokeOpacity={active ? 0.95 : 0.55}
                          fill="none"
                        />
                      </g>
                    );
                  })
                )}

                {/* Connectors: Primary -> App hub */}
                {primaryNodes.map((n, idx) => {
                  const y = 58 + idx * rowHeight;
                  const active = n.id === activeNode?.id || n.id === hoveredNodeId;
                  const d = `M 422 ${y} C 454 ${y}, 456 ${midY}, 488 ${midY}`;
                  return (
                    <g key={`e2-${n.id}`}>
                      <path
                        d={d}
                        stroke={active ? 'var(--accent)' : 'var(--text-muted)'}
                        strokeWidth={active ? 1.8 : 1.2}
                        strokeOpacity={active ? 0.85 : 0.35}
                        fill="none"
                      />
                      <path
                        d={d}
                        className="cg-flow-line"
                        stroke="var(--accent)"
                        strokeWidth={active ? 2 : 1.2}
                        strokeOpacity={active ? 0.95 : 0.5}
                        fill="none"
                      />
                    </g>
                  );
                })}

                {/* Connectors: App hub -> Downstream */}
                {downstreamNodes.map((n, idx) => {
                  const y = 58 + idx * rowHeight;
                  const active = n.id === activeNode?.id || n.id === hoveredNodeId;
                  const color = n.storage_type === 'backups' ? 'var(--warning-fill)' : 'var(--accent)';
                  const d = `M 642 ${midY} C 674 ${midY}, 674 ${y}, 706 ${y}`;
                  return (
                    <g key={`e3-${n.id}`}>
                      <path
                        d={d}
                        stroke={active ? color : 'var(--text-muted)'}
                        strokeWidth={active ? 1.9 : 1.3}
                        strokeOpacity={active ? 0.9 : 0.4}
                        fill="none"
                        markerEnd="url(#lin-arrow)"
                      />
                      <path
                        d={d}
                        className="cg-flow-line"
                        stroke={color}
                        strokeWidth={active ? 2.1 : 1.3}
                        strokeOpacity={active ? 0.95 : 0.65}
                        fill="none"
                      />
                    </g>
                  );
                })}

                {/* Subject node */}
                <g transform={`translate(14, ${midY - 38})`}>
                  <rect width="162" height="76" rx="8" fill="var(--surface)" stroke="var(--border-strong)" strokeWidth="1.1" />
                  <text x="14" y="27" fill="var(--text-muted)" fontSize="11">Subject</text>
                  <text x="14" y="47" fill="var(--text)" fontSize="13.5" fontWeight="600">{selectedCustomerId}</text>
                  <text x="14" y="64" fill="var(--text-muted)" fontSize="10.5">{storageNodes.length} active layers</text>
                </g>

                {/* Primary nodes */}
                {primaryNodes.map((n, idx) => {
                  const y = 36 + idx * rowHeight;
                  const isSel = n.id === activeNode?.id;
                  return (
                    <g
                      key={n.id}
                      transform={`translate(240, ${y})`}
                      onClick={() => setSelectedNodeId(n.id)}
                      onMouseEnter={() => setHoveredNodeId(n.id)}
                      onMouseLeave={() => setHoveredNodeId(null)}
                      className="cursor-pointer"
                    >
                      <rect
                        width="182"
                        height="44"
                        rx="7"
                        fill="var(--surface)"
                        stroke={isSel ? 'var(--accent)' : 'var(--border-strong)'}
                        strokeWidth={isSel ? 1.8 : 1}
                      />
                      <circle cx="14" cy="22" r="3" fill="var(--accent)" />
                      <text x="25" y="20" fill="var(--text)" fontSize="11.5" fontWeight="500">{n.label.replace('shop.db:', '')}</text>
                      <text x="25" y="34" fill="var(--text-muted)" fontSize="10">{n.purpose}</text>
                      <text x="170" y="26" textAnchor="end" fill="var(--text)" fontSize="12" fontWeight="600">{n.records}</text>
                    </g>
                  );
                })}

                {/* App services hub */}
                <g transform={`translate(490, ${midY - 34})`}>
                  <rect width="152" height="68" rx="8" fill="var(--surface)" stroke="var(--border-strong)" strokeWidth="1.1" />
                  <text x="14" y="27" fill="var(--text)" fontSize="12.5" fontWeight="600">ConsentGuard API</text>
                  <text x="14" y="46" fill="var(--text-muted)" fontSize="10.5">{downstreamNodes.length} downstream</text>
                </g>

                {/* Downstream nodes */}
                {downstreamNodes.map((n, idx) => {
                  const y = 36 + idx * rowHeight;
                  const isSel = n.id === activeNode?.id;
                  const isBackup = n.storage_type === 'backups';
                  return (
                    <g
                      key={n.id}
                      transform={`translate(708, ${y})`}
                      onClick={() => setSelectedNodeId(n.id)}
                      onMouseEnter={() => setHoveredNodeId(n.id)}
                      onMouseLeave={() => setHoveredNodeId(null)}
                      className="cursor-pointer"
                    >
                      <rect
                        width="198"
                        height="44"
                        rx="7"
                        fill="var(--surface)"
                        stroke={isSel ? (isBackup ? 'var(--warning-fill)' : 'var(--accent)') : 'var(--border-strong)'}
                        strokeWidth={isSel ? 1.8 : 1}
                      />
                      <circle cx="14" cy="22" r="3" fill={isBackup ? 'var(--warning-fill)' : 'var(--accent)'} />
                      <text x="25" y="20" fill="var(--text)" fontSize="11.5" fontWeight="500">{n.storage_type}</text>
                      <text x="25" y="34" fill="var(--text-muted)" fontSize="9.5">{n.label.replace('data/', '').slice(0, 26)}</text>
                      <text x="186" y="26" textAnchor="end" fill="var(--text)" fontSize="12" fontWeight="600">{n.records}</text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {activeNode && (
          <Card className="lg:col-span-5">
            <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-[var(--border)]">
              <div>
                <h3 className="text-[14px] font-semibold text-[var(--text)]">{activeNode.storage_type}</h3>
                <p className="text-[12px] font-mono-code text-[var(--text-muted)] mt-0.5">{activeNode.label}</p>
              </div>
              <InlineStatus tone={activeNode.storage_type === 'backups' ? 'amber' : 'emerald'}>
                {activeNode.records} records
              </InlineStatus>
            </div>
            <dl className="divide-y divide-[var(--border-subtle)] text-[13px] mt-1">
              {[
                ['Purpose', activeNode.purpose ?? '—'],
                ['Retention', activeNode.retention_period ?? '—'],
                ['Erasure method', activeNode.erasure_capability ?? '—'],
                ['Verification', activeNode.verification_status ?? '—'],
                ['Fields', (activeNode.fields ?? []).join(', ') || '—'],
                ['Last scanned', formatDateTime(activeNode.last_scanned_at)],
              ].map(([k, v]) => (
                <div key={k} className="py-2.5 flex flex-col sm:flex-row sm:justify-between gap-1 sm:gap-4">
                  <dt className="text-[var(--text-muted)] shrink-0">{k}</dt>
                  <dd className="text-[var(--text)] sm:text-right">{v}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-4 pt-3 border-t border-[var(--border)] flex justify-end">
              <button
                type="button"
                onClick={() => navigate('discovery', selectedCustomerId)}
                className="inline-flex items-center gap-1 text-[12.5px] text-[var(--text-secondary)] hover:text-[var(--text)] cursor-pointer"
              >
                Inspect matched fields
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          </Card>
        )}

        <Card padding="none" className={activeNode ? 'lg:col-span-7' : 'lg:col-span-12'}>
          <div className="px-5 py-3.5 border-b border-[var(--border)]">
            <h3 className="text-[14px] font-semibold text-[var(--text)]">Mapped edges ({data?.graph.edges.length ?? 0})</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="h-9 border-b border-[var(--border)] bg-[var(--surface-elevated)]">
                  {['Source', 'Target', 'Relationship'].map((h) => (
                    <th key={h} className="px-5 text-[12px] font-medium text-[var(--text-muted)]">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {(data?.graph.edges ?? []).map((e, i) => (
                  <tr key={i} className="h-11 hover:bg-[var(--surface-hover)]/60">
                    <td className="px-5 text-[12px] font-mono-code text-[var(--text-secondary)] whitespace-nowrap">{e.source}</td>
                    <td className="px-5 text-[12px] font-mono-code text-[var(--text)] whitespace-nowrap">{e.target}</td>
                    <td className="px-5 text-[12.5px] text-[var(--text-muted)] whitespace-nowrap">{e.relation.replace(/_/g, ' ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </div>
  );
};
