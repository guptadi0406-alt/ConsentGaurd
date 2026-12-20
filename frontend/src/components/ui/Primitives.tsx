import React from 'react';
import { ChevronDown, Info, Loader2 } from 'lucide-react';
import { cn } from '../../lib/format';
import type { DataSourceKind } from '../../types';

/* ---------------- Button ---------------- */
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
  size?: 'xs' | 'sm' | 'md';
  loading?: boolean;
  icon?: React.ReactNode;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'secondary',
  size = 'sm',
  loading = false,
  icon,
  children,
  className,
  disabled,
  ...props
}) => {
  const sizes = {
    xs: 'h-7 px-2.5 text-[12px] gap-1.5',
    sm: 'h-8 px-3 text-[12.5px] gap-1.5',
    md: 'h-9 px-3.5 text-[13px] gap-2',
  }[size];

  const variants = {
    primary:
      'bg-[var(--cta-bg)] text-[var(--cta-text)] hover:bg-[var(--cta-hover)] border border-transparent',
    secondary:
      'bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-hover)] border border-[var(--border-strong)]',
    outline:
      'bg-transparent text-[var(--text-secondary)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)] border border-[var(--border)]',
    ghost:
      'bg-transparent text-[var(--text-secondary)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)] border border-transparent',
    danger:
      'bg-[var(--surface)] text-[var(--danger)] hover:bg-[var(--danger-soft)] border border-[var(--border-strong)]',
  }[variant];

  return (
    <button
      {...props}
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center rounded-md font-medium transition-colors duration-100 cursor-pointer whitespace-nowrap select-none disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--text)]/20',
        sizes,
        variants,
        className
      )}
    >
      {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : icon ? <span className="shrink-0">{icon}</span> : null}
      {children}
    </button>
  );
};

/* ---------------- Badge (subtle inline label, minimal pills) ---------------- */
export type BadgeTone = 'neutral' | 'emerald' | 'amber' | 'red' | 'blue' | 'slate';

export const Badge: React.FC<{
  tone?: BadgeTone;
  children: React.ReactNode;
  className?: string;
  dot?: boolean;
}> = ({ tone = 'neutral', children, className, dot = false }) => {
  const styles: Record<BadgeTone, string> = {
    neutral: 'bg-[var(--info-soft)] text-[var(--text-secondary)]',
    slate: 'bg-[var(--inset)] text-[var(--text-muted)]',
    emerald: 'bg-[var(--accent-soft)] text-[var(--accent-bright)]',
    amber: 'bg-[var(--warning-soft)] text-[var(--warning)]',
    red: 'bg-[var(--danger-soft)] text-[var(--danger)]',
    blue: 'bg-[var(--info-soft)] text-[var(--text-secondary)]',
  };
  const dotColor: Record<BadgeTone, string> = {
    neutral: 'bg-[var(--text-muted)]',
    slate: 'bg-[var(--text-muted)]',
    emerald: 'bg-[var(--accent)]',
    amber: 'bg-[var(--warning-fill)]',
    red: 'bg-[var(--danger-fill)]',
    blue: 'bg-[var(--slate-blue)]',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 text-[11px] font-medium leading-4 whitespace-nowrap',
        styles[tone],
        className
      )}
    >
      {dot && <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', dotColor[tone])} />}
      {children}
    </span>
  );
};

/* ---------------- InlineStatus (quiet dot + text, preferred in tables) ---------------- */
export const InlineStatus: React.FC<{
  tone: 'emerald' | 'amber' | 'red' | 'blue' | 'muted';
  children: React.ReactNode;
  className?: string;
}> = ({ tone, children, className }) => {
  const dot = {
    emerald: 'bg-[var(--accent)]',
    amber: 'bg-[var(--warning-fill)]',
    red: 'bg-[var(--danger-fill)]',
    blue: 'bg-[var(--slate-blue)]',
    muted: 'bg-[var(--text-muted)]',
  }[tone];
  const text = {
    emerald: 'text-[var(--text)]',
    amber: 'text-[var(--text)]',
    red: 'text-[var(--danger)]',
    blue: 'text-[var(--text-secondary)]',
    muted: 'text-[var(--text-muted)]',
  }[tone];
  return (
    <span className={cn('inline-flex items-center gap-2 text-[12.5px] whitespace-nowrap', text, className)}>
      <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', dot)} />
      {children}
    </span>
  );
};

/* ---------------- DraftBadge ---------------- */
export const DraftBadge: React.FC<{ className?: string }> = ({ className }) => (
  <span
    className={cn(
      'inline-flex items-center rounded border border-[var(--warning)]/25 bg-[var(--warning-soft)] px-2 py-0.5 text-[10.5px] font-medium tracking-[0.02em] text-[var(--warning)] whitespace-nowrap',
      className
    )}
  >
    Draft — guidance only
  </span>
);

/* ---------------- SourceTag ---------------- */
export const SourceTag: React.FC<{ kind: DataSourceKind; label?: string; className?: string }> = ({
  kind,
  label,
  className,
}) => {
  const tone = kind === 'live' ? 'emerald' : kind === 'demo' ? 'amber' : 'muted';
  const defaultLabel = kind === 'live' ? 'Live backend' : kind === 'snapshot' ? 'Seed data' : 'Preview';
  return (
    <InlineStatus tone={tone} className={cn('text-[12px] text-[var(--text-muted)]', className)}>
      {label ?? defaultLabel}
    </InlineStatus>
  );
};

/* ---------------- StatusDot ---------------- */
export const StatusDot: React.FC<{ tone: 'emerald' | 'amber' | 'red' | 'blue' | 'muted'; pulse?: boolean }> = ({
  tone,
}) => {
  const color = {
    emerald: 'bg-[var(--accent)]',
    amber: 'bg-[var(--warning-fill)]',
    red: 'bg-[var(--danger-fill)]',
    blue: 'bg-[var(--slate-blue)]',
    muted: 'bg-[var(--text-muted)]',
  }[tone];
  return <span className={cn('inline-flex h-1.5 w-1.5 rounded-full shrink-0', color)} />;
};

/* ---------------- Card ---------------- */
export const Card: React.FC<{
  children: React.ReactNode;
  className?: string;
  accent?: boolean;
  padding?: 'none' | 'sm' | 'md';
}> = ({ children, className, padding = 'md' }) => {
  const pad = { none: '', sm: 'p-4', md: 'p-5' }[padding];
  return (
    <div className={cn('cg-card rounded-lg min-w-0', pad, className)}>
      {children}
    </div>
  );
};

export const CardHeader: React.FC<{
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}> = ({ title, description, action, className }) => (
  <div className={cn('flex items-start justify-between gap-4 pb-4', className)}>
    <div className="min-w-0">
      <h3 className="text-[14px] font-semibold text-[var(--text)] tracking-[-0.01em] leading-5">
        {title}
      </h3>
      {description && <p className="text-[12.5px] text-[var(--text-muted)] mt-0.5 leading-relaxed">{description}</p>}
    </div>
    {action && <div className="shrink-0 flex items-center gap-2">{action}</div>}
  </div>
);

/* ---------------- MetricCard (minimal human KPI block) ---------------- */
export const MetricCard: React.FC<{
  label: string;
  value: string | number;
  hint?: string;
  icon?: React.ReactNode;
  accent?: 'emerald' | 'amber' | 'red' | 'blue' | 'neutral';
  source?: DataSourceKind;
  onClick?: () => void;
}> = ({ label, value, hint, icon, accent = 'neutral', onClick }) => {
  const iconTone = {
    emerald: 'bg-[var(--accent-soft)] text-[var(--accent)]',
    amber: 'bg-[var(--warning-soft)] text-[var(--warning)]',
    red: 'bg-[var(--danger-soft)] text-[var(--danger)]',
    blue: 'bg-[var(--info-soft)] text-[var(--slate-blue)]',
    neutral: 'bg-[var(--inset)] text-[var(--text-muted)]',
  }[accent];

  return (
    <div
      onClick={onClick}
      className={cn(
        'cg-card rounded-lg px-4.5 py-4 transition-all duration-150 min-w-0',
        onClick && 'cursor-pointer hover:bg-[var(--surface-hover)] hover:border-[var(--border-strong)]'
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="text-[12px] font-medium text-[var(--text-muted)] leading-4 truncate">
          {label}
        </div>
        {icon && (
          <span className={cn('w-6 h-6 rounded-md flex items-center justify-center shrink-0', iconTone)}>
            {icon}
          </span>
        )}
      </div>
      <div className="mt-2 text-[24px] font-semibold tracking-[-0.025em] text-[var(--text)] tabular-nums leading-7">
        {value}
      </div>
      {hint && <p className="mt-1 text-[12px] text-[var(--text-muted)] leading-4 truncate">{hint}</p>}
    </div>
  );
};

/* ---------------- SkeletonRows ---------------- */
export const SkeletonRows: React.FC<{ rows?: number; cols?: number }> = ({ rows = 5, cols = 4 }) => (
  <>
    {Array.from({ length: rows }).map((_, r) => (
      <tr key={r} className="h-11">
        {Array.from({ length: cols }).map((__, c) => (
          <td key={c} className="px-5">
            <div className={cn('h-3.5 rounded cg-skeleton', c === 0 ? 'w-32' : 'w-20')} />
          </td>
        ))}
      </tr>
    ))}
  </>
);

/* ---------------- PageHeader ---------------- */
export const PageHeader: React.FC<{
  title: string;
  subtitle: string;
  source?: DataSourceKind;
  sourceLabel?: string;
  actions?: React.ReactNode;
}> = ({ title, subtitle, actions }) => (
  <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 mb-5">
    <div className="min-w-0">
      <h1 className="text-[20px] font-semibold tracking-[-0.02em] text-[var(--text)] leading-7">
        {title}
      </h1>
      <p className="text-[13px] text-[var(--text-muted)] mt-0.5 leading-5">{subtitle}</p>
    </div>
    {actions && <div className="flex items-center flex-wrap gap-2 shrink-0">{actions}</div>}
  </div>
);

/* ---------------- PreviewBanner ---------------- */
export const PreviewBanner: React.FC<{
  title?: string;
  children: React.ReactNode;
  tone?: 'amber' | 'blue' | 'emerald';
  action?: React.ReactNode;
}> = ({ title, children, action }) => (
  <div className="rounded-lg border border-[var(--border)] bg-[var(--inset)] px-3.5 py-2.5 mb-5 flex items-start justify-between gap-3">
    <div className="flex items-start gap-2 min-w-0">
      <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[var(--text-muted)]" />
      <div className="text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
        {title && <span className="font-medium text-[var(--text)] mr-1.5">{title}</span>}
        {children}
      </div>
    </div>
    {action && <div className="shrink-0">{action}</div>}
  </div>
);

/* ---------------- Input ---------------- */
export const Input: React.FC<
  React.InputHTMLAttributes<HTMLInputElement> & { leftIcon?: React.ReactNode }
> = ({ leftIcon, className, ...props }) => (
  <div className="relative flex items-center">
    {leftIcon && (
      <span className="absolute left-2.5 text-[var(--text-muted)] pointer-events-none flex items-center">
        {leftIcon}
      </span>
    )}
    <input
      {...props}
      className={cn(
        'h-8 w-full rounded-md border border-[var(--border-strong)] bg-[var(--surface)] text-[12.5px] text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--text)]/40 transition-colors',
        leftIcon ? 'pl-8 pr-3' : 'px-3',
        className
      )}
    />
  </div>
);

/* ---------------- Select ---------------- */
export const Select: React.FC<React.SelectHTMLAttributes<HTMLSelectElement>> = ({
  className,
  children,
  ...props
}) => (
  <div className="relative inline-flex items-center">
    <select
      {...props}
      className={cn(
        'h-8 appearance-none rounded-md border border-[var(--border-strong)] bg-[var(--surface)] pl-3 pr-8 text-[12.5px] text-[var(--text)] focus:outline-none focus:border-[var(--text)]/40 transition-colors cursor-pointer',
        className
      )}
    >
      {children}
    </select>
    <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)] pointer-events-none absolute right-2.5" />
  </div>
);

/* ---------------- Switch ---------------- */
export const Switch: React.FC<{
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  label?: string;
}> = ({ checked, onChange, disabled, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={cn(
      'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--text)]/20',
      checked
        ? 'bg-[var(--cta-bg)] border-[var(--cta-bg)]'
        : 'bg-[var(--inset)] border-[var(--border-strong)]'
    )}
  >
    <span
      className={cn(
        'inline-block h-3.5 w-3.5 transform rounded-full transition-transform duration-150',
        checked ? 'translate-x-[18px] bg-[var(--cta-text)]' : 'translate-x-[2px] bg-[var(--text-muted)]'
      )}
    />
  </button>
);

/* ---------------- Tabs (clean text tabs, no icon clutter) ---------------- */
export function Tabs<T extends string>({
  tabs,
  active,
  onChange,
  className,
}: {
  tabs: { id: T; label: string; count?: number; icon?: React.ReactNode }[];
  active: T;
  onChange: (id: T) => void;
  className?: string;
}) {
  return (
    <div className={cn('flex items-center gap-5 border-b border-[var(--border)] overflow-x-auto', className)}>
      {tabs.map((t) => {
        const isActive = t.id === active;
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => onChange(t.id)}
            className={cn(
              'relative inline-flex items-center gap-1.5 py-2.5 text-[13px] font-medium whitespace-nowrap transition-colors cursor-pointer shrink-0',
              isActive
                ? 'text-[var(--text)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
            )}
          >
            {t.label}
            {t.count !== undefined && (
              <span className="text-[11.5px] tabular-nums text-[var(--text-muted)]">
                {t.count}
              </span>
            )}
            {isActive && (
              <span className="absolute inset-x-0 bottom-[-1px] h-[2px] bg-[var(--text)]" />
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ---------------- ProgressBar ---------------- */
export const ProgressBar: React.FC<{
  value: number;
  max?: number;
  tone?: 'emerald' | 'amber' | 'red' | 'blue';
  className?: string;
}> = ({ value, max = 100, tone = 'emerald', className }) => {
  const pct = Math.max(0, Math.min(100, max > 0 ? (value / max) * 100 : 0));
  const color = {
    emerald: 'bg-[var(--accent)]',
    amber: 'bg-[var(--warning-fill)]',
    red: 'bg-[var(--danger-fill)]',
    blue: 'bg-[var(--slate-blue)]',
  }[tone];
  return (
    <div className={cn('h-1 w-full rounded-full bg-[var(--inset)] overflow-hidden', className)}>
      <div className={cn('h-full rounded-full transition-all duration-300', color)} style={{ width: `${pct}%` }} />
    </div>
  );
};

/* ---------------- EmptyState ---------------- */
export const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="flex flex-col items-center justify-center py-12 px-6 text-center">
    <div className="w-9 h-9 rounded-lg border border-[var(--border)] bg-[var(--inset)] flex items-center justify-center text-[var(--text-muted)] mb-3">
      {icon}
    </div>
    <p className="text-[13.5px] font-medium text-[var(--text)]">{title}</p>
    <p className="text-[12.5px] text-[var(--text-muted)] mt-1 max-w-sm leading-relaxed">{description}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>
);

/* ---------------- Skeleton ---------------- */
export const Skeleton: React.FC<{ className?: string }> = ({ className }) => (
  <div className={cn('cg-skeleton rounded-md', className)} />
);

/* ---------------- Tooltip ---------------- */
export const Tooltip: React.FC<{ text: string; children: React.ReactNode }> = ({ text, children }) => (
  <span className="relative group inline-flex items-center">
    {children}
    <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 z-50 whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-medium text-[var(--text)] cg-popover">
      {text}
    </span>
  </span>
);
