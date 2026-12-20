import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { formatDateTime } from '../lib/format';
import {
  Button,
  Card,
  CardHeader,
  InlineStatus,
  PageHeader,
  Switch,
  Tabs,
} from '../components/ui/Primitives';

type SettingsTab = 'general' | 'system';

export const SettingsPage: React.FC = () => {
  const { theme, toggleTheme, revealPII, setRevealPII, liveApi, health, checkLiveApi, actor } = useApp();
  const [tab, setTab] = useState<SettingsTab>('general');

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Settings"
        subtitle="Workspace preferences, PII visibility, and backend system health."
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
          { id: 'system', label: 'System health' },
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
                <div className="text-[12.5px] text-[var(--text-muted)] mt-0.5">Display full customer email addresses and phone numbers in tables.</div>
              </div>
              <Switch checked={revealPII} onChange={setRevealPII} label="Show contact info" />
            </div>
          </div>
        </Card>
      )}

      {tab === 'system' && (
        <Card className="max-w-[820px]">
          <CardHeader title="Backend health &amp; session" />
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
              <dt className="text-[12px] text-[var(--text-muted)]">Database integrity</dt>
              <dd className="mt-1 text-[var(--text)]">{health ? `${health.database} (${health.tables_count} tables)` : '—'}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-[var(--text-muted)]">Active actor</dt>
              <dd className="mt-1 text-[var(--text)] font-mono-code text-[12px]">{actor.id} ({actor.role})</dd>
            </div>
            <div>
              <dt className="text-[12px] text-[var(--text-muted)]">Last checked</dt>
              <dd className="mt-1 text-[var(--text)] tabular-nums">{liveApi.checkedAt ? formatDateTime(liveApi.checkedAt) : '—'}</dd>
            </div>
          </dl>
        </Card>
      )}
    </div>
  );
};
