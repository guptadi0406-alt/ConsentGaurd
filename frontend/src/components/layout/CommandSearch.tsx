import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { fetchAuditEvents, fetchCustomers, fetchIncidents, type BackendAuditEvent, type BackendCustomerItem, type BackendIncident } from '../../lib/api';
import { NAV_ITEMS } from './Sidebar';

export const CommandSearch: React.FC = () => {
  const { commandOpen, setCommandOpen, navigate } = useApp();
  const [query, setQuery] = useState('');
  const [customers, setCustomers] = useState<BackendCustomerItem[]>([]);
  const [incidents, setIncidents] = useState<BackendIncident[]>([]);
  const [auditHits, setAuditHits] = useState<BackendAuditEvent[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (commandOpen) {
      setQuery('');
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [commandOpen]);

  useEffect(() => {
    if (!commandOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCommandOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [commandOpen, setCommandOpen]);

  useEffect(() => {
    if (!commandOpen) return;
    const q = query.trim();
    const timer = window.setTimeout(async () => {
      const [cRes, iRes, aRes] = await Promise.all([
        fetchCustomers({ search: q || undefined, page: 1, limit: 5, mask: true }),
        fetchIncidents({ page: 1, limit: 5 }),
        q ? fetchAuditEvents({ search: q.replace(/^0x/i, ''), page: 1, limit: 4 }) : Promise.resolve(null),
      ]);
      if (cRes.ok && cRes.data) setCustomers(cRes.data);
      if (iRes.ok && iRes.data) {
        const ql = q.toLowerCase();
        setIncidents(
          iRes.data
            .filter((inc) => !ql || inc.id.toLowerCase().includes(ql) || inc.rule_name.toLowerCase().includes(ql) || inc.actor_id.toLowerCase().includes(ql))
            .slice(0, 3)
        );
      }
      if (aRes && aRes.ok && aRes.data) setAuditHits(aRes.data);
      else setAuditHits([]);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [commandOpen, query]);

  if (!commandOpen) return null;

  const q = query.trim().toLowerCase();
  const pages = NAV_ITEMS.filter((i) => !q || i.label.toLowerCase().includes(q) || i.group.toLowerCase().includes(q));

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4">
      <div className="absolute inset-0 bg-black/50" onClick={() => setCommandOpen(false)} />
      <div className="relative w-full max-w-lg cg-popover rounded-lg overflow-hidden animate-fade-in">
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-[var(--border)]">
          <Search className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search customers, pages, or audit events…"
            className="w-full bg-transparent text-[13.5px] text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <kbd className="rounded border border-[var(--border)] px-1.5 py-0.5 text-[10px] font-mono-code text-[var(--text-muted)]">
            Esc
          </kbd>
        </div>

        <div className="max-h-[400px] overflow-y-auto p-2 space-y-3">
          {customers.length > 0 && (
            <div>
              <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)]">Customers</div>
              {customers.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => {
                    navigate('customers', u.id);
                    setCommandOpen(false);
                  }}
                  className="w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-md hover:bg-[var(--surface-hover)] cursor-pointer text-left"
                >
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-[var(--text)] truncate">
                      {u.name}
                      <span className="ml-2 font-normal text-[12px] text-[var(--text-muted)] tabular-nums">{u.id}</span>
                    </div>
                    <div className="text-[12px] text-[var(--text-muted)] truncate">{u.email}</div>
                  </div>
                  <span className="text-[11.5px] text-[var(--text-muted)] shrink-0">{u.city}</span>
                </button>
              ))}
            </div>
          )}

          {incidents.length > 0 && (
            <div>
              <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)]">Incidents</div>
              {incidents.map((inc) => (
                <button
                  key={inc.id}
                  type="button"
                  onClick={() => {
                    navigate('incidents', inc.id);
                    setCommandOpen(false);
                  }}
                  className="w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-md hover:bg-[var(--surface-hover)] cursor-pointer text-left"
                >
                  <div className="min-w-0">
                    <div className="text-[13px] text-[var(--text)] truncate">{inc.rule_name}</div>
                    <div className="text-[11.5px] text-[var(--text-muted)]">{inc.id}</div>
                  </div>
                  <span className="text-[11.5px] text-[var(--text-muted)] shrink-0">{inc.severity}</span>
                </button>
              ))}
            </div>
          )}

          {auditHits.length > 0 && (
            <div>
              <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)]">Audit events</div>
              {auditHits.map((ev) => (
                <button
                  key={ev.event_id}
                  type="button"
                  onClick={() => {
                    navigate('audit');
                    setCommandOpen(false);
                  }}
                  className="w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-md hover:bg-[var(--surface-hover)] cursor-pointer text-left"
                >
                  <div className="min-w-0">
                    <div className="text-[13px] text-[var(--text)] truncate">{ev.event_type}</div>
                    <div className="text-[11.5px] font-mono-code text-[var(--text-muted)]">
                      {ev.event_id} · 0x{ev.curr_hash.slice(0, 6)}...{ev.curr_hash.slice(-4)}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {pages.length > 0 && (
            <div>
              <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)]">Pages</div>
              {pages.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    navigate(p.id);
                    setCommandOpen(false);
                  }}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-md hover:bg-[var(--surface-hover)] cursor-pointer text-left"
                >
                  <span className="text-[13px] text-[var(--text)]">{p.label}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                </button>
              ))}
            </div>
          )}

          {customers.length === 0 && incidents.length === 0 && pages.length === 0 && auditHits.length === 0 && (
            <div className="py-8 text-center text-[13px] text-[var(--text-muted)]">No results for &ldquo;{query}&rdquo;</div>
          )}
        </div>
      </div>
    </div>
  );
};
