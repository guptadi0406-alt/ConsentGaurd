import React from 'react';
import { ArrowRight } from 'lucide-react';
import type { MiddlewareTrace } from '../lib/api';
import { InlineStatus } from './ui/Primitives';

export const MiddlewareTracePanel: React.FC<{ trace: MiddlewareTrace; className?: string }> = ({
  trace,
  className = '',
}) => {
  const toneForStep = (status: string) => {
    if (status === 'blocked') return 'red' as const;
    if (status === 'alert') return 'amber' as const;
    return 'emerald' as const;
  };

  return (
    <div className={`rounded-lg border border-[var(--border)] bg-[var(--inset)] p-3.5 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2 text-[12px]">
          <span className="font-semibold text-[var(--text)]">Live middleware trace</span>
          <span className="font-mono-code text-[var(--text-muted)]">{trace.endpoint}</span>
        </div>
        <div className="flex items-center gap-3 text-[11.5px] font-mono-code text-[var(--text-muted)]">
          <span>actor={trace.actor}</span>
          <span>role={trace.role}</span>
          <span className="text-[var(--text)]">HTTP {trace.http_status}</span>
          <span>{trace.total_ms.toFixed(1)} ms</span>
        </div>
      </div>

      <div className="flex items-stretch gap-2 overflow-x-auto pb-0.5">
        {trace.steps.map((step, idx) => (
          <React.Fragment key={step.stage}>
            <div className="min-w-[160px] flex-1 shrink-0 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-medium text-[var(--text)] truncate">{step.stage}</span>
                <span className="text-[10.5px] font-mono-code text-[var(--text-muted)] shrink-0">
                  {step.ms.toFixed(1)}ms
                </span>
              </div>
              <div className="mt-1.5">
                <InlineStatus tone={toneForStep(step.status)} className="text-[11px] font-mono-code">
                  {step.decision}
                </InlineStatus>
              </div>
            </div>
            {idx < trace.steps.length - 1 && (
              <div className="flex items-center text-[var(--text-muted)] shrink-0">
                <ArrowRight className="w-3.5 h-3.5" />
              </div>
            )}
          </React.Fragment>
        ))}
      </div>

      {trace.incidents.length > 0 && (
        <div className="mt-2.5 text-[11.5px] font-mono-code text-[var(--warning)]">
          Header X-ConsentGuard-Incidents: {trace.incidents.join(', ')}
        </div>
      )}
    </div>
  );
};
