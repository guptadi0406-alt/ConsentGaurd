import React from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { cn } from '../../lib/format';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useApp();
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 w-full max-w-sm pointer-events-none">
      {toasts.map((t) => {
        const icon = {
          success: <CheckCircle2 className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />,
          error: <XCircle className="w-4 h-4 text-[var(--danger)] shrink-0 mt-0.5" />,
          warning: <AlertTriangle className="w-4 h-4 text-[var(--warning)] shrink-0 mt-0.5" />,
          info: <Info className="w-4 h-4 text-[var(--info)] shrink-0 mt-0.5" />,
        }[t.tone];

        const border = {
          success: 'border-[var(--border-accent)]',
          error: 'border-[var(--danger)]/30',
          warning: 'border-[var(--warning)]/30',
          info: 'border-[var(--border-strong)]',
        }[t.tone];

        return (
          <div
            key={t.id}
            className={cn(
              'pointer-events-auto cg-popover rounded-lg px-3.5 py-3 flex items-start gap-2.5 animate-fade-in border',
              border
            )}
          >
            {icon}
            <div className="min-w-0 flex-1">
              <p className="text-[12.5px] font-medium text-[var(--text)] leading-4">{t.title}</p>
              {t.description && (
                <p className="text-[11.5px] text-[var(--text-muted)] mt-1 leading-relaxed">{t.description}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              aria-label="Dismiss notification"
              className="text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer p-0.5"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
