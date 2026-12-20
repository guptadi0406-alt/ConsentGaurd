import React, { useState } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { Sidebar } from './components/layout/Sidebar';
import { Topbar } from './components/layout/Topbar';
import { CommandSearch } from './components/layout/CommandSearch';
import { ArchitectureDrawer } from './components/layout/ArchitectureDrawer';
import { ToastContainer } from './components/ui/Toast';
import { cn } from './lib/format';

import { OverviewPage } from './pages/OverviewPage';
import { CustomersPage } from './pages/CustomersPage';
import { ConsentPage } from './pages/ConsentPage';
import { DataDiscoveryPage } from './pages/DataDiscoveryPage';
import { DataLineagePage } from './pages/DataLineagePage';
import { ErasureCenterPage } from './pages/ErasureCenterPage';
import { RetentionPage } from './pages/RetentionPage';
import { BreachDetectionPage } from './pages/BreachDetectionPage';
import { IncidentResponsePage } from './pages/IncidentResponsePage';
import { AuditLogsPage } from './pages/AuditLogsPage';
import { SettingsPage } from './pages/SettingsPage';

const AppShell: React.FC = () => {
  const { route } = useApp();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const renderPage = () => {
    switch (route) {
      case 'overview':
        return <OverviewPage />;
      case 'customers':
        return <CustomersPage />;
      case 'consent':
        return <ConsentPage />;
      case 'discovery':
        return <DataDiscoveryPage />;
      case 'lineage':
        return <DataLineagePage />;
      case 'erasure':
        return <ErasureCenterPage />;
      case 'retention':
        return <RetentionPage />;
      case 'breach':
        return <BreachDetectionPage />;
      case 'incidents':
        return <IncidentResponsePage />;
      case 'audit':
        return <AuditLogsPage />;
      case 'settings':
        return <SettingsPage />;
      default:
        return <OverviewPage />;
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex">
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div
        className={cn(
          'flex-1 min-w-0 flex flex-col transition-[margin-left] duration-150 ease-out',
          sidebarCollapsed ? 'lg:ml-[56px]' : 'lg:ml-[220px]'
        )}
      >
        <Topbar onOpenMobile={() => setMobileOpen(true)} />
        <main className="flex-1 w-full max-w-[1400px] mx-auto px-5 lg:px-7 py-6">
          {renderPage()}
        </main>
        <footer className="border-t border-[var(--border)] px-4 lg:px-6 py-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
          <span>
            <strong className="text-[var(--text-secondary)]">ConsentGuard</strong> · CodeBharat 2026 PS6 · Live SQLite &amp; file governance
          </span>
          <span className="font-mono-code">Synthetic seed data · app.py untouched</span>
        </footer>
      </div>

      <CommandSearch />
      <ArchitectureDrawer />
      <ToastContainer />
    </div>
  );
};

export function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}

export default App;
