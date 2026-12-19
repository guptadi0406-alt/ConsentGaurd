import React, { useCallback, useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  fetchAuditEvents,
  fetchAuditSummary,
  verifyAuditChainApi,
  type BackendAuditEvent,
  type BackendAuditSummary,
  type BackendAuditVerify,
} from '../lib/api';
import { formatDateTime, truncateHash } from '../lib/format';
import {
  Button,
  Card,
  CardHeader,
  InlineStatus,
  Input,
  MetricCard,
  PageHeader,
  Select,
} from '../components/ui/Primitives';

export const AuditLogsPage: React.FC = () => {
  const { pushToast } = useApp();
  const [events, setEvents] = useState<BackendAuditEvent[]>([]);
  const [summary, setSummary] = useState<BackendAuditSummary | null>(null);
  const [verifyRes, setVerifyRes] = useState<BackendAuditVerify | null>(null);
  const [search, setSearch] = useState('');
  const [eventType, setEventType] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [verifying, setVerifying] = useState(false);

  const load = useCallback(async () => {
    const [eRes, sRes] = await Promise.all([
      fetchAuditEvents({
        event_type: eventType || undefined,
        search: search.trim() || undefined,
        page,
        limit: 25,
      }),
      fetchAuditSummary(),
    ]);
    if (eRes.ok && eRes.data) {
      setEvents(eRes.data);
      setTotal(eRes.meta?.total ?? eRes.data.length);
    }
    if (sRes.ok && sRes.data) setSummary(sRes.data);
  }, [eventType, search, page]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 120);
    return () => window.clearTimeout(t);
  }, [load]);

  const handleVerify = async () => {
    setVerifying(true);
    const res = await verifyAuditChainApi();
    setVerifying(false);
    if (res.data) {
      setVerifyRes(res.data);
      pushToast({
        title: res.data.valid ? `All ${res.data.checked_events} entries verified` : `Mismatch at ${res.data.broken_at_event_id}`,
        description: res.data.failure_reason ?? 'SHA-256 chain recomputed server-side from genesis.',
        tone: res.data.valid ? 'success' : 'error',
      });
    } else {
      pushToast({ title: 'Verification failed', description: res.error ?? 'Error', tone: 'error' });
    }
    void load();
  };

  const eventTypes = Object.keys(summary?.events_by_type ?? {}).sort();

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Audit log"
        subtitle="Server-side SHA-256 hash-chained privacy_audit ledger with live verification."
        actions={
          <Button variant="primary" loading={verifying} onClick={() => void handleVerify()}>
            Verify integrity
          </Button>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
        <MetricCard label="Total events" value={summary?.total_events ?? 0} />
        <MetricCard label="Event types" value={eventTypes.length} />
        <MetricCard label="Checked blocks" value={verifyRes?.checked_events ?? summary?.checked_events ?? 0} />
        <MetricCard
          label="Integrity"
          value={
            summary ? (summary.integrity_valid ? 'Valid' : 'Mismatch') : '—'
          }
        />
      </div>

      {verifyRes && (
        <div className="mb-5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-[13px]">
          <InlineStatus tone={verifyRes.valid ? 'emerald' : 'red'}>
            {verifyRes.valid
              ? `Verified ${verifyRes.checked_events} events server-side. Head: 0x${verifyRes.head_hash.slice(0, 12)}...`
              : `Tampering detected at ${verifyRes.broken_at_event_id}: ${verifyRes.failure_reason}`}
          </InlineStatus>
          <span className="text-[12px] text-[var(--text-muted)] tabular-nums">{formatDateTime(verifyRes.verified_at)}</span>
        </div>
      )}

      <Card className="mb-5">
        <CardHeader
          title="Recent chain links"
          description="Ordered chronologically from newest block back to genesis."
        />
        {events.length === 0 ? (
          <p className="text-[13px] text-[var(--text-muted)]">No events yet.</p>
        ) : (
          <div className="flex items-stretch gap-2 overflow-x-auto pb-1">
            {events.slice(0, 8).map((ev, idx, arr) => (
              <React.Fragment key={ev.event_id}>
                <div className="min-w-[164px] shrink-0 rounded-md border border-[var(--border)] bg-[var(--inset)] px-3 py-2.5">
                  <div className="flex items-center justify-between gap-2 text-[11.5px]">
                    <span className="font-mono-code font-medium text-[var(--text)]">#{ev.seq}</span>
                    <span className="text-[var(--text-muted)]">{ev.actor}</span>
                  </div>
                  <div className="text-[11.5px] text-[var(--text-secondary)] truncate mt-1">{ev.event_type}</div>
                  <div className="text-[10.5px] font-mono-code text-[var(--text-muted)] mt-1.5">
                    0x{ev.curr_hash.slice(0, 10)}
                  </div>
                </div>
                {idx < arr.length - 1 && (
                  <div className="flex items-center text-[var(--text-muted)] text-[12px] shrink-0">←</div>
                )}
              </React.Fragment>
            ))}
          </div>
        )}
      </Card>

      <Card padding="none">
        <div className="p-3.5 border-b border-[var(--border)] flex flex-wrap items-center gap-2.5">
          <div className="w-64">
            <Input
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              leftIcon={<Search className="w-3.5 h-3.5" />}
              placeholder="Search ID, actor, or payload"
            />
          </div>
          <Select value={eventType} onChange={(e) => { setEventType(e.target.value); setPage(1); }}>
            <option value="">All event types</option>
            {eventTypes.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </Select>
          <span className="ml-auto text-[12px] text-[var(--text-muted)]">{total} events</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="h-9 border-b border-[var(--border)] bg-[var(--surface-elevated)]">
                {['Seq', 'Event ID', 'Type', 'Actor', 'Time', 'Prev hash', 'Curr hash'].map((h) => (
                  <th key={h} className="px-4 text-[12px] font-medium text-[var(--text-muted)] whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {events.map((ev) => (
                <tr key={ev.event_id} className="h-11 hover:bg-[var(--surface-hover)]/60">
                  <td className="px-4 text-[12px] tabular-nums text-[var(--text-muted)]">{ev.seq}</td>
                  <td className="px-4 text-[12px] font-mono-code text-[var(--text)] whitespace-nowrap">{ev.event_id}</td>
                  <td className="px-4 text-[12.5px] font-medium text-[var(--text-secondary)] whitespace-nowrap">{ev.event_type}</td>
                  <td className="px-4 text-[12.5px] text-[var(--text-secondary)] whitespace-nowrap">{ev.actor}</td>
                  <td className="px-4 text-[12px] tabular-nums text-[var(--text-muted)] whitespace-nowrap">{formatDateTime(ev.timestamp)}</td>
                  <td className="px-4 font-mono-code text-[11.5px] text-[var(--text-muted)] whitespace-nowrap" title={ev.prev_hash}>
                    0x{truncateHash(ev.prev_hash, 4).replace('…', '...')}
                  </td>
                  <td className="px-4 font-mono-code text-[11.5px] text-[var(--text-secondary)] whitespace-nowrap" title={ev.curr_hash}>
                    0x{truncateHash(ev.curr_hash, 4).replace('…', '...')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {total > 25 && (
          <div className="px-4 py-2.5 border-t border-[var(--border)] flex items-center justify-between text-[12px] text-[var(--text-muted)]">
            <span>
              Page {page} of {Math.max(1, Math.ceil(total / 25))}
            </span>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                Previous
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={page * 25 >= total}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
};
