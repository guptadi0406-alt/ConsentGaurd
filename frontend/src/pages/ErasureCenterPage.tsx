import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, Download, Trash2, XCircle } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  createErasureRequest,
  erasureCertificatePdfUrl,
  executeErasureRequest,
  fetchErasureDetail,
  fetchErasureRequests,
  type BackendErasureRequest,
} from '../lib/api';
import { formatDateTime } from '../lib/format';
import {
  Button,
  Card,
  CardHeader,
  DraftBadge,
  InlineStatus,
  Input,
  MetricCard,
  PageHeader,
  Select,
} from '../components/ui/Primitives';
import { ConfirmDialog, Modal } from '../components/ui/Modal';

export const ErasureCenterPage: React.FC = () => {
  const { customerOptions, routeParam, bumpRefresh, pushToast } = useApp();

  const [requests, setRequests] = useState<BackendErasureRequest[]>([]);
  const [selected, setSelected] = useState<BackendErasureRequest | null>(null);
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [newUserId, setNewUserId] = useState('user_402');
  const [newReason, setNewReason] = useState('Customer requested right to erasure');
  const [creating, setCreating] = useState(false);

  const [confirmExecOpen, setConfirmExecOpen] = useState(false);
  const [executing, setExecuting] = useState(false);

  const loadList = useCallback(async (focusId?: string | null) => {
    setLoading(true);
    const res = await fetchErasureRequests();
    setLoading(false);
    if (!res.ok) {
      pushToast({ title: 'Failed to load erasure requests', description: res.error ?? 'Error', tone: 'error' });
      return;
    }
    const list = res.data ?? [];
    setRequests(list);
    const targetId = focusId ?? routeParam ?? selected?.id ?? list[0]?.id ?? null;
    if (targetId) {
      const det = await fetchErasureDetail(targetId);
      if (det.ok && det.data) setSelected(det.data);
    } else {
      setSelected(null);
    }
  }, [routeParam, selected?.id, pushToast]);

  useEffect(() => {
    void loadList(routeParam);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeParam]);

  const selectRequest = async (rid: string) => {
    const det = await fetchErasureDetail(rid);
    if (det.ok && det.data) setSelected(det.data);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    const res = await createErasureRequest(newUserId, newReason);
    setCreating(false);
    if (!res.ok || !res.data) {
      pushToast({ title: 'Could not create request', description: res.error ?? 'Error', tone: 'error' });
      return;
    }
    setCreateOpen(false);
    bumpRefresh();
    pushToast({
      title: `Created ${res.data.id}`,
      description: `Deletion plan built from live scan for ${res.data.user_id}.`,
      tone: 'success',
    });
    await loadList(res.data.id);
  };

  const handleExecute = async () => {
    if (!selected) return;
    setConfirmExecOpen(false);
    setExecuting(true);
    const res = await executeErasureRequest(selected.id);
    setExecuting(false);
    if (!res.ok || !res.data) {
      pushToast({ title: 'Execution failed', description: res.error ?? 'Error', tone: 'error' });
      return;
    }
    setSelected(res.data);
    bumpRefresh();
    await loadList(res.data.id);
    pushToast({
      title: `Execution finished: ${res.data.status}`,
      description: `Deleted ${res.data.summary?.records_deleted ?? 0}, anonymised ${res.data.summary?.records_anonymised ?? 0}.`,
      tone: res.data.status === 'FAILED' ? 'error' : res.data.status === 'PARTIAL_MANUAL_REVIEW' ? 'warning' : 'success',
    });
  };

  const toneForStatus = (s: string) => {
    if (s === 'COMPLETED') return 'emerald' as const;
    if (s === 'FAILED') return 'red' as const;
    if (s === 'PARTIAL_MANUAL_REVIEW' || s === 'MANUAL_REVIEW') return 'amber' as const;
    if (s === 'EXECUTING') return 'blue' as const;
    return 'muted' as const;
  };

  const counts = {
    total: requests.length,
    pending: requests.filter((r) => r.status === 'REQUESTED' || r.status === 'PLANNED' || r.status === 'EXECUTING').length,
    partial: requests.filter((r) => r.status === 'PARTIAL_MANUAL_REVIEW').length,
    completed: requests.filter((r) => r.status === 'COMPLETED').length,
    failed: requests.filter((r) => r.status === 'FAILED').length,
  };

  const stageStep = (() => {
    if (!selected) return 0;
    if (selected.status === 'REQUESTED') return 1;
    if (selected.status === 'PLANNED') return 3;
    if (selected.status === 'EXECUTING') return 4;
    if (selected.status === 'FAILED') return 4;
    if (selected.status === 'PARTIAL_MANUAL_REVIEW' || selected.status === 'COMPLETED') return 6;
    return 1;
  })();

  const canDownloadCert =
    selected && (selected.status === 'COMPLETED' || selected.status === 'PARTIAL_MANUAL_REVIEW');

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Erasure requests"
        subtitle="Create real erasure plans, execute atomic deletion/anonymisation, and download verified PDF certificates."
        actions={
          <Button variant="primary" onClick={() => setCreateOpen(true)}>
            New erasure request
          </Button>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-5">
        <MetricCard label="Total" value={counts.total} icon={<Trash2 className="w-3.5 h-3.5" />} accent="neutral" />
        <MetricCard label="Planned / active" value={counts.pending} icon={<Clock className="w-3.5 h-3.5" />} accent="blue" />
        <MetricCard label="Manual review" value={counts.partial} icon={<AlertCircle className="w-3.5 h-3.5" />} accent={counts.partial > 0 ? 'amber' : 'neutral'} />
        <MetricCard label="Completed" value={counts.completed} icon={<CheckCircle2 className="w-3.5 h-3.5" />} accent="emerald" />
        <MetricCard label="Failed" value={counts.failed} icon={<XCircle className="w-3.5 h-3.5" />} accent={counts.failed > 0 ? 'red' : 'neutral'} />
      </div>

      <Card padding="none" className="mb-5">
        <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
          <h3 className="text-[14px] font-semibold text-[var(--text)]">Requests</h3>
          {loading && <span className="text-[12px] text-[var(--text-muted)]">Loading…</span>}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="h-9 border-b border-[var(--border)] bg-[var(--surface-elevated)]">
                {['Request ID', 'Customer', 'Requested', 'Deleted / Anonymised', 'Status'].map((h) => (
                  <th key={h} className="px-5 text-[12px] font-medium text-[var(--text-muted)] whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {requests.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-[13px] text-[var(--text-muted)]">
                    No erasure requests yet. Click &ldquo;New erasure request&rdquo; to plan one against live storage.
                  </td>
                </tr>
              ) : (
                requests.map((r) => {
                  const active = selected?.id === r.id;
                  return (
                    <tr
                      key={r.id}
                      onClick={() => void selectRequest(r.id)}
                      className={`h-12 cursor-pointer transition-colors ${active ? 'bg-[var(--nav-active)]' : 'hover:bg-[var(--surface-hover)]'}`}
                    >
                      <td className="px-5 text-[13px] font-medium text-[var(--text)] tabular-nums whitespace-nowrap">{r.id}</td>
                      <td className="px-5 text-[13px] text-[var(--text-secondary)] tabular-nums whitespace-nowrap">{r.user_id}</td>
                      <td className="px-5 text-[12.5px] text-[var(--text-muted)] tabular-nums whitespace-nowrap">{formatDateTime(r.requested_at)}</td>
                      <td className="px-5 text-[12.5px] text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                        {r.summary ? `${r.summary.records_deleted} del · ${r.summary.records_anonymised} anon` : 'Planned'}
                      </td>
                      <td className="px-5 whitespace-nowrap">
                        <InlineStatus tone={toneForStatus(r.status)}>
                          {r.status.replace(/_/g, ' ')}
                        </InlineStatus>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {selected && (
        <Card>
          <CardHeader
            title={`${selected.id} — ${selected.user_id}`}
            description={selected.reason ?? undefined}
            action={
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="danger"
                  size="xs"
                  loading={executing}
                  disabled={selected.status === 'COMPLETED'}
                  onClick={() => setConfirmExecOpen(true)}
                >
                  Execute erasure
                </Button>
                {canDownloadCert && (
                  <a
                    href={erasureCertificatePdfUrl(selected.id)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-[var(--border-strong)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[12px] font-medium text-[var(--text)]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    PDF certificate
                  </a>
                )}
              </div>
            }
          />

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pb-5 mb-5 border-b border-[var(--border)]">
            {['Received', 'Discovery', 'Plan', 'Execution', 'Verification', 'Certificate'].map((label, idx) => {
              const step = idx + 1;
              const isDone = step < stageStep || (step === 6 && canDownloadCert);
              const isCurrent = step === stageStep && !canDownloadCert;
              const isFailed = isCurrent && selected.status === 'FAILED';
              return (
                <div
                  key={label}
                  className="pt-2 border-t-2"
                  style={{
                    borderColor: isFailed
                      ? 'var(--danger-fill)'
                      : isDone
                        ? 'var(--accent)'
                        : isCurrent
                          ? 'var(--warning-fill)'
                          : 'var(--border)',
                  }}
                >
                  <div className="text-[11px] text-[var(--text-muted)] tabular-nums">Step {step}</div>
                  <div className={`text-[12.5px] mt-0.5 ${isDone || isCurrent ? 'font-medium text-[var(--text)]' : 'text-[var(--text-muted)]'}`}>
                    {label}
                  </div>
                </div>
              );
            })}
          </div>

          <h4 className="text-[13px] font-semibold text-[var(--text)] mb-2">Per-store tasks</h4>
          <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border)] mb-5">
            {(selected.tasks ?? []).map((t) => (
              <div key={t.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-[var(--text)]">
                    {t.storage_type}
                    <span className="ml-2 text-[12px] font-normal font-mono-code text-[var(--text-muted)]">{t.storage_location}</span>
                  </div>
                  <div className="text-[12px] text-[var(--text-muted)] mt-0.5">
                    {t.action.replace(/_/g, ' ').toLowerCase()}
                    {t.error_message ? ` · ${t.error_message}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-4 shrink-0">
                  <span className="text-[12px] tabular-nums text-[var(--text-muted)]">
                    {t.records_matched} hit · {t.records_deleted} del · {t.records_anonymised} anon
                  </span>
                  <InlineStatus tone={toneForStatus(t.status)}>
                    {t.status.replace(/_/g, ' ')}
                  </InlineStatus>
                </div>
              </div>
            ))}
          </div>

          <div className="pt-4 border-t border-[var(--border)] flex flex-col md:flex-row md:items-center justify-between gap-4">
            <p className="text-[12.5px] text-[var(--text-secondary)]">
              {selected.verification
                ? `Verification: ${selected.verification.verification_status} (${selected.verification.mutable_residuals.length} mutable residuals, ${selected.verification.backup_residuals_manual_review.length} backup manual review).`
                : 'Awaiting execution against backend storage.'}
            </p>
            <DraftBadge />
          </div>
        </Card>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New erasure request"
        subtitle="Runs live discovery first and builds a per-store deletion plan."
        footer={
          <>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button variant="primary" type="submit" form="erasure-create-form" loading={creating}>Create plan</Button>
          </>
        }
      >
        <form id="erasure-create-form" onSubmit={(e) => void handleCreate(e)} className="space-y-4">
          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">Customer</label>
            <Select className="w-full" value={newUserId} onChange={(e) => setNewUserId(e.target.value)}>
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
          </div>
          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">Reason</label>
            <Input value={newReason} onChange={(e) => setNewReason(e.target.value)} required />
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={confirmExecOpen && selected !== null}
        onClose={() => setConfirmExecOpen(false)}
        onConfirm={() => void handleExecute()}
        tone="danger"
        title={`Execute erasure for ${selected?.user_id}?`}
        confirmLabel="Execute on backend"
        description={
          <>
            This modifies real records in <strong>shop.db</strong>, <strong>logs/</strong>, and <strong>data/</strong> for{' '}
            <strong>{selected?.user_id}</strong> only (unrelated customers are preserved). A pre-erasure file snapshot is saved under{' '}
            <span className="font-mono-code">backend/runtime/backup_snapshots/</span>. Backups stay flagged as MANUAL_REVIEW.
          </>
        }
      />
    </div>
  );
};
