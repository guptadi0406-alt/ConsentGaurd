import React, { useEffect, useRef, useState } from 'react';
import { Activity, Bell, Check, Menu, Moon, Search, Sun } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { NAV_ITEMS } from './Sidebar';
import { formatDateTime } from '../../lib/format';
import { StatusDot } from '../ui/Primitives';

export const Topbar: React.FC<{ onOpenMobile: () => void }> = ({ onOpenMobile }) => {
  const {
    route,
    routeParam,
    theme,
    toggleTheme,
    setCommandOpen,
    notifications,
    markAllNotificationsRead,
    navigate,
    liveApi,
    checkLiveApi,
    archDrawerOpen,
    setArchDrawerOpen,
    archTraces,
    actor,
    setActor,
    pushToast,
  } = useApp();

  const isFlowRunning = archTraces[0]?.phase === 'running';

  const [notifOpen, setNotifOpen] = useState(false);
  const [actorOpen, setActorOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);
  const actorRef = useRef<HTMLDivElement>(null);

  const currentItem = NAV_ITEMS.find((i) => i.id === route) ?? NAV_ITEMS[0];
  const unreadCount = notifications.filter((n) => n.unread).length;

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) setNotifOpen(false);
      if (actorRef.current && !actorRef.current.contains(e.target as Node)) setActorOpen(false);
    };
    if (notifOpen || actorOpen) window.addEventListener('mousedown', onClick);
    return () => window.removeEventListener('mousedown', onClick);
  }, [notifOpen, actorOpen]);

  const ACTOR_PRESETS = [
    { id: 'dpo', role: 'dpo', label: 'Data Protection Officer', short: 'DO' },
    { id: 'support', role: 'support', label: 'Customer Support', short: 'CS' },
    { id: 'staff_9', role: 'staff', label: 'Staff Exporter (staff_9)', short: 'S9' },
  ];
  const currentActorShort = ACTOR_PRESETS.find((a) => a.id === actor.id)?.short ?? actor.id.slice(0, 2).toUpperCase();

  return (
    <header className="sticky top-0 z-20 h-14 bg-[var(--bg)] border-b border-[var(--border)] px-5 lg:px-7 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobile}
          aria-label="Open menu"
          className="lg:hidden w-8 h-8 rounded-md flex items-center justify-center border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] cursor-pointer"
        >
          <Menu className="w-4 h-4" />
        </button>

        <div className="min-w-0 flex items-center gap-2 text-[13px]">
          <span className="font-medium text-[var(--text)] truncate">{currentItem.label}</span>
          {routeParam && (
            <>
              <span className="text-[var(--text-muted)]">/</span>
              <span className="text-[var(--text-secondary)] truncate">{routeParam}</span>
            </>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => setCommandOpen(true)}
          className="hidden md:flex items-center gap-2 h-8 w-56 lg:w-64 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[12.5px] text-[var(--text-muted)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
        >
          <Search className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate flex-1 text-left">Search customer…</span>
          <kbd className="rounded border border-[var(--border)] px-1.5 py-0.5 text-[10px] font-mono-code leading-none text-[var(--text-muted)]">
            /
          </kbd>
        </button>
        <button
          type="button"
          onClick={() => setCommandOpen(true)}
          aria-label="Search"
          className="md:hidden w-8 h-8 rounded-md border border-[var(--border)] bg-[var(--surface)] flex items-center justify-center text-[var(--text-secondary)] cursor-pointer"
        >
          <Search className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setArchDrawerOpen(!archDrawerOpen)}
          title="Toggle live architecture execution flow"
          className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border transition-colors cursor-pointer text-[12px] font-medium whitespace-nowrap ${
            archDrawerOpen
              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)]'
          }`}
        >
          <Activity className={`w-3.5 h-3.5 ${isFlowRunning ? 'animate-pulse text-[var(--accent)]' : ''}`} />
          <span className="hidden sm:inline">Live Flow</span>
          {archTraces.length > 0 && (
            <span className="text-[10.5px] font-mono-code px-1 rounded bg-[var(--inset)] text-[var(--text-muted)]">
              {archTraces.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => void checkLiveApi()}
          title="Check seed backend connection"
          className="hidden xl:inline-flex items-center gap-2 h-8 px-2.5 rounded-md border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer text-[12px] text-[var(--text-secondary)] whitespace-nowrap"
        >
          <StatusDot
            tone={liveApi.status === 'online' ? 'emerald' : liveApi.status === 'checking' ? 'amber' : 'muted'}
          />
          <span>{liveApi.status === 'online' ? 'Connected' : liveApi.status === 'checking' ? 'Checking' : 'Offline'}</span>
        </button>

        <div className="relative" ref={notifRef}>
          <button
            type="button"
            onClick={() => setNotifOpen((o) => !o)}
            aria-label="Notifications"
            className="relative w-8 h-8 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
          >
            <Bell className="w-4 h-4" />
            {unreadCount > 0 && (
              <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />
            )}
          </button>

          {notifOpen && (
            <div className="absolute right-0 mt-2 w-80 cg-popover rounded-lg overflow-hidden animate-fade-in z-50">
              <div className="px-4 py-2.5 border-b border-[var(--border)] flex items-center justify-between">
                <span className="text-[13px] font-semibold text-[var(--text)]">Notifications</span>
                <button
                  type="button"
                  onClick={markAllNotificationsRead}
                  className="text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                >
                  Mark read
                </button>
              </div>
              <div className="max-h-80 overflow-y-auto divide-y divide-[var(--border-subtle)]">
                {notifications.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      navigate(n.route);
                      setNotifOpen(false);
                    }}
                    className="w-full text-left px-4 py-3 hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
                  >
                    <p className={`text-[12.5px] leading-4 ${n.unread ? 'font-medium text-[var(--text)]' : 'text-[var(--text-secondary)]'}`}>
                      {n.title}
                    </p>
                    <p className="text-[12px] text-[var(--text-muted)] mt-1 leading-relaxed">{n.detail}</p>
                    <p className="text-[11px] text-[var(--text-muted)] mt-1">{formatDateTime(n.ts)}</p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={toggleTheme}
          aria-label="Toggle theme"
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="w-8 h-8 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        <div className="relative" ref={actorRef}>
          <button
            type="button"
            onClick={() => setActorOpen((o) => !o)}
            title={`Active actor: ${actor.id} (${actor.role})`}
            className="h-7 w-7 rounded-full bg-[var(--nav-active)] border border-[var(--border)] hover:border-[var(--border-strong)] flex items-center justify-center text-[11px] font-medium text-[var(--text-secondary)] ml-0.5 cursor-pointer transition-colors"
          >
            {currentActorShort}
          </button>
          {actorOpen && (
            <div className="absolute right-0 mt-2 w-60 cg-popover rounded-lg overflow-hidden animate-fade-in z-50">
              <div className="px-3.5 py-2.5 border-b border-[var(--border)]">
                <div className="text-[12px] font-semibold text-[var(--text)]">Active Actor</div>
                <div className="text-[11px] text-[var(--text-muted)] mt-0.5">Sent via X-Actor-Id &amp; X-Actor-Role</div>
              </div>
              <div className="p-1.5 space-y-0.5">
                {ACTOR_PRESETS.map((preset) => {
                  const selected = actor.id === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setActor(preset.id, preset.role);
                        setActorOpen(false);
                        pushToast({
                          title: `Switched actor to ${preset.id}`,
                          description: `Role: ${preset.role}`,
                          tone: 'info',
                        });
                      }}
                      className="w-full text-left px-2.5 py-2 rounded-md hover:bg-[var(--surface-hover)] flex items-center justify-between gap-2 cursor-pointer transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-medium text-[var(--text)] truncate">{preset.label}</div>
                        <div className="text-[11px] font-mono-code text-[var(--text-muted)]">{preset.id} · {preset.role}</div>
                      </div>
                      {selected && <Check className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
