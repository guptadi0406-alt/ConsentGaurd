import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import {
  fetchConsentHistory,
  fetchConsentSummary,
  fetchUserConsent,
  grantConsentApi,
  sendSeedMarketingSms,
  withdrawConsentApi,
  type BackendConsentEvent,
  type BackendConsentItem,
  type BackendConsentSummary,
  type MarketingSendResult,
} from '../lib/api';
import { formatDateTime } from '../lib/format';
import {
  Button,
  Card,
  InlineStatus,
  PageHeader,
  Select,
  Tabs,
} from '../components/ui/Primitives';
import { ConfirmDialog, Modal } from '../components/ui/Modal';

export const ConsentPage: React.FC = () => {
  const {
    customerOptions,
    selectedCustomerId,
    setSelectedCustomerId,
    liveApi,
    bumpRefresh,
    pushToast,
  } = useApp();

  const [tab, setTab] = useState<'portal' | 'summary' | 'test'>('portal');
  const [consents, setConsents] = useState<BackendConsentItem[]>([]);
  const [isMinor, setIsMinor] = useState(false);
  const [summary, setSummary] = useState<BackendConsentSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [updatingPurpose, setUpdatingPurpose] = useState<string | null>(null);

  const [historyModal, setHistoryModal] = useState<{ purpose: string; label: string } | null>(null);
  const [historyEvents, setHistoryEvents] = useState<BackendConsentEvent[]>([]);

  const [smsConfirmOpen, setSmsConfirmOpen] = useState(false);
  const [smsLoading, setSmsLoading] = useState(false);
  const [smsResult, setSmsResult] = useState<{
    ok: boolean;
    status: number;
    data: MarketingSendResult | null;
    error: string | null;
  } | null>(null);

  const loadData = useCallback(async (uid: string) => {
    setLoading(true);
    const [uRes, sRes] = await Promise.all([fetchUserConsent(uid), fetchConsentSummary()]);
    setLoading(false);
    if (uRes.ok && uRes.data) {
      setConsents(uRes.data.consents);
      setIsMinor(uRes.data.is_minor);
    }
    if (sRes.ok && sRes.data) setSummary(sRes.data);
  }, []);

  useEffect(() => {
    setSmsResult(null);
    void loadData(selectedCustomerId);
  }, [selectedCustomerId, loadData]);

  const handleConsentToggle = async (purpose: string, label: string, action: 'grant' | 'withdraw') => {
    setUpdatingPurpose(purpose);
    const res =
      action === 'grant'
        ? await grantConsentApi({ user_id: selectedCustomerId, purpose })
        : await withdrawConsentApi({ user_id: selectedCustomerId, purpose });
    setUpdatingPurpose(null);

    if (!res.ok) {
      pushToast({
        title: `Could not ${action} consent`,
        description: res.error ?? 'Backend rejected the request.',
        tone: 'error',
      });
      return;
    }

    await loadData(selectedCustomerId);
    bumpRefresh();
    pushToast({
      title: `${label} ${action === 'grant' ? 'granted' : 'withdrawn'}`,
      description: 'Preference updated and recorded in the audit ledger.',
      tone: 'success',
    });
  };

  const openHistory = async (purpose: string, label: string) => {
    setHistoryModal({ purpose, label });
    setHistoryEvents([]);
    const res = await fetchConsentHistory(selectedCustomerId, purpose);
    if (res.ok && res.data) setHistoryEvents(res.data.events);
  };

  const handleSendTestSms = async () => {
    setSmsConfirmOpen(false);
    setSmsLoading(true);
    const res = await sendSeedMarketingSms(selectedCustomerId);
    setSmsLoading(false);
    setSmsResult({ ok: res.ok, status: res.status, data: res.data, error: res.error });
    bumpRefresh();
    if (res.ok) {
      pushToast({
        title: `HTTP ${res.status}: SMS allowed`,
        description: 'Active marketing consent was verified server-side.',
        tone: 'success',
      });
    } else if (res.status === 403) {
      pushToast({
        title: 'HTTP 403: Blocked by consent middleware',
        description: res.error ?? 'Marketing consent is not granted.',
        tone: 'info',
      });
    } else {
      pushToast({
        title: `HTTP ${res.status || 'Network error'}`,
        description: res.error ?? 'Request failed',
        tone: 'error',
      });
    }
  };

  const marketingItem = consents.find((c) => c.purpose === 'marketing');

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Consent"
        subtitle="Manage purpose-level customer permissions and verify server-side enforcement."
        actions={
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
                  {u.name} ({u.id}){u.is_minor ? ' · Under 18' : ''}
                </option>
              ))}
          </Select>
        }
      />

      <Tabs
        active={tab}
        onChange={setTab}
        className="mb-5"
        tabs={[
          { id: 'portal', label: 'Customer choices' },
          { id: 'summary', label: 'Purpose totals' },
          { id: 'test', label: 'Live SMS check' },
        ]}
      />

      {tab === 'portal' && (
        <Card padding="none" className="max-w-[920px]">
          <div className="px-6 py-4 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[15px] font-semibold text-[var(--text)]">
                {selectedCustomerId}
                {isMinor && (
                  <span className="ml-2 text-[12px] font-normal text-[var(--warning)]">
                    Under 18 — parental consent enforced for marketing
                  </span>
                )}
              </div>
              <div className="text-[12.5px] text-[var(--text-muted)] mt-0.5">
                Changes take effect immediately across protected backend endpoints.
              </div>
            </div>
            <button
              type="button"
              onClick={() => setTab('test')}
              className="text-[12.5px] text-[var(--text-secondary)] hover:text-[var(--text)] cursor-pointer whitespace-nowrap"
            >
              Test marketing SMS →
            </button>
          </div>

          <div className="divide-y divide-[var(--border-subtle)]">
            {loading && consents.length === 0 ? (
              <div className="px-6 py-8 text-[13px] text-[var(--text-muted)]">Loading consent state…</div>
            ) : (
              consents.map((c) => (
                <div key={c.purpose} className="px-6 py-4.5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center flex-wrap gap-3">
                      <span className="text-[13.5px] font-medium text-[var(--text)]">{c.label}</span>
                      <InlineStatus
                        tone={c.status === 'granted' ? 'emerald' : c.status === 'withdrawn' ? 'red' : 'amber'}
                        className="text-[12px]"
                      >
                        {c.status === 'granted' ? 'Granted' : c.status === 'withdrawn' ? 'Withdrawn' : 'Pending'}
                      </InlineStatus>
                    </div>
                    <p className="text-[13px] text-[var(--text-secondary)] mt-1 leading-relaxed">{c.description}</p>
                    <div className="mt-1.5 flex items-center flex-wrap gap-x-3 gap-y-1 text-[12px] text-[var(--text-muted)]">
                      <span>Uses: {c.data_fields.join(', ')}</span>
                      {c.updated_at && <span>Updated {formatDateTime(c.updated_at)}</span>}
                      <button
                        type="button"
                        onClick={() => void openHistory(c.purpose, c.label)}
                        className="text-[var(--text-secondary)] hover:text-[var(--text)] hover:underline cursor-pointer"
                      >
                        History
                      </button>
                    </div>
                  </div>

                  <div
                    className="inline-flex items-center rounded-md border border-[var(--border)] bg-[var(--inset)] p-0.5 shrink-0"
                    role="group"
                    aria-label={`Controls for ${c.label}`}
                  >
                    <button
                      type="button"
                      disabled={updatingPurpose === c.purpose || c.status === 'granted'}
                      onClick={() => void handleConsentToggle(c.purpose, c.label, 'grant')}
                      className={`h-7 px-3 rounded-[5px] text-[12px] font-medium transition-colors cursor-pointer disabled:cursor-default ${
                        c.status === 'granted'
                          ? 'bg-[var(--surface)] text-[var(--accent-bright)] shadow-xs'
                          : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      Granted
                    </button>
                    <button
                      type="button"
                      disabled={updatingPurpose === c.purpose || c.status === 'withdrawn'}
                      onClick={() => void handleConsentToggle(c.purpose, c.label, 'withdraw')}
                      className={`h-7 px-3 rounded-[5px] text-[12px] font-medium transition-colors cursor-pointer disabled:cursor-default ${
                        c.status === 'withdrawn'
                          ? 'bg-[var(--surface)] text-[var(--danger)] shadow-xs'
                          : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      Withdrawn
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
      )}

      {tab === 'summary' && (
        <Card padding="none" className="max-w-[820px]">
          <div className="px-6 py-4 border-b border-[var(--border)]">
            <h3 className="text-[14px] font-semibold text-[var(--text)]">Live consent totals by purpose</h3>
            <p className="text-[12.5px] text-[var(--text-muted)] mt-0.5">
              {summary
                ? `${summary.recorded_consents} persisted rows · ${summary.total_events} historical events`
                : 'Loading summary…'}
            </p>
          </div>
          <div className="p-6 space-y-5">
            {summary &&
              Object.entries(summary.by_purpose).map(([purpose, counts]) => {
                const total = Math.max(1, counts.granted + counts.withdrawn + counts.pending);
                const gPct = (counts.granted / total) * 100;
                const wPct = (counts.withdrawn / total) * 100;
                const pPct = (counts.pending / total) * 100;
                return (
                  <div key={purpose} className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                      <span className="font-medium text-[var(--text)] capitalize">
                        {purpose.replace(/_/g, ' ')}
                      </span>
                      <div className="flex items-center gap-4 text-[12px] tabular-nums">
                        <span className="text-[var(--accent-bright)]">{counts.granted} granted</span>
                        <span className="text-[var(--danger)]">{counts.withdrawn} withdrawn</span>
                        <span className="text-[var(--warning)]">{counts.pending} pending</span>
                      </div>
                    </div>
                    <div className="h-2.5 w-full rounded-full overflow-hidden flex gap-0.5 bg-[var(--inset)]">
                      {gPct > 0 && <div className="h-full transition-all" style={{ width: `${gPct}%`, backgroundColor: 'var(--accent)' }} />}
                      {wPct > 0 && <div className="h-full transition-all" style={{ width: `${wPct}%`, backgroundColor: 'var(--danger-fill)' }} />}
                      {pPct > 0 && <div className="h-full transition-all" style={{ width: `${pPct}%`, backgroundColor: 'var(--warning-fill)' }} />}
                    </div>
                  </div>
                );
              })}
          </div>
        </Card>
      )}

      {tab === 'test' && (
        <Card className="max-w-[760px]">
          <div className="pb-4 border-b border-[var(--border)] flex items-center justify-between gap-3">
            <div>
              <h3 className="text-[14.5px] font-semibold text-[var(--text)]">Live marketing SMS enforcement</h3>
              <p className="text-[12.5px] text-[var(--text-muted)] mt-0.5">
                Calls <span className="font-mono-code">POST /api/marketing/send/{selectedCustomerId}</span> on the backend.
              </p>
            </div>
            <InlineStatus tone={liveApi.status === 'online' ? 'emerald' : 'muted'}>
              {liveApi.status === 'online' ? 'Connected' : 'Offline'}
            </InlineStatus>
          </div>

          <dl className="divide-y divide-[var(--border-subtle)] text-[13px] my-2">
            <div className="py-3 flex justify-between gap-4">
              <dt className="text-[var(--text-muted)]">Customer</dt>
              <dd className="text-[var(--text)] tabular-nums">{selectedCustomerId}</dd>
            </div>
            <div className="py-3 flex justify-between gap-4">
              <dt className="text-[var(--text-muted)]">Server marketing consent</dt>
              <dd>
                <InlineStatus
                  tone={
                    marketingItem?.status === 'granted'
                      ? 'emerald'
                      : marketingItem?.status === 'withdrawn'
                        ? 'red'
                        : 'amber'
                  }
                >
                  {marketingItem?.status === 'granted'
                    ? 'Granted (expected 200)'
                    : marketingItem?.status === 'withdrawn'
                      ? 'Withdrawn (expected 403)'
                      : 'Pending / missing (expected 403)'}
                </InlineStatus>
              </dd>
            </div>
          </dl>

          <Button variant="primary" loading={smsLoading} onClick={() => setSmsConfirmOpen(true)} className="mt-3">
            Send test marketing SMS
          </Button>

          {smsResult && (
            <div className="mt-5 pt-4 border-t border-[var(--border)]">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-[12.5px] font-medium text-[var(--text)]">
                  Response: HTTP {smsResult.status || 'Network error'}
                </span>
                <InlineStatus tone={smsResult.status === 403 ? 'emerald' : smsResult.ok ? 'amber' : 'red'} className="text-[12px]">
                  {smsResult.status === 403
                    ? 'Blocked by server middleware'
                    : smsResult.ok
                      ? 'Allowed (consent granted)'
                      : 'Error'}
                </InlineStatus>
              </div>
              <pre className="rounded-md border border-[var(--border)] bg-[var(--inset)] p-3 font-mono-code text-[11.5px] text-[var(--text-secondary)] overflow-x-auto">
                {smsResult.error ? smsResult.error : JSON.stringify(smsResult.data, null, 2)}
              </pre>
            </div>
          )}
        </Card>
      )}

      <ConfirmDialog
        open={smsConfirmOpen}
        onClose={() => setSmsConfirmOpen(false)}
        onConfirm={() => void handleSendTestSms()}
        title="Test marketing SMS endpoint?"
        confirmLabel="Send request"
        description={
          <>
            Calls <span className="font-mono-code">POST /api/marketing/send/{selectedCustomerId}</span>. Blocked requests return HTTP 403 and log a blocked audit event.
          </>
        }
      />

      <Modal
        open={historyModal !== null}
        onClose={() => setHistoryModal(null)}
        title="Consent history"
        subtitle={historyModal ? `${selectedCustomerId} · ${historyModal.label}` : undefined}
        size="md"
      >
        <div className="divide-y divide-[var(--border-subtle)]">
          {historyEvents.length === 0 ? (
            <p className="py-6 text-center text-[13px] text-[var(--text-muted)]">No historical events yet.</p>
          ) : (
            historyEvents.map((ev) => (
              <div key={ev.id} className="py-3 flex items-start justify-between gap-3">
                <div>
                  <p className="text-[13px] text-[var(--text)]">{ev.reason || ev.event_type}</p>
                  <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5 tabular-nums">
                    {formatDateTime(ev.created_at)} · actor: {ev.actor}
                  </p>
                </div>
                <InlineStatus tone={ev.new_status === 'granted' ? 'emerald' : ev.new_status === 'withdrawn' ? 'red' : 'amber'}>
                  {ev.new_status}
                </InlineStatus>
              </div>
            ))
          )}
        </div>
      </Modal>
    </div>
  );
};
