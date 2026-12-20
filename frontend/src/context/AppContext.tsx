import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { LiveApiState, NavRoute, NotificationItem, ToastMessage } from '../types';
import { subscribeArchitectureTraces, type ArchitectureTrace } from '../lib/architectureBus';
import {
  fetchCustomers,
  fetchDashboardOverview,
  fetchHealth,
  fetchIncidents,
  getActiveActor,
  setActiveActor,
  type BackendCustomerItem,
  type BackendDashboardOverview,
  type HealthData,
} from '../lib/api';

export interface RouteState {
  route: NavRoute;
  param: string | null;
}

const VALID_ROUTES: NavRoute[] = [
  'overview',
  'customers',
  'consent',
  'discovery',
  'lineage',
  'erasure',
  'retention',
  'breach',
  'incidents',
  'audit',
  'settings',
];

function parseHash(): RouteState {
  const raw = window.location.hash.replace(/^#\/?/, '').trim();
  if (!raw) return { route: 'overview', param: null };
  const [first, second] = raw.split('/');
  const route = VALID_ROUTES.includes(first as NavRoute) ? (first as NavRoute) : 'overview';
  return { route, param: second ? decodeURIComponent(second) : null };
}

interface AppContextValue {
  route: NavRoute;
  routeParam: string | null;
  navigate: (route: NavRoute, param?: string | null) => void;

  theme: 'dark' | 'light';
  toggleTheme: () => void;

  liveApi: LiveApiState;
  health: HealthData | null;
  checkLiveApi: () => Promise<void>;

  overview: BackendDashboardOverview | null;
  openIncidentsCount: number;
  refreshVersion: number;
  bumpRefresh: () => void;

  customerOptions: BackendCustomerItem[];

  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;

  toasts: ToastMessage[];
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;

  notifications: NotificationItem[];
  markAllNotificationsRead: () => void;

  selectedCustomerId: string;
  setSelectedCustomerId: (id: string) => void;

  revealPII: boolean;
  setRevealPII: (v: boolean) => void;

  archDrawerOpen: boolean;
  setArchDrawerOpen: (open: boolean) => void;
  archTraces: ArchitectureTrace[];

  actor: { id: string; role: string };
  setActor: (id: string, role: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [routeState, setRouteState] = useState<RouteState>(() => parseHash());
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem('cg-theme-v2');
    return saved === 'dark' ? 'dark' : 'light';
  });

  const [liveApi, setLiveApi] = useState<LiveApiState>({
    status: 'checking',
    checkedAt: null,
    endpoint: '/api/privacy/health',
    error: null,
    liveOrderCountFor402: null,
  });
  const [health, setHealth] = useState<HealthData | null>(null);
  const [overview, setOverview] = useState<BackendDashboardOverview | null>(null);
  const [openIncidentsCount, setOpenIncidentsCount] = useState(0);
  const [customerOptions, setCustomerOptions] = useState<BackendCustomerItem[]>([]);
  const [refreshVersion, setRefreshVersion] = useState(0);

  const [commandOpen, setCommandOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [readNotifIds, setReadNotifIds] = useState<Set<string>>(() => new Set());
  const [selectedCustomerId, setSelectedCustomerId] = useState('user_402');
  const [revealPII, setRevealPII] = useState(false);
  const [archDrawerOpen, setArchDrawerOpen] = useState(false);
  const [archTraces, setArchTraces] = useState<ArchitectureTrace[]>([]);
  const [actor, setActorState] = useState<{ id: string; role: string }>(() => getActiveActor());

  const setActor = useCallback((id: string, role: string) => {
    setActiveActor(id, role);
    setActorState({ id, role });
  }, []);

  useEffect(() => {
    return subscribeArchitectureTraces(setArchTraces);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('cg-theme-v2', theme);
  }, [theme]);

  useEffect(() => {
    const onHash = () => setRouteState(parseHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((o) => !o);
      } else if (
        e.key === '/' &&
        !(e.target instanceof HTMLInputElement) &&
        !(e.target instanceof HTMLTextAreaElement) &&
        !(e.target instanceof HTMLSelectElement)
      ) {
        e.preventDefault();
        setCommandOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const navigate = useCallback((route: NavRoute, param?: string | null) => {
    const hash = param ? `#/${route}/${encodeURIComponent(param)}` : `#/${route}`;
    if (window.location.hash !== hash) {
      window.location.hash = hash;
    } else {
      setRouteState({ route, param: param ?? null });
    }
    if (param && (route === 'customers' || route === 'discovery' || route === 'lineage' || route === 'consent')) {
      setSelectedCustomerId(param);
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
  }, []);

  const pushToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const bumpRefresh = useCallback(() => {
    setRefreshVersion((v) => v + 1);
  }, []);

  const checkLiveApi = useCallback(async () => {
    setLiveApi((prev) => ({ ...prev, status: 'checking' }));
    const res = await fetchHealth();
    if (res.ok && res.data) {
      setHealth(res.data);
      setLiveApi({
        status: 'online',
        checkedAt: new Date().toISOString(),
        endpoint: res.endpoint,
        error: null,
        liveOrderCountFor402: null,
      });
    } else {
      setHealth(null);
      setLiveApi({
        status: 'offline',
        checkedAt: new Date().toISOString(),
        endpoint: res.endpoint,
        error: res.error,
        liveOrderCountFor402: null,
      });
    }
  }, []);

  // Load live backend shell data whenever health checks pass or refreshVersion bumps
  useEffect(() => {
    void checkLiveApi();
  }, [checkLiveApi]);

  useEffect(() => {
    let active = true;
    (async () => {
      const [ovRes, incRes, custRes, u402Res] = await Promise.all([
        fetchDashboardOverview(),
        fetchIncidents({ page: 1, limit: 25 }),
        fetchCustomers({ page: 1, limit: 100, mask: true }),
        fetchCustomers({ search: 'user_402', page: 1, limit: 1, mask: true }),
      ]);
      if (!active) return;

      if (ovRes.ok && ovRes.data) {
        setOverview(ovRes.data);
      }

      if (incRes.ok && incRes.data) {
        const open = incRes.data.filter((i) => i.status !== 'RESOLVED');
        setOpenIncidentsCount(open.length);
        setNotifications(
          open.slice(0, 6).map((inc) => ({
            id: inc.id,
            title: inc.rule_name,
            detail: inc.reason,
            ts: inc.detected_at,
            tone: inc.severity === 'CRITICAL' ? 'danger' : inc.severity === 'HIGH' ? 'warning' : 'info',
            route: 'incidents',
            unread: !readNotifIds.has(inc.id),
          }))
        );
      }

      if (custRes.ok && custRes.data) {
        const list = [...custRes.data];
        const u402 = u402Res.ok && u402Res.data?.[0] ? u402Res.data[0] : null;
        if (u402 && !list.some((x) => x.id === 'user_402')) {
          list.unshift(u402);
        } else if (u402) {
          list.sort((a, b) => (a.id === 'user_402' ? -1 : b.id === 'user_402' ? 1 : a.id.localeCompare(b.id)));
        }
        setCustomerOptions(list);
      }
    })();
    return () => {
      active = false;
    };
  }, [refreshVersion, readNotifIds]);

  const markAllNotificationsRead = useCallback(() => {
    setReadNotifIds((prev) => {
      const next = new Set(prev);
      notifications.forEach((n) => next.add(n.id));
      return next;
    });
    setNotifications((prev) => prev.map((n) => ({ ...n, unread: false })));
  }, [notifications]);

  const value = useMemo<AppContextValue>(
    () => ({
      route: routeState.route,
      routeParam: routeState.param,
      navigate,
      theme,
      toggleTheme,
      liveApi,
      health,
      checkLiveApi,
      overview,
      openIncidentsCount,
      refreshVersion,
      bumpRefresh,
      customerOptions,
      commandOpen,
      setCommandOpen,
      toasts,
      pushToast,
      dismissToast,
      notifications,
      markAllNotificationsRead,
      selectedCustomerId,
      setSelectedCustomerId,
      revealPII,
      setRevealPII,
      archDrawerOpen,
      setArchDrawerOpen,
      archTraces,
      actor,
      setActor,
    }),
    [
      routeState,
      navigate,
      theme,
      toggleTheme,
      liveApi,
      health,
      checkLiveApi,
      overview,
      openIncidentsCount,
      refreshVersion,
      bumpRefresh,
      customerOptions,
      commandOpen,
      toasts,
      pushToast,
      dismissToast,
      notifications,
      markAllNotificationsRead,
      selectedCustomerId,
      revealPII,
      archDrawerOpen,
      archTraces,
      actor,
      setActor,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
