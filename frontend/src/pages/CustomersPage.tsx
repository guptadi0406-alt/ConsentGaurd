import React, { useCallback, useEffect, useState } from 'react';
import { ChevronRight, Eye, EyeOff, RefreshCw, Search } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  fetchCustomers,
  fetchErasureRequests,
  fetchLiveOrders,
  fetchLiveUser,
  fetchUserConsent,
  fetchUserDiscovery,
  grantConsentApi,
  withdrawConsentApi,
  type BackendConsentItem,
  type BackendCustomerItem,
  type BackendDiscoveryResult,
  type BackendErasureRequest,
  type SeedApiUserResponse,
} from '../lib/api';
import { formatDateTime, formatINR, formatShortDate } from '../lib/format';
import type { SeedOrder } from '../types';
import {
  Button,
  Card,
  EmptyState,
  InlineStatus,
  Input,
  PageHeader,
  Select,
  Tabs,
} from '../components/ui/Primitives';
import { DataTable, type Column } from '../components/ui/DataTable';
import { Drawer } from '../components/ui/Modal';

type ProfileTab = 'overview' | 'consent' | 'data' | 'locations' | 'erasure';

export const CustomersPage: React.FC = () => {
  const { routeParam, navigate, revealPII, setRevealPII, bumpRefresh, pushToast } = useApp();

  const [search, setSearch] = useState('');
  const [minorFilter, setMinorFilter] = useState<'all' | 'minor'>('all');
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const [rows, setRows] = useState<BackendCustomerItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [drawerUserId, setDrawerUserId] = useState<string | null>(null);
  const [drawerSummary, setDrawerSummary] = useState<BackendCustomerItem | null>(null);
  const [profileTab, setProfileTab] = useState<ProfileTab>('overview');

  const [liveUser, setLiveUser] = useState<SeedApiUserResponse | null>(null);
  const [liveOrders, setLiveOrders] = useState<SeedOrder[]>([]);
  const [userConsents, setUserConsents] = useState<BackendConsentItem[]>([]);
  const [userDiscovery, setUserDiscovery] = useState<BackendDiscoveryResult | null>(null);
  const [userErasures, setUserErasures] = useState<BackendErasureRequest[]>([]);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [consentBusy, setConsentBusy] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await fetchCustomers({
      search: search.trim() || undefined,
      minor: minorFilter === 'minor',
      mask: !revealPII,
      page,
      limit: pageSize,
    });
    setLoading(false);
    if (!res.ok) {
      setError(res.error ?? 'Failed to load customers');
      return;
    }
    setRows(res.data ?? []);
    setTotal(res.meta?.total ?? (res.data?.length ?? 0));
  }, [search, minorFilter, revealPII, page]);

  useEffect(() => {
    const t = window.setTimeout(() => void loadList(), 120);
    return () => window.clearTimeout(t);
  }, [loadList]);

  const loadProfile = useCallback(async (uid: string) => {
    setDrawerLoading(true);
    const [cRes, oRes, dRes, eRes, listRes] = await Promise.all([
      fetchUserConsent(uid),
      fetchLiveOrders(uid),
      fetchUserDiscovery(uid),
      fetchErasureRequests({ user_id: uid }),
      fetchCustomers({ search: uid, page: 1, limit: 1, mask: !revealPII }),
    ]);
    setDrawerLoading(false);
    if (cRes.ok && cRes.data) setUserConsents(cRes.data.consents);
    if (oRes.ok && Array.isArray(oRes.data)) setLiveOrders(oRes.data);
    if (dRes.ok && dRes.data) setUserDiscovery(dRes.data);
    if (eRes.ok && eRes.data) setUserErasures(eRes.data);
    if (listRes.ok && listRes.data?.[0]) setDrawerSummary(listRes.data[0]);
  }, [revealPII]);

  useEffect(() => {
    if (!routeParam) return;
    setDrawerUserId(routeParam);
    setProfileTab('overview');
    setLiveUser(null);
    void loadProfile(routeParam);
  }, [routeParam, loadProfile]);

  const openProfile = (u: BackendCustomerItem) => {
    setDrawerSummary(u);
    setDrawerUserId(u.id);
    setProfileTab('overview');
    setLiveUser(null);
    navigate('customers', u.id);
    void loadProfile(u.id);
  };

  const closeProfile = () => {
    setDrawerUserId(null);
    navigate('customers');
  };

  const handleFetchFullUser = async (uid: string) => {
    const res = await fetchLiveUser(uid);
    if (res.ok && res.data) {
      setLiveUser(res.data);
      bumpRefresh();
      pushToast({
        title: `Loaded raw profile for ${uid}`,
        description: 'Recorded in access_events and logs/access.log.',
        tone: 'success',
      });
    } else {
      pushToast({ title: 'Failed to load profile', description: res.error ?? 'Error', tone: 'error' });
    }
  };

  const handleConsentAction = async (purpose: string, action: 'grant' | 'withdraw') => {
    if (!drawerUserId) return;
    setConsentBusy(`${purpose}:${action}`);
    const res =
      action === 'grant'
        ? await grantConsentApi({ user_id: drawerUserId, purpose })
        : await withdrawConsentApi({ user_id: drawerUserId, purpose });
    setConsentBusy(null);
    if (!res.ok) {
      pushToast({ title: 'Consent update rejected', description: res.error ?? 'Error', tone: 'error' });
      return;
    }
    const fresh = await fetchUserConsent(drawerUserId);
    if (fresh.ok && fresh.data) setUserConsents(fresh.data.consents);
    bumpRefresh();
    pushToast({ title: `${purpose} ${action === 'grant' ? 'granted' : 'withdrawn'}`, tone: 'success' });
  };

  const columns: Column<BackendCustomerItem>[] = [
    {
      key: 'name',
      header: 'Customer',
      render: (u) => {
        const initials = u.name
          .split(' ')
          .filter(Boolean)
          .slice(0, 2)
          .map((p) => p[0]?.toUpperCase() ?? '')
          .join('') || 'C';
        return (
          <div className="min-w-[180px] flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-full bg-[var(--inset)] border border-[var(--border)] flex items-center justify-center text-[11px] font-medium text-[var(--text-secondary)] shrink-0">
              {initials}
            </span>
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-[var(--text)] flex items-center gap-2">
                <span className="truncate">{u.name}</span>
                {u.is_minor && <span className="text-[11px] font-normal text-[var(--warning)] shrink-0">Under 18</span>}
              </div>
              <div className="text-[12px] text-[var(--text-muted)] truncate">{u.city}</div>
            </div>
          </div>
        );
      },
    },
    {
      key: 'id',
      header: 'ID',
      render: (u) => <span className="text-[12.5px] text-[var(--text-secondary)] tabular-nums">{u.id}</span>,
    },
    {
      key: 'email',
      header: 'Email',
      render: (u) => <span className="text-[12.5px] text-[var(--text-secondary)]">{u.email}</span>,
    },
    {
      key: 'phone',
      header: 'Phone',
      render: (u) => <span className="text-[12.5px] text-[var(--text-secondary)] tabular-nums">{u.phone}</span>,
    },
    {
      key: 'age',
      header: 'Age',
      render: (u) => <span className="text-[12.5px] text-[var(--text-muted)] tabular-nums">{u.age ?? '—'}</span>,
    },
    {
      key: 'created_at',
      header: 'Joined',
      render: (u) => <span className="text-[12.5px] text-[var(--text-muted)] tabular-nums">{formatShortDate(u.created_at)}</span>,
    },
    {
      key: 'chevron',
      header: '',
      headerClassName: 'w-10',
      className: 'w-10 text-right',
      render: () => <ChevronRight className="w-4 h-4 text-[var(--text-muted)] inline-block" />,
    },
  ];

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Customers"
        subtitle="Search and inspect customer privacy profiles, consent choices, and data footprints."
        actions={
          <Button
            variant="secondary"
            size="sm"
            icon={revealPII ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            onClick={() => setRevealPII(!revealPII)}
          >
            {revealPII ? 'Mask PII' : 'Reveal PII'}
          </Button>
        }
      />

      {error && (
        <div className="mb-4 rounded-lg border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-4 py-3 text-[13px] text-[var(--danger)]">
          {error}
        </div>
      )}

      <Card padding="none">
        <div className="p-3.5 border-b border-[var(--border)] flex flex-wrap items-center gap-2.5">
          <div className="w-full sm:w-72">
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              leftIcon={<Search className="w-3.5 h-3.5" />}
              placeholder="Search name, ID, email, or city"
            />
          </div>
          <Select
            value={minorFilter}
            onChange={(e) => {
              setMinorFilter(e.target.value as 'all' | 'minor');
              setPage(1);
            }}
          >
            <option value="all">All customers</option>
            <option value="minor">Under 18 only</option>
          </Select>
          {(search || minorFilter !== 'all') && (
            <Button variant="ghost" size="xs" onClick={() => { setSearch(''); setMinorFilter('all'); setPage(1); }}>
              Reset
            </Button>
          )}
          <span className="ml-auto text-[12px] text-[var(--text-muted)]">
            {loading ? 'Loading…' : `${total} matched`}
          </span>
        </div>

        <DataTable
          data={rows}
          columns={columns}
          rowKey={(u) => u.id}
          onRowClick={openProfile}
          pagination={{ page, pageSize, total, onPageChange: setPage }}
          empty={
            <EmptyState
              icon={<Search className="w-4 h-4" />}
              title={loading ? 'Loading customers…' : 'No matching customers'}
              description={loading ? 'Fetching records from backend.' : 'Try adjusting your search or filter.'}
            />
          }
        />
      </Card>

      <Drawer
        open={drawerUserId !== null}
        onClose={closeProfile}
        width="xl"
        title={drawerSummary?.name ?? drawerUserId ?? ''}
        subtitle={
          drawerSummary && (
            <div className="flex flex-wrap items-center gap-x-2 text-[12.5px]">
              <span className="tabular-nums">{drawerSummary.id}</span>
              <span>·</span>
              <span>{drawerSummary.city}, {drawerSummary.pincode}</span>
              {drawerSummary.age !== null && (
                <>
                  <span>·</span>
                  <span>Age {drawerSummary.age}{drawerSummary.is_minor ? ' (under 18)' : ''}</span>
                </>
              )}
            </div>
          )
        }
        headerActions={
          drawerUserId && (
            <Button variant="outline" size="xs" onClick={() => navigate('lineage', drawerUserId)}>
              View lineage
            </Button>
          )
        }
      >
        {drawerUserId && (
          <div className="space-y-5">
            <Tabs<ProfileTab>
              active={profileTab}
              onChange={setProfileTab}
              tabs={[
                { id: 'overview', label: 'Overview' },
                { id: 'consent', label: 'Consent', count: userConsents.length || 5 },
                { id: 'data', label: 'Orders', count: liveOrders.length },
                { id: 'locations', label: 'Locations', count: userDiscovery?.storage_layers_matched },
                { id: 'erasure', label: 'Erasure', count: userErasures.length },
              ]}
            />

            {drawerLoading && <p className="text-[12.5px] text-[var(--text-muted)]">Loading live data…</p>}

            {profileTab === 'overview' && drawerSummary && (
              <div className="space-y-5">
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-[13px]">
                  {[
                    ['Email', liveUser?.email ?? drawerSummary.email],
                    ['Phone', liveUser?.phone ?? drawerSummary.phone],
                    ['City', drawerSummary.city],
                    ['Pincode', drawerSummary.pincode],
                    ['Joined', formatDateTime(drawerSummary.created_at)],
                    ['Matched stores', userDiscovery ? `${userDiscovery.storage_layers_matched} layers (${userDiscovery.total_records_matched} hits)` : '—'],
                  ].map(([k, v]) => (
                    <div key={k} className="pb-3 border-b border-[var(--border-subtle)]">
                      <dt className="text-[12px] text-[var(--text-muted)]">{k}</dt>
                      <dd className="text-[var(--text)] mt-0.5 break-all">{v}</dd>
                    </div>
                  ))}
                </dl>

                <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-[12px] text-[var(--text-muted)]">
                    Fetching raw profile calls <span className="font-mono-code">GET /api/users/{drawerUserId}</span> and logs an audit event.
                  </p>
                  <Button variant="secondary" size="xs" icon={<RefreshCw className="w-3 h-3" />} onClick={() => void handleFetchFullUser(drawerUserId)}>
                    Load unmasked record
                  </Button>
                </div>
              </div>
            )}

            {profileTab === 'consent' && (
              <div className="divide-y divide-[var(--border-subtle)]">
                {userConsents.map((c) => (
                  <div key={c.purpose} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-3">
                        <span className="text-[13.5px] font-medium text-[var(--text)]">{c.label}</span>
                        <InlineStatus tone={c.status === 'granted' ? 'emerald' : c.status === 'withdrawn' ? 'red' : 'amber'} className="text-[12px]">
                          {c.status === 'granted' ? 'Granted' : c.status === 'withdrawn' ? 'Withdrawn' : 'Pending'}
                        </InlineStatus>
                      </div>
                      <p className="text-[12.5px] text-[var(--text-muted)] mt-0.5">{c.description}</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        variant="outline"
                        size="xs"
                        className="w-[74px]"
                        loading={consentBusy === `${c.purpose}:grant`}
                        disabled={c.status === 'granted'}
                        onClick={() => void handleConsentAction(c.purpose, 'grant')}
                      >
                        Grant
                      </Button>
                      <Button
                        variant="outline"
                        size="xs"
                        className="w-[74px]"
                        loading={consentBusy === `${c.purpose}:withdraw`}
                        disabled={c.status === 'withdrawn'}
                        onClick={() => void handleConsentAction(c.purpose, 'withdraw')}
                      >
                        Withdraw
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {profileTab === 'data' && (
              <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border)]">
                {liveOrders.length === 0 ? (
                  <p className="py-6 text-[13px] text-[var(--text-muted)]">No orders returned for {drawerUserId}.</p>
                ) : (
                  liveOrders.map((o) => (
                    <div key={o.id} className="py-3 flex items-center justify-between gap-3 text-[13px]">
                      <div>
                        <div className="text-[var(--text)] font-medium">#{o.id} · {o.item}</div>
                        <div className="text-[12px] text-[var(--text-muted)] mt-0.5">{o.ship_address} · {formatShortDate(o.created_at)}</div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="text-[var(--text)]">{formatINR(o.amount)}</div>
                        <div className="text-[11.5px] text-[var(--text-muted)] capitalize">{o.status}</div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {profileTab === 'locations' && (
              <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border)]">
                {(userDiscovery?.storage_summary ?? []).map((s) => (
                  <div key={s.storage_type} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-[var(--text)]">{s.storage_type}</div>
                      <div className="text-[12px] font-mono-code text-[var(--text-muted)] truncate">{s.storage_location}</div>
                    </div>
                    <InlineStatus tone={s.records_matched === 0 ? 'muted' : s.storage_type === 'backups' ? 'amber' : 'emerald'}>
                      {s.records_matched} {s.records_matched === 1 ? 'record' : 'records'}
                    </InlineStatus>
                  </div>
                ))}
              </div>
            )}

            {profileTab === 'erasure' && (
              <div>
                {userErasures.length === 0 ? (
                  <p className="py-8 text-center text-[13px] text-[var(--text-muted)]">No erasure requests for {drawerUserId}.</p>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border)]">
                    {userErasures.map((r) => (
                      <div key={r.id} className="py-3.5 flex items-center justify-between gap-3">
                        <div>
                          <div className="text-[13px] font-medium text-[var(--text)]">{r.id}</div>
                          <div className="text-[12px] text-[var(--text-muted)] mt-0.5">{r.status} · {formatDateTime(r.requested_at)}</div>
                        </div>
                        <Button variant="outline" size="xs" onClick={() => navigate('erasure', r.id)}>Open</Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
};
