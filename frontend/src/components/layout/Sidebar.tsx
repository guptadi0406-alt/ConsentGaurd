import React from 'react';
import {
  LayoutGrid,
  Users,
  CheckCircle2,
  Database,
  GitBranch,
  Trash2,
  Clock,
  AlertTriangle,
  Flag,
  FileText,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { cn } from '../../lib/format';
import type { NavRoute } from '../../types';

export interface NavItem {
  id: NavRoute;
  label: string;
  icon: React.FC<{ className?: string }>;
  group: 'Governance' | 'Data lifecycle' | 'Security' | 'System';
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid, group: 'Governance' },
  { id: 'customers', label: 'Customers', icon: Users, group: 'Governance' },
  { id: 'consent', label: 'Consent', icon: CheckCircle2, group: 'Governance' },
  { id: 'discovery', label: 'Data discovery', icon: Database, group: 'Data lifecycle' },
  { id: 'lineage', label: 'Data lineage', icon: GitBranch, group: 'Data lifecycle' },
  { id: 'erasure', label: 'Erasure requests', icon: Trash2, group: 'Data lifecycle' },
  { id: 'retention', label: 'Retention', icon: Clock, group: 'Data lifecycle' },
  { id: 'breach', label: 'Breach monitor', icon: AlertTriangle, group: 'Security' },
  { id: 'incidents', label: 'Incidents', icon: Flag, group: 'Security' },
  { id: 'audit', label: 'Audit log', icon: FileText, group: 'Security' },
  { id: 'settings', label: 'Settings', icon: Settings, group: 'System' },
];

const TOP_GROUPS: NavItem['group'][] = ['Governance', 'Data lifecycle', 'Security'];

/* Clean typographic wordmark paired with a minimal monochrome dot-bar emblem */
export const ConsentGuardLogo: React.FC<{ collapsed?: boolean }> = ({ collapsed }) => (
  <div className="flex items-center gap-2 min-w-0">
    <span className="inline-flex h-6 w-6 items-center justify-center rounded-[5px] bg-[var(--cta-bg)] text-[var(--cta-text)] text-[11px] font-semibold tracking-tight shrink-0">
      C
    </span>
    {!collapsed && (
      <span className="text-[14px] font-semibold tracking-[-0.02em] text-[var(--text)] truncate">
        ConsentGuard
      </span>
    )}
  </div>
);

export const Sidebar: React.FC<{
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}> = ({ collapsed, onToggleCollapse, mobileOpen, onCloseMobile }) => {
  const { route, navigate, openIncidentsCount } = useApp();
  const openIncidents = openIncidentsCount;

  const renderNavBtn = (item: NavItem, isMobile: boolean) => {
    const Icon = item.icon;
    const active = route === item.id;
    const badgeCount = item.id === 'incidents' && openIncidents > 0 ? openIncidents : null;

    return (
      <button
        key={item.id}
        type="button"
        title={collapsed && !isMobile ? item.label : undefined}
        onClick={() => {
          navigate(item.id);
          if (isMobile) onCloseMobile();
        }}
        className={cn(
          'w-full flex items-center gap-2.5 rounded-md px-2.5 h-8 text-[13px] transition-colors duration-100 cursor-pointer',
          collapsed && !isMobile && 'justify-center px-0',
          active
            ? 'bg-[var(--nav-active)] text-[var(--text)] font-medium'
            : 'text-[var(--text-secondary)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)]/70'
        )}
      >
        <Icon className={cn('w-[15px] h-[15px] shrink-0', active ? 'text-[var(--text)]' : 'text-[var(--text-muted)]')} />
        {(!collapsed || isMobile) && (
          <>
            <span className="truncate flex-1 text-left">{item.label}</span>
            {badgeCount !== null && (
              <span className="text-[11px] tabular-nums text-[var(--text-muted)] font-medium">
                {badgeCount}
              </span>
            )}
          </>
        )}
      </button>
    );
  };

  const settingsItem = NAV_ITEMS.find((i) => i.id === 'settings')!;

  const content = (isMobile: boolean) => (
    <div className="flex flex-col h-full bg-[var(--bg-sidebar)] border-r border-[var(--border)] select-none">
      <div
        className={cn(
          'h-14 px-4 flex items-center justify-between',
          collapsed && !isMobile && 'justify-center px-2'
        )}
      >
        <button
          type="button"
          onClick={() => {
            navigate('overview');
            if (isMobile) onCloseMobile();
          }}
          className="cursor-pointer text-left min-w-0 focus:outline-none"
        >
          <ConsentGuardLogo collapsed={collapsed && !isMobile} />
        </button>
        {isMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation"
            className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <nav className="flex-1 overflow-y-auto px-2.5 py-2 space-y-5">
        {TOP_GROUPS.map((group) => {
          const items = NAV_ITEMS.filter((i) => i.group === group);
          return (
            <div key={group}>
              {(!collapsed || isMobile) && (
                <div className="px-2.5 pb-1 text-[11px] font-medium text-[var(--text-muted)]">
                  {group}
                </div>
              )}
              <div className="space-y-0.5">{items.map((item) => renderNavBtn(item, isMobile))}</div>
            </div>
          );
        })}
      </nav>

      <div className="px-2.5 py-3 border-t border-[var(--border)] space-y-1.5">
        {renderNavBtn(settingsItem, isMobile)}

        {(!collapsed || isMobile) && (
          <p className="px-2.5 pt-1 text-[11px] leading-[1.4] text-[var(--text-muted)]">
            Guidance only — not legal advice.
          </p>
        )}

        {!isMobile && (
          <button
            type="button"
            onClick={onToggleCollapse}
            className={cn(
              'w-full flex items-center gap-2 rounded-md px-2.5 h-7 text-[12px] text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)]/70 transition-colors cursor-pointer',
              collapsed && 'justify-center px-0'
            )}
          >
            {collapsed ? <PanelLeftOpen className="w-3.5 h-3.5" /> : <PanelLeftClose className="w-3.5 h-3.5" />}
            {!collapsed && <span>Collapse</span>}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      <aside
        className={cn(
          'hidden lg:block fixed inset-y-0 left-0 z-30 transition-[width] duration-150 ease-out',
          collapsed ? 'w-[56px]' : 'w-[220px]'
        )}
      >
        {content(false)}
      </aside>

      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="absolute inset-0 bg-black/45" onClick={onCloseMobile} />
          <aside className="relative w-[236px] h-full z-10 animate-fade-in">{content(true)}</aside>
        </div>
      )}
    </>
  );
};
