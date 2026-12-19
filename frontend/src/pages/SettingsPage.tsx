import React, { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import {
  BACKEND_ENDPOINT_INVENTORY,
  fetchBreachRules,
  fetchDashboardStorageStats,
  fetchRetentionPolicies,
  type BackendBreachRule,
  type BackendRetentionPolicy,
  type BackendStorageStats,
} from '../lib/api';
import { formatDateTime, formatNumber } from '../lib/format';
import {
  Button,
  Card,
  CardHeader,
  InlineStatus,
  PageHeader,
  Switch,
  Tabs,
} from '../components/ui/Primitives';

type SettingsTab = 'general' | 'rules' | 'retention' | 'storage' | 'system';

export const SettingsPage: React.FC = () => {
  const { theme, toggleTheme, revealPII, setRevealPII, liveApi, health, checkLiveApi } = useApp();
  const [tab, setTab] = useState<SettingsTab>('system');
  const [storage, setStorage] = useState<BackendStorageStats | null>(null);
  const [rules, setRules] = useState<BackendBreachRule[]>([]);
  const [policies, setPolicies] = useState<BackendRetentionPolicy[]>([]);

  useEffect(() => {
    void (async () => {
      const [sRes, rRes, pRes] = await Promise.all([
        fetchDashboardStorageStats(),
        fetchBreachRules(),
        fetchRetentionPolicies(),
      ]);
      if (sRes.ok && sRes.data) setStorage(sRes.data);
      if (rRes.ok && rRes.data) setRules(rRes.data);
      if (pRes.ok && pRes.data) setPolicies(pRes.data);
    })();
  }, []);

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Settings"
        subtitle="Workspace preferences, live storage inventory, and backend API status."
        actions={
          <Button variant="secondary" onClick={() => void checkLiveApi()}>
            Check backend
          </Button>
        }
      />

      <Tabs<SettingsTab>
        active={tab}
        onChange={setTab}
        className="mb-5"
        tabs={[
          { id: 'general', label: 'General' },
          { id: 'rules', label: 'Breach rules', count: rules.length },
          { id: 'retention', label: 'Retention', count: policies.length },
          { id: 'storage', label: 'Storage', count: storage?.stores.length },
          { id: 'system', label: 'System' },
        ]}
      />

      {tab === 'general' && (
        <Card className="max-w-[760px]" padding="none">
          <div className="divide-y divide-[var(--border-subtle)]">
            <div className="px-6 py-4 flex items-center justify-between gap-4">
              <div>
                <div className="text-[13.5px] font-medium text-[var(--text)]">Dark mode</div>
                <div className="text-[12.5px] text-[var(--text-muted)] mt-0.5">Use the neutral dark theme across all pages.</div>
              </div>
              <Switch checked={theme === 'dark'} onChange={() => toggleTheme()} label="Dark mode" />
            </div>
            <div className="px-6 py-4 flex items-center justify-between gap-4">
              <div>
                <div className="text-[13.5px] font-medium text-[var(--text)]">Show unmasked contact info</div>
                <div className="text-[12.5px] text-[var(--text-muted)] mt-0.5">Ask /api/privacy/customers to return full synthetic emails and phones.</div>
              </div>
              <Switch checked={revealPII} onChange={setRevealPII} label="Show contact info" />
            </div>
          </div>
        </Card>
      )}

      {tab === 'rules' && (
        <Card padding="none" className="max-w-[820px]">
          <div className="px-6 py-3.5 border-b border-[var(--border)]">
            <h3 className="text-[14px] font-semibold text-[var(--text)]">Live detection rules</h3>
          </div>
          <div className="divide-y divide-[var(--border-subtle)]">
            {rules.map((r) => (
              <div key={r.rule_id} className="px-6 py-3.5 flex items-center justify-between gap-4">
                <div>
                  <div className="text-[13px] font-medium text-[var(--text)]">{r.rule_id} · {r.name}</div>
                  <div className="text-[12px] text-[var(--text-muted)] mt-0.5">{r.description}</div>
                </div>
                <span className="text-[12px] text-[var(--text-secondary)] shrink-0">{r.threshold}</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {tab === 'retention' && (
        <Card padding="none" className="max-w-[820px]">
          <div className="px-6 py-3.5 border-b border-[var(--border)]">
            <h3 className="text-[14px] font-semibold text-[var(--text)]">Configured policies</h3>
          </div>
          <div className="divide-y divide-[var(--border-subtle)]">
            {policies.length === 0 ? (
              <div className="px-6 py-8 text-[13px] text-[var(--text-muted)]">No policies created yet.</div>
            ) : (
              policies.map((p) => (
                <div key={p.id} className="px-6 py-3.5 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13px] font-medium text-[var(--text)]">{p.name}</div>
                    <div className="text-[12px] font-mono-code text-[var(--text-muted)] mt-0.5">{p.storage_location}</div>
                  </div>
                  <span className="text-[12.5px] tabular-nums text-[var(--text-secondary)] shrink-0">
                    {p.retention_days} days · {p.action}
                  </span>
                </div>
              ))
            )}
          </div>
        </Card>
      )}

      {tab === 'storage' && (
        <Card padding="none">
          <div className="px-6 py-3.5 border-b border-[var(--border)]">
            <h3 className="text-[14px] font-semibold text-[var(--text)]">Live storage counts</h3>
          </div>
          <div className="divide-y divide-[var(--border-subtle)]">
            {(storage?.stores ?? []).map((item) => (
              <div key={item.storage_type} className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-[13px] font-medium text-[var(--text)]">{item.storage_type}</div>
                  <div className="text-[12px] font-mono-code text-[var(--text-muted)] mt-0.5">{item.location}</div>
                </div>
                <span className="text-[12.5px] tabular-nums text-[var(--text-secondary)]">
                  {formatNumber(item.records)} records{item.files ? ` (${item.files} files)` : ''}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {tab === 'system' && (
        <div className="space-y-5">
          <Card>
            <CardHeader title="Backend health" />
            <dl className="grid grid-cols-1 sm:grid-cols-4 gap-5 text-[13px]">
              <div>
                <dt className="text-[12px] text-[var(--text-muted)]">Connection</dt>
                <dd className="mt-1">
                  <InlineStatus tone={liveApi.status === 'online' ? 'emerald' : 'red'}>
                    {liveApi.status === 'online' ? 'Connected' : 'Offline'}
                  </InlineStatus>
                </dd>
              </div>
              <div>
                <dt className="text-[12px] text-[var(--text-muted)]">SQLite integrity</dt>
                <dd className="mt-1 text-[var(--text)]">{health ? `${health.database} (${health.tables_count} tables)` : '—'}</dd>
              </div>
              <div>
                <dt className="text-[12px] text-[var(--text-muted)]">Foreign keys</dt>
                <dd className="mt-1 text-[var(--text)]">{health ? (health.foreign_keys_enabled ? 'Enabled' : 'Disabled') : '—'}</dd>
              </div>
              <div>
                <dt className="text-[12px] text-[var(--text-muted)]">Checked</dt>
                <dd className="mt-1 text-[var(--text)] tabular-nums">{liveApi.checkedAt ? formatDateTime(liveApi.checkedAt) : '—'}</dd>
              </div>
            </dl>
          </Card>

          <Card padding="none">
            <div className="px-6 py-3.5 border-b border-[var(--border)]">
              <h3 className="text-[14px] font-semibold text-[var(--text)]">Connected API endpoints</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="h-9 border-b border-[var(--border)] bg-[var(--surface-elevated)]">
                    {['Status', 'Method', 'Path', 'Notes'].map((h) => (
                      <th key={h} className="px-5 text-[12px] font-medium text-[var(--text-muted)] whitespace-nowrap">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {BACKEND_ENDPOINT_INVENTORY.map((ep) => (
                    <tr key={ep.path} className="h-11 hover:bg-[var(--surface-hover)]/60">
                      <td className="px-5 whitespace-nowrap">
                        <InlineStatus tone={liveApi.status === 'online' ? 'emerald' : 'muted'}>
                          {liveApi.status === 'online' ? 'Live' : 'Offline'}
                        </InlineStatus>
                      </td>
                      <td className="px-5 text-[12px] font-mono-code text-[var(--text-muted)] whitespace-nowrap">{ep.method}</td>
                      <td className="px-5 text-[12px] font-mono-code text-[var(--text)] whitespace-nowrap">{ep.path}</td>
                      <td className="px-5 text-[12.5px] text-[var(--text-secondary)]">{ep.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
};
