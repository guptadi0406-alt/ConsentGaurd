import React, { useCallback, useEffect, useState } from 'react';
import { Bell, Clock, FileCheck2, History } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  createRetentionPolicy,
  deleteRetentionPolicy,
  fetchRetentionExpiring,
  fetchRetentionHistory,
  fetchRetentionPolicies,
  runRetentionPolicies,
  type BackendRetentionEvent,
  type BackendRetentionExpiring,
  type BackendRetentionPolicy,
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
  Tabs,
} from '../components/ui/Primitives';
import { Modal } from '../components/ui/Modal';

const todayIso = () => new Date().toISOString().slice(0, 10);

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

export const RetentionPage: React.FC = () => {
  const asOfDate = todayIso();
  const { bumpRefresh, pushToast } = useApp();
  const [tab, setTab] = useState<'policies' | 'expiring' | 'history'>('policies');
  const [policies, setPolicies] = useState<BackendRetentionPolicy[]>([]);
  const [expiring, setExpiring] = useState<BackendRetentionExpiring | null>(null);
  const [history, setHistory] = useState<BackendRetentionEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [dataCategory, setDataCategory] = useState('support_tickets');
  const [storageType, setStorageType] = useState('sqlite_tickets');
  const [retentionDays, setRetentionDays] = useState('180');
  const [advanceNoticeDays, setAdvanceNoticeDays] = useState('30');
  const [action, setAction] = useState('ANONYMISE');
  const [creating, setCreating] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    const [pRes, eRes, hRes] = await Promise.all([
      fetchRetentionPolicies(),
      fetchRetentionExpiring(asOfDate),
      fetchRetentionHistory(),
    ]);
    setLoading(false);
    if (pRes.ok && pRes.data) setPolicies(pRes.data);
    if (eRes.ok && eRes.data) setExpiring(eRes.data);
    if (hRes.ok && hRes.data) setHistory(hRes.data);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    const res = await createRetentionPolicy({
      name: name.trim(),
      data_category: dataCategory.trim(),
      storage_type: storageType,
      storage_location: storageType,
      retention_days: Math.max(0, Number(retentionDays) || 90),
      advance_notice_days: Math.max(0, Number(advanceNoticeDays) || 7),
      action,
    });
    setCreating(false);
    if (!res.ok) {
      pushToast({ title: 'Could not create policy', description: res.error ?? 'Error', tone: 'error' });
      return;
    }
    setName('');
    setModalOpen(false);
    await loadAll();
    bumpRefresh();
    pushToast({ title: 'Policy created', tone: 'success' });
  };

  const handleDelete = async (policyId: string) => {
    const res = await deleteRetentionPolicy(policyId);
    if (!res.ok) {
      pushToast({ title: 'Delete failed', description: res.error ?? 'Error', tone: 'error' });
      return;
    }
    await loadAll();
    bumpRefresh();
    pushToast({ title: `Deleted ${policyId}`, tone: 'info' });
  };

  const handleRun = async (dryRun: boolean) => {
    setRunning(true);
    const res = await runRetentionPolicies({ as_of: asOfDate, dry_run: dryRun });
    setRunning(false);
    if (!res.ok) {
      pushToast({ title: 'Retention run failed', description: res.error ?? 'Error', tone: 'error' });
      return;
    }
    await loadAll();
    bumpRefresh();
    pushToast({
      title: dryRun ? 'Dry run finished' : 'Retention run completed',
      description: `Checked ${res.data?.results.length ?? 0} active policies.`,
      tone: 'success',
    });
  };

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Retention"
        subtitle="Manage backend retention policies, expiry scans, and advance notice history."
        actions={
          <>
            <Button variant="secondary" loading={running} onClick={() => void handleRun(true)}>
              Dry run
            </Button>
            <Button variant="primary" onClick={() => setModalOpen(true)}>
              New policy
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
        <MetricCard label="Policies" value={policies.length} icon={<FileCheck2 className="w-3.5 h-3.5" />} accent="blue" />
        <MetricCard
          label="Expired records"
          value={expiring?.total_expired_records ?? 0}
          hint={`As of ${asOfDate}`}
          icon={<Clock className="w-3.5 h-3.5" />}
          accent={(expiring?.total_expired_records ?? 0) > 0 ? 'amber' : 'emerald'}
        />
        <MetricCard
          label="Upcoming notices"
          value={expiring?.total_upcoming_records ?? 0}
          hint="Not sent externally"
          icon={<Bell className="w-3.5 h-3.5" />}
          accent="neutral"
        />
        <MetricCard label="History events" value={history.length} icon={<History className="w-3.5 h-3.5" />} accent="neutral" />
      </div>

      <Tabs
        active={tab}
        onChange={setTab}
        className="mb-5"
        tabs={[
          { id: 'policies', label: 'Policies', count: policies.length },
          { id: 'expiring', label: 'Expiring records', count: expiring?.items.length ?? 0 },
          { id: 'history', label: 'Run history', count: history.length },
        ]}
      />

      {tab === 'policies' && (
        <Card padding="none">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="h-9 border-b border-[var(--border)] bg-[var(--surface-elevated)]">
                  {['Policy', 'Store', 'Retention', 'Notice', 'Action', 'Last run', ''].map((h) => (
                    <th key={h} className="px-5 text-[12px] font-medium text-[var(--text-muted)] whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {policies.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-[13px] text-[var(--text-muted)]">
                      {loading ? 'Loading…' : 'No retention policies configured yet.'}
                    </td>
                  </tr>
                ) : (
                  policies.map((p) => (
                    <tr key={p.id} className="h-12 hover:bg-[var(--surface-hover)]/60">
                      <td className="px-5 whitespace-nowrap">
                        <div className="text-[13px] font-medium text-[var(--text)]">{p.name}</div>
                      </td>
                      <td className="px-5 text-[12.5px] text-[var(--text-secondary)] whitespace-nowrap">
                        {STORE_LABELS[p.storage_type] ?? p.storage_type}
                      </td>
                      <td className="px-5 text-[12.5px] tabular-nums text-[var(--text)] whitespace-nowrap">{p.retention_days}d</td>
                      <td className="px-5 text-[12.5px] tabular-nums text-[var(--text-muted)] whitespace-nowrap">{p.advance_notice_days}d</td>
                      <td className="px-5 text-[12.5px] text-[var(--text-secondary)] whitespace-nowrap">{p.action}</td>
                      <td className="px-5 text-[12px] tabular-nums text-[var(--text-muted)] whitespace-nowrap">{formatDateTime(p.last_run_at)}</td>
                      <td className="px-5 text-right whitespace-nowrap">
                        <Button variant="ghost" size="xs" onClick={() => void handleDelete(p.id)}>Delete</Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'expiring' && (
        <Card padding="none">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="h-9 border-b border-[var(--border)] bg-[var(--surface-elevated)]">
                  {['Policy', 'Store', 'Cutoff', 'Expired', 'Notice window'].map((h) => (
                    <th key={h} className="px-5 text-[12px] font-medium text-[var(--text-muted)] whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {(expiring?.items ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-[13px] text-[var(--text-muted)]">
                      Create an active policy to inspect expiring records.
                    </td>
                  </tr>
                ) : (
                  (expiring?.items ?? []).map((item) => (
                    <tr key={item.policy_id} className="h-12">
                      <td className="px-5 text-[13px] font-medium text-[var(--text)] whitespace-nowrap">{item.policy_name}</td>
                      <td className="px-5 text-[12.5px] text-[var(--text-secondary)] whitespace-nowrap">
                        {STORE_LABELS[item.storage_type] ?? item.storage_type}
                      </td>
                      <td className="px-5 text-[12.5px] tabular-nums text-[var(--text-muted)] whitespace-nowrap">{item.expired_cutoff}</td>
                      <td className="px-5 whitespace-nowrap">
                        <InlineStatus tone={item.expired_records > 0 ? 'amber' : 'emerald'}>
                          {item.expired_records}
                        </InlineStatus>
                      </td>
                      <td className="px-5 text-[12.5px] tabular-nums text-[var(--text-secondary)] whitespace-nowrap">
                        {item.upcoming_notice_records}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'history' && (
        <Card padding="none">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="h-9 border-b border-[var(--border)] bg-[var(--surface-elevated)]">
                  {['Policy', 'Event', 'Records', 'Notification', 'Status', 'Time'].map((h) => (
                    <th key={h} className="px-5 text-[12px] font-medium text-[var(--text-muted)] whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {history.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-[13px] text-[var(--text-muted)]">
                      No retention runs recorded yet.
                    </td>
                  </tr>
                ) : (
                  history.map((ev) => (
                    <tr key={ev.id} className="h-11">
                      <td className="px-5 text-[12.5px] text-[var(--text)] tabular-nums whitespace-nowrap">{ev.policy_id}</td>
                      <td className="px-5 text-[12.5px] text-[var(--text-secondary)] whitespace-nowrap">{ev.event_type}</td>
                      <td className="px-5 text-[12.5px] tabular-nums text-[var(--text)] whitespace-nowrap">{ev.records_affected}</td>
                      <td className="px-5 text-[12px] text-[var(--text-muted)] whitespace-nowrap">{ev.notification_state}</td>
                      <td className="px-5 whitespace-nowrap">
                        <InlineStatus tone={ev.status === 'COMPLETED' ? 'emerald' : 'amber'}>{ev.status}</InlineStatus>
                      </td>
                      <td className="px-5 text-[12px] tabular-nums text-[var(--text-muted)] whitespace-nowrap">{formatDateTime(ev.created_at)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="New retention policy"
        subtitle="Persisted in SQLite retention_policies table."
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button variant="primary" type="submit" form="retention-form" loading={creating}>Create policy</Button>
          </>
        }
      >
        <form id="retention-form" onSubmit={(e) => void handleCreate(e)} className="space-y-4">
          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">Policy name</label>
            <Input required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Support Ticket 180d" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">Category</label>
              <Input value={dataCategory} onChange={(e) => setDataCategory(e.target.value)} />
            </div>
            <div>
              <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">Storage type</label>
              <Select className="w-full" value={storageType} onChange={(e) => setStorageType(e.target.value)}>
                <option value="sqlite_tickets">sqlite_tickets</option>
                <option value="sqlite_orders">sqlite_orders</option>
                <option value="sqlite_marketing">sqlite_marketing</option>
                <option value="cache">cache</option>
                <option value="analytics">analytics</option>
                <option value="exports">exports</option>
                <option value="app_log">app_log</option>
                <option value="backups">backups</option>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">Retention (days)</label>
              <Input type="number" min="0" value={retentionDays} onChange={(e) => setRetentionDays(e.target.value)} />
            </div>
            <div>
              <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">Notice (days)</label>
              <Input type="number" min="0" value={advanceNoticeDays} onChange={(e) => setAdvanceNoticeDays(e.target.value)} />
            </div>
            <div>
              <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1">Action</label>
              <Select className="w-full" value={action} onChange={(e) => setAction(e.target.value)}>
                <option value="ANONYMISE">ANONYMISE</option>
                <option value="DELETE">DELETE</option>
                <option value="ARCHIVE_REVIEW">ARCHIVE_REVIEW</option>
                <option value="MANUAL_REVIEW">MANUAL_REVIEW</option>
              </Select>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
};
