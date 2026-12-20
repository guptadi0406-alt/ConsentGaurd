import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Cpu,
  Database,
  Monitor,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { clearArchitectureTraces, type ArchitectureTrace } from '../../lib/architectureBus';
import { cn } from '../../lib/format';

const STAGE_ICONS = {
  ui: Monitor,
  api: Cpu,
  storage: Database,
  audit: ShieldCheck,
} as const;

export const ArchitectureDrawer: React.FC = () => {
  const { archDrawerOpen, setArchDrawerOpen, archTraces } = useApp();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [actionsOnly, setActionsOnly] = useState(false);

  const visibleTraces = useMemo(
    () => (actionsOnly ? archTraces.filter((t) => t.isMutation) : archTraces),
    [archTraces, actionsOnly]
  );

  useEffect(() => {
    if (visibleTraces.length > 0 && (!selectedId || !visibleTraces.some((t) => t.id === selectedId))) {
      setSelectedId(visibleTraces[0].id);
    }
  }, [visibleTraces, selectedId]);

  // Automatically focus newest mutation/scan when it arrives
  useEffect(() => {
    const latest = archTraces[0];
    if (latest?.isMutation) {
      setSelectedId(latest.id);
    }
  }, [archTraces]);

  if (!archDrawerOpen) return null;

  const activeTrace: ArchitectureTrace | undefined =
    visibleTraces.find((t) => t.id === selectedId) ?? visibleTraces[0];

  return (
    <div className="fixed bottom-0 left-0 right-0 z-40 border-t border-[var(--border-strong)] bg-[var(--surface)] shadow-[0_-12px_36px_-10px_rgba(0,0,0,0.18)] animate-fade-in">
      <div className="max-w-[1440px] mx-auto px-4 lg:px-6 py-3">
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border)]">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[var(--accent-soft)] text-[var(--accent)]">
              <Activity className="w-3.5 h-3.5" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-[13px] font-semibold text-[var(--text)]">
                  Live Architecture Flow
                </h3>
                <span className="text-[10.5px] font-medium px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)]">
                  Real-time trace
                </span>
              </div>
              <p className="text-[11.5px] text-[var(--text-muted)]">
                Visualizes how every UI action flows through the Python backend, storage layers, and the SHA-256 audit chain.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActionsOnly((v) => !v)}
              className={cn(
                'h-7 px-2.5 rounded-md border text-[11.5px] font-medium transition-colors cursor-pointer',
                actionsOnly
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text)]'
              )}
            >
              {actionsOnly ? 'Showing mutations & scans' : 'Showing all requests'}
            </button>
            <button
              type="button"
              onClick={clearArchitectureTraces}
              title="Clear trace history"
              className="h-7 px-2 rounded-md border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer flex items-center gap-1 text-[11.5px]"
            >
              <Trash2 className="w-3 h-3" />
              Clear
            </button>
            <button
              type="button"
              onClick={() => setArchDrawerOpen(false)}
              aria-label="Close live architecture flow"
              className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        {!activeTrace ? (
          <div className="py-7 text-center text-[12.5px] text-[var(--text-muted)]">
            Perform any operation (e.g., <strong>Scan user_402</strong>, <strong>Withdraw consent</strong>, or{' '}
            <strong>Execute erasure</strong>) to watch the live architecture pipeline execute here.
          </div>
        ) : (
          <div className="pt-3 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Left: Recent Operation Selector */}
            <div className="lg:col-span-3 max-h-[168px] overflow-y-auto pr-1 space-y-1">
              {visibleTraces.slice(0, 8).map((t) => {
                const isActive = t.id === activeTrace.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedId(t.id)}
                    className={cn(
                      'w-full text-left px-2.5 py-1.5 rounded-md border transition-colors cursor-pointer flex items-center justify-between gap-2',
                      isActive
                        ? 'border-[var(--border-strong)] bg-[var(--nav-active)]'
                        : 'border-transparent hover:bg-[var(--surface-hover)]'
                    )}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={cn(
                            'w-1.5 h-1.5 rounded-full shrink-0',
                            t.phase === 'running'
                              ? 'bg-[var(--warning-fill)] animate-pulse'
                              : t.phase === 'success'
                                ? 'bg-[var(--accent)]'
                                : 'bg-[var(--danger-fill)]'
                          )}
                        />
                        <span className="text-[12px] font-medium text-[var(--text)] truncate">
                          {t.title}
                        </span>
                      </div>
                      <div className="text-[10.5px] font-mono-code text-[var(--text-muted)] truncate pl-3">
                        {t.method} {t.endpoint.replace('/api/privacy', '')}
                      </div>
                    </div>
                    <span className="text-[10.5px] font-mono-code text-[var(--text-muted)] shrink-0">
                      {t.latencyMs !== null ? `${t.latencyMs}ms` : '…'}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Right: 4-Stage Architecture Pipeline */}
            <div className="lg:col-span-9">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[11px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[var(--inset)] text-[var(--text-secondary)]">
                    {activeTrace.category}
                  </span>
                  <span className="text-[13px] font-semibold text-[var(--text)] truncate">
                    {activeTrace.title}
                  </span>
                  {activeTrace.phase === 'success' && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-[var(--accent)] font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {activeTrace.status} · {activeTrace.latencyMs} ms
                    </span>
                  )}
                  {activeTrace.phase === 'error' && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-[var(--danger)] font-medium">
                      <XCircle className="w-3.5 h-3.5" />
                      {activeTrace.status || 'ERR'}
                    </span>
                  )}
                </div>
                <span className="text-[11.5px] text-[var(--text-secondary)] truncate">
                  {activeTrace.summary}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-stretch">
                {activeTrace.stages.map((stage, idx) => {
                  const Icon = STAGE_ICONS[stage.id];
                  const isError = activeTrace.phase === 'error' && idx >= 1;
                  return (
                    <div key={stage.id} className="relative flex items-stretch gap-2">
                      <div
                        className={cn(
                          'flex-1 rounded-lg border p-2.5 transition-all',
                          activeTrace.phase === 'running'
                            ? 'border-[var(--accent)]/50 bg-[var(--accent-soft)]/40'
                            : isError
                              ? 'border-[var(--danger)]/40 bg-[var(--danger-soft)]/40'
                              : 'border-[var(--border)] bg-[var(--inset)]'
                        )}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="text-[11px] font-semibold text-[var(--text)] flex items-center gap-1.5">
                            <Icon
                              className={cn(
                                'w-3.5 h-3.5 shrink-0',
                                isError ? 'text-[var(--danger)]' : 'text-[var(--accent)]'
                              )}
                            />
                            {stage.label}
                          </span>
                        </div>
                        <div className="text-[11px] font-medium text-[var(--text-secondary)] truncate">
                          {stage.actor}
                        </div>
                        {stage.items && stage.items.length > 0 ? (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {stage.items.slice(0, 4).map((item) => (
                              <span
                                key={item}
                                className="text-[10px] font-mono-code px-1.5 py-0.5 rounded bg-[var(--surface)] border border-[var(--border)] text-[var(--text-secondary)] truncate max-w-[140px]"
                              >
                                {item}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <div className="text-[10.5px] font-mono-code text-[var(--text-muted)] mt-1 line-clamp-2">
                            {stage.detail}
                          </div>
                        )}
                      </div>

                      {idx < activeTrace.stages.length - 1 && (
                        <div className="hidden sm:flex items-center justify-center shrink-0 -mr-1">
                          <ArrowRight
                            className={cn(
                              'w-3.5 h-3.5',
                              activeTrace.phase === 'running'
                                ? 'text-[var(--accent)] animate-pulse'
                                : 'text-[var(--text-muted)]'
                            )}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
