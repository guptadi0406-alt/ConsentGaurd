import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import {
  fetchConsentFairnessAudit,
  fetchConsentHistory,
  fetchConsentSummary,
  fetchUserConsent,
  grantConsentApi,
  parseMiddlewareTrace,
  sendSeedMarketingSms,
  withdrawConsentApi,
  type BackendConsentEvent,
  type BackendConsentFairnessAudit,
  type BackendConsentItem,
  type BackendConsentSummary,
  type MarketingSendResult,
  type MiddlewareTrace,
} from '../lib/api';
import { MiddlewareTracePanel } from '../components/MiddlewareTracePanel';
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

const HI_PURPOSES: Record<string, { label: string; description: string; fields: string }> = {
  order_fulfilment: {
    label: 'ऑर्डर डिलीवरी (Order Fulfilment)',
    description: 'खरीदे गए सामान को आपके पते पर पहुँचाने के लिए ऑर्डर, पता और फ़ोन नंबर का उपयोग करें।',
    fields: 'नाम, डिलीवरी पता, फ़ोन नंबर, पिनकोड, ऑर्डर इतिहास',
  },
  customer_support: {
    label: 'ग्राहक सहायता (Customer Support)',
    description: 'आपके सहायता अनुरोधों और शिकायतों को हल करने के लिए संपर्क जानकारी और संदेश का उपयोग करें।',
    fields: 'नाम, ईमेल, फ़ोन नंबर, टिकट संदेश',
  },
  marketing: {
    label: 'मार्केटिंग संदेश (Marketing)',
    description: 'प्रचार संदेश, ऑफ़र और त्योहार संबंधी अपडेट SMS या ईमेल द्वारा भेजें।',
    fields: 'नाम, ईमेल, फ़ोन नंबर, श्रेणी',
  },
  analytics: {
    label: 'विश्लेषण और सुधार (Analytics)',
    description: 'ऐप के उपयोग, डिवाइस और पसंद को समझकर अनुभव बेहतर बनाने की अनुमति दें।',
    fields: 'ग्राहक आईडी, डिवाइस, शहर, ईवेंट',
  },
  third_party_sharing: {
    label: 'तीसरे पक्ष से साझाकरण (Third-Party Sharing)',
    description: 'केवल सीमित संपर्क जानकारी अधिकृत बाहरी भागीदारों के साथ साझा करें।',
    fields: 'नाम, शहर, पिनकोड, फ़ोन नंबर',
  },
};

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
  const [lang, setLang] = useState<'en' | 'hi'>('en');
  const [consents, setConsents] = useState<BackendConsentItem[]>([]);
  const [isMinor, setIsMinor] = useState(false);
  const [summary, setSummary] = useState<BackendConsentSummary | null>(null);
  const [fairness, setFairness] = useState<BackendConsentFairnessAudit | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [pendingChange, setPendingChange] = useState<{
    purpose: string;
    label: string;
    action: 'grant' | 'withdraw';
  } | null>(null);

  const [historyModal, setHistoryModal] = useState<{ purpose: string; label: string } | null>(null);
  const [historyEvents, setHistoryEvents] = useState<BackendConsentEvent[]>([]);

  const [smsConfirmOpen, setSmsConfirmOpen] = useState(false);
  const [smsLoading, setSmsLoading] = useState(false);
  const [smsResult, setSmsResult] = useState<{
    ok: boolean;
    status: number;
    data: MarketingSendResult | null;
    error: string | null;
    trace: MiddlewareTrace | null;
  } | null>(null);

  const loadData = useCallback(async (uid: string) => {
    setLoading(true);
    const [uRes, sRes, fRes] = await Promise.all([
      fetchUserConsent(uid),
      fetchConsentSummary(),
      fetchConsentFairnessAudit(),
    ]);
    setLoading(false);
    if (uRes.ok && uRes.data) {
      setConsents(uRes.data.consents);
      setIsMinor(uRes.data.is_minor);
    }
    if (sRes.ok && sRes.data) setSummary(sRes.data);
    if (fRes.ok && fRes.data) setFairness(fRes.data);
  }, []);

  useEffect(() => {
    setSmsResult(null);
    void loadData(selectedCustomerId);
  }, [selectedCustomerId, loadData]);

  const handleConfirmChange = async () => {
    if (!pendingChange) return;
    setBusy(true);
    const res =
      pendingChange.action === 'grant'
        ? await grantConsentApi({ user_id: selectedCustomerId, purpose: pendingChange.purpose })
        : await withdrawConsentApi({ user_id: selectedCustomerId, purpose: pendingChange.purpose });
    setBusy(false);

    if (!res.ok) {
      pushToast({
        title: `Could not ${pendingChange.action} consent`,
        description: res.error ?? 'Backend rejected the request.',
        tone: 'error',
      });
      setPendingChange(null);
      return;
    }

    // Re-read authoritative consent state from backend
    await loadData(selectedCustomerId);
    bumpRefresh();
    pushToast({
      title: `${pendingChange.label} ${pendingChange.action === 'grant' ? 'granted' : 'withdrawn'}`,
      description: 'Saved in SQLite and appended to the audit hash chain.',
      tone: 'success',
    });
    setPendingChange(null);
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
    setSmsResult({
      ok: res.ok,
      status: res.status,
      data: res.data,
      error: res.error,
      trace: parseMiddlewareTrace(res.headers),
    });
    void loadData(selectedCustomerId);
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
        subtitle="Server-enforced purpose permissions backed by /api/privacy/consent and SQLite."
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
        <div className="space-y-5 max-w-[920px]">
        <Card padding="none">
          <div className="px-6 py-4 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[15px] font-semibold text-[var(--text)]">
                {selectedCustomerId}
                {isMinor && (
                  <span className="ml-2 text-[12px] font-normal text-[var(--warning)]">
                    {lang === 'hi'
                      ? '18 वर्ष से कम — मार्केटिंग के लिए अभिभावक की सहमति आवश्यक'
                      : 'Under 18 — parental consent enforced for marketing'}
                  </span>
                )}
              </div>
              <div className="text-[12.5px] text-[var(--text-muted)] mt-0.5">
                {lang === 'hi'
                  ? 'बदलाव तुरंत SQLite में सहेजे जाते हैं और सुरक्षित API एंडपॉइंट्स पर लागू होते हैं।'
                  : 'Changes persist immediately to SQLite and affect protected backend endpoints.'}
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div
                role="group"
                aria-label="Notice language"
                className="inline-flex rounded-md border border-[var(--border)] bg-[var(--inset)] p-0.5 text-[12px]"
              >
                <button
                  type="button"
                  onClick={() => setLang('en')}
                  className={`px-2.5 py-1 rounded cursor-pointer transition-colors ${
                    lang === 'en' ? 'bg-[var(--surface)] text-[var(--text)] font-medium' : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  EN
                </button>
                <button
                  type="button"
                  onClick={() => setLang('hi')}
                  className={`px-2.5 py-1 rounded cursor-pointer transition-colors ${
                    lang === 'hi' ? 'bg-[var(--surface)] text-[var(--text)] font-medium' : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  हिंदी
                </button>
              </div>
              <button
                type="button"
                onClick={() => setTab('test')}
                className="text-[12.5px] text-[var(--text-secondary)] hover:text-[var(--text)] cursor-pointer whitespace-nowrap"
              >
                {lang === 'hi' ? 'मार्केटिंग SMS जाँचें →' : 'Test marketing SMS →'}
              </button>
            </div>
          </div>

          <div className="divide-y divide-[var(--border-subtle)]">
            {loading && consents.length === 0 ? (
              <div className="px-6 py-8 text-[13px] text-[var(--text-muted)]">
                {lang === 'hi' ? 'सहमति स्थिति लोड हो रही है…' : 'Loading consent state…'}
              </div>
            ) : (
              consents.map((c) => {
                const hi = HI_PURPOSES[c.purpose];
                const title = lang === 'hi' && hi ? hi.label : c.label;
                const desc = lang === 'hi' && hi ? hi.description : c.description;
                const fields = lang === 'hi' && hi ? hi.fields : c.data_fields.join(', ');
                const statusLabel =
                  lang === 'hi'
                    ? c.status === 'granted' ? 'दी गई' : c.status === 'withdrawn' ? 'वापस ली गई' : 'लंबित'
                    : c.status === 'granted' ? 'Granted' : c.status === 'withdrawn' ? 'Withdrawn' : 'Pending';
                return (
                <div key={c.purpose} className="px-6 py-4.5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center flex-wrap gap-3">
                      <span className="text-[13.5px] font-medium text-[var(--text)]">{title}</span>
                      <InlineStatus
                        tone={c.status === 'granted' ? 'emerald' : c.status === 'withdrawn' ? 'red' : 'amber'}
                        className="text-[12px]"
                      >
                        {statusLabel}
                      </InlineStatus>
                    </div>
                    <p className="text-[13px] text-[var(--text-secondary)] mt-1 leading-relaxed">{desc}</p>
                    <div className="mt-1.5 flex items-center flex-wrap gap-x-3 gap-y-1 text-[12px] text-[var(--text-muted)]">
                      <span>{lang === 'hi' ? 'उपयोग किए गए डेटा:' : 'Uses:'} {fields}</span>
                      {c.updated_at && <span>{lang === 'hi' ? 'अद्यतन:' : 'Updated'} {formatDateTime(c.updated_at)}</span>}
                      <button
                        type="button"
                        onClick={() => void openHistory(c.purpose, title)}
                        className="text-[var(--text-secondary)] hover:text-[var(--text)] hover:underline cursor-pointer"
                      >
                        {lang === 'hi' ? 'इतिहास' : 'History'}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0" role="group" aria-label={`Controls for ${title}`}>
                    <Button
                      variant="outline"
                      size="sm"
                      className={lang === 'hi' ? 'w-[100px]' : 'w-[84px]'}
                      disabled={c.status === 'granted'}
                      onClick={() => setPendingChange({ purpose: c.purpose, label: title, action: 'grant' })}
                    >
                      {lang === 'hi' ? 'अनुमति दें' : 'Grant'}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className={lang === 'hi' ? 'w-[100px]' : 'w-[84px]'}
                      disabled={c.status === 'withdrawn'}
                      onClick={() => setPendingChange({ purpose: c.purpose, label: title, action: 'withdraw' })}
                    >
                      {lang === 'hi' ? 'वापस लें' : 'Withdraw'}
                    </Button>
                  </div>
                </div>
                );
              })
            )}
          </div>
        </Card>

        {fairness && (
          <Card padding="none">
            <div className="px-6 py-3.5 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-[14px] font-semibold text-[var(--text)]">Consent fairness self-audit</h3>
                <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
                  Equal-friction checks countering &ldquo;when every click says yes&rdquo; dark patterns.
                </p>
              </div>
              <InlineStatus tone={fairness.score_passed === fairness.score_total ? 'emerald' : 'amber'}>
                {fairness.score_passed} / {fairness.score_total} passing
              </InlineStatus>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:gap-px bg-[var(--border-subtle)]">
              {fairness.checks.map((chk) => (
                <div key={chk.id} className="bg-[var(--surface)] px-5 py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-[var(--text)]">{chk.label}</div>
                    <p className="text-[12px] text-[var(--text-muted)] mt-0.5">{chk.evidence}</p>
                  </div>
                  <InlineStatus tone={chk.status === 'PASS' ? 'emerald' : 'amber'} className="text-[11px] shrink-0">
                    {chk.status}
                  </InlineStatus>
                </div>
              ))}
            </div>
          </Card>
        )}
        </div>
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
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="h-9 border-b border-[var(--border)] bg-[var(--surface-elevated)]">
                  {['Purpose', 'Granted', 'Withdrawn', 'Pending'].map((h) => (
                    <th key={h} className="px-6 text-[12px] font-medium text-[var(--text-muted)]">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {summary &&
                  Object.entries(summary.by_purpose).map(([purpose, counts]) => (
                    <tr key={purpose} className="h-11">
                      <td className="px-6 text-[13px] font-medium text-[var(--text)]">{purpose}</td>
                      <td className="px-6 text-[13px] tabular-nums text-[var(--accent-bright)]">{counts.granted}</td>
                      <td className="px-6 text-[13px] tabular-nums text-[var(--danger)]">{counts.withdrawn}</td>
                      <td className="px-6 text-[13px] tabular-nums text-[var(--warning)]">{counts.pending}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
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
              {smsResult.trace && <MiddlewareTracePanel trace={smsResult.trace} className="mt-3" />}
            </div>
          )}
        </Card>
      )}

      <ConfirmDialog
        open={pendingChange !== null}
        onClose={() => setPendingChange(null)}
        onConfirm={() => void handleConfirmChange()}
        loading={busy}
        tone={pendingChange?.action === 'withdraw' ? 'danger' : 'primary'}
        title={`${pendingChange?.action === 'withdraw' ? 'Withdraw' : 'Grant'} consent`}
        confirmLabel={pendingChange?.action === 'withdraw' ? 'Withdraw' : 'Grant'}
        description={
          <>
            Save <strong>{pendingChange?.label}</strong> as{' '}
            <strong>{pendingChange?.action === 'grant' ? 'granted' : 'withdrawn'}</strong> for{' '}
            <span className="tabular-nums">{selectedCustomerId}</span> in SQLite?
          </>
        }
      />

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
