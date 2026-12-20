import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  FileText,
  Fuel,
  LogOut,
  Menu,
  Plus,
  Settings,
} from 'lucide-react';
import { apiRequest } from '../lib/apiClient';
import { nextStationCode } from '../lib/toinkEngine';
import type { AdminStatePayload, StationFeed } from '../types/toink';
import { DashboardView } from './DashboardView';
import { DataView } from './DataView';
import { ReportsView } from './ReportsView';
import { SettingsView } from './SettingsView';
import { StationFormPayload, StationsView } from './StationsView';
import { ToinkLogo } from './ToinkLogo';

type TabKey = 'dash' | 'rep' | 'stn' | 'data' | 'set';

const TABS: { key: TabKey; label: string; icon: typeof BarChart3 }[] = [
  { key: 'dash', label: 'Dashboard', icon: BarChart3 },
  { key: 'rep', label: 'Reports', icon: FileText },
  { key: 'set', label: 'Settings', icon: Settings },
];

interface AdminAppProps {
  onOpenToinkStation: () => void;
  onOpenToinkDeveloper: () => void;
}

export function AdminApp({
  onOpenToinkStation,
  onOpenToinkDeveloper: _onOpenToinkDeveloper,
}: AdminAppProps) {
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminUsername, setAdminUsername] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [adminState, setAdminState] = useState<AdminStatePayload>({
    stations: [],
    feeds: {},
    stationLink: '/',
  });
  const [stateLoaded, setStateLoaded] = useState(false);
  const [stateLoading, setStateLoading] = useState(false);
  const stateLoadedRef = useRef(false);

  const [tab, setTab] = useState<TabKey>('dash');
  const [dashboardDate, setDashboardDate] = useState<string>('');
  const [reportStationId, setReportStationId] = useState<string>('');
  const [reportDate, setReportDate] = useState<string>('');
  const [editingMode, setEditingMode] = useState<'new' | number | null>(null);
  const [stationDraft, setStationDraft] = useState<Partial<StationFormPayload>>({});
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [filterConnectedOnly, setFilterConnectedOnly] = useState<boolean>(true);
  const [logoutNotice, setLogoutNotice] = useState('');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(
    () => localStorage.getItem('toink_admin_sidebar_collapsed') === 'true'
  );

  const handleAdminSignOut = useCallback((reason?: string) => {
    setAdminToken(null);
    setAdminState({ stations: [], feeds: {}, stationLink: '/' });
    setReportStationId('');
    setReportDate('');
    stateLoadedRef.current = false;
    setStateLoaded(false);
    setStateLoading(false);
    setLogoutNotice(typeof reason === 'string' ? reason : '');
  }, []);

  const fetchAdminState = useCallback(
    async (token: string, showLoader = false) => {
      if (showLoader) setStateLoading(true);
      try {
        const state = await apiRequest<AdminStatePayload>('/api/admin/state', { token });
        const nextJson = JSON.stringify(state);
        setAdminState((prev) => (JSON.stringify(prev) === nextJson ? prev : state));
        stateLoadedRef.current = true;
        setStateLoaded(true);
      } catch (err) {
        if (err instanceof Error && /expired|required/i.test(err.message)) {
          handleAdminSignOut(
            'System logged you out because your admin session expired. Please sign in again.'
          );
        }
      } finally {
        if (showLoader) setStateLoading(false);
      }
    },
    [handleAdminSignOut]
  );

  useEffect(() => {
    document.documentElement.classList.remove('dark');
  }, []);

  useEffect(() => {
    localStorage.setItem('toink_admin_sidebar_collapsed', String(sidebarCollapsed));
  }, [sidebarCollapsed]);

  useEffect(() => {
    if (!adminToken) return;
    if (!stateLoadedRef.current) {
      void fetchAdminState(adminToken, true);
    }

    const intervalId = window.setInterval(() => {
      const active = document.activeElement;
      if (
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'SELECT' ||
          active.tagName === 'TEXTAREA')
      ) {
        return;
      }
      void fetchAdminState(adminToken);
    }, 2500);

    return () => window.clearInterval(intervalId);
  }, [adminToken, fetchAdminState]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (authSubmitting) return;
    setAuthError('');

    const cleanUser = adminUsername.trim();
    if (!cleanUser || !adminPassword) {
      setAuthError('Enter both username and password.');
      return;
    }

    setAuthSubmitting(true);
    try {
      const res = await apiRequest<{ token: string }>('/api/admin/login', {
        method: 'POST',
        body: { username: cleanUser, password: adminPassword },
      });
      setAdminToken(res.token);
      setAdminUsername('');
      setAdminPassword('');
      setLogoutNotice('');
      setTab('rep');
      await fetchAdminState(res.token, true);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const navigateTab = (nextTab: TabKey) => {
    setTab(nextTab);
    setStatusMessage('');
    if (adminToken) {
      fetchAdminState(adminToken);
    }
    window.scrollTo({ top: 0 });
  };

  const handleOpenReport = (stationId: string, date = '') => {
    setReportStationId(stationId);
    setReportDate(date);
    setStatusMessage('');
    setTab('rep');
    window.scrollTo({ top: 0 });
  };

  const handleStartCreateStation = () => {
    setTab('stn');
    setStatusMessage('');
    setEditingMode('new');
    setStationDraft({ code: nextStationCode(adminState.stations) });
    window.scrollTo({ top: 0 });
  };

  const handleStartEditStation = (index: number) => {
    const target = adminState.stations[index];
    if (!target) return;
    setEditingMode(index);
    setStationDraft({
      name: target.name,
      addr: target.addr,
      tin: target.tin,
      mgr: target.mgr,
      phone: target.phone,
      code: target.code,
      user: target.user || '',
      pass: '',
    });
  };

  const handleSaveStation = async (
    payload: StationFormPayload,
    mode: 'new' | number
  ): Promise<string | null> => {
    if (!adminToken) return 'Sign in required.';
    if (!payload.name || !payload.code) {
      return 'Enter a station name and a station code.';
    }
    if (!payload.user) {
      return 'Enter the manager username.';
    }
    if (mode === 'new' && !payload.pass) {
      return 'Enter the manager password.';
    }

    try {
      if (mode === 'new') {
        const res = await apiRequest<{ state: AdminStatePayload }>('/api/admin/stations', {
          method: 'POST',
          token: adminToken,
          body: payload,
        });
        setAdminState(res.state);
      } else {
        const target = adminState.stations[mode];
        if (!target) return 'Station not found.';
        const res = await apiRequest<{ state: AdminStatePayload }>(
          `/api/admin/stations/${encodeURIComponent(target.id)}`,
          {
            method: 'PUT',
            token: adminToken,
            body: payload,
          }
        );
        setAdminState(res.state);
      }
      setEditingMode(null);
      setStationDraft({});
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'Unable to save station.';
    }
  };

  const handleDeleteStation = async (id: string) => {
    if (!adminToken) return;
    const state = await apiRequest<AdminStatePayload>(
      `/api/admin/stations/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        token: adminToken,
      }
    );
    setAdminState(state);
  };

  const handleLoadDemo = async () => {
    if (!adminToken) return;
    const state = await apiRequest<AdminStatePayload>('/api/admin/demo/load', {
      method: 'POST',
      token: adminToken,
    });
    setAdminState(state);
    setDashboardDate('');
    setStatusMessage('Demo stations loaded ✓');
    setTab('dash');
    window.scrollTo({ top: 0 });
  };

  const handleRemoveDemo = async () => {
    if (!adminToken) return;
    const state = await apiRequest<AdminStatePayload>('/api/admin/demo/clear', {
      method: 'POST',
      token: adminToken,
    });
    setAdminState(state);
    setDashboardDate('');
    setStatusMessage('Demo stations removed');
  };

  const handleImportFeed = async (feed: StationFeed) => {
    if (!adminToken) return;
    const state = await apiRequest<AdminStatePayload>('/api/admin/import', {
      method: 'POST',
      token: adminToken,
      body: feed,
    });
    setAdminState(state);
  };

  const handleUpdateStationLink = async (link: string) => {
    if (!adminToken) return;
    const res = await apiRequest<{ stationLink: string }>('/api/admin/settings', {
      method: 'PUT',
      token: adminToken,
      body: { stationLink: link },
    });
    setAdminState((prev) => ({ ...prev, stationLink: res.stationLink }));
  };

  /* ---------- Owner Passcode Gate ---------- */
  if (!adminToken) {
    return (
      <div className="min-h-screen flex flex-col">
        <header className="relative z-20 px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="neu-inner-sm p-1.5 rounded-xl">
              <ToinkLogo className="h-8 w-auto shrink-0" />
            </div>
            <span className="text-lg font-extrabold tracking-tight text-[#b91c1c]">
              Toink Admin
            </span>
          </div>
        </header>

        <main className="relative flex-1 flex items-center justify-center px-4 sm:px-8 py-12">
          <section className="neu-outer relative z-10 w-full max-w-md rounded-3xl p-8">
            <div className="flex items-center gap-3.5 mb-5">
              <div className="neu-inner-sm p-2.5 rounded-2xl shrink-0">
                <ToinkLogo className="h-10 w-auto shrink-0" />
              </div>
              <div>
                <h1 className="text-xl font-extrabold text-[#b91c1c]">
                  Toink Admin Sign In
                </h1>
                <p className="text-xs font-medium text-neutral-600">
                  Fuel station admin console
                </p>
              </div>
            </div>

            <p className="text-sm mb-6 leading-relaxed text-neutral-700">
              Sign in with the username and password created in Toink Developer to view your assigned station reports.
            </p>

            {logoutNotice && (
              <div
                role="alert"
                className="neu-inner-sm mb-4 px-3.5 py-2.5 border border-red-300/70 text-[#b91c1c] rounded-xl text-xs font-semibold flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 text-[#dc2626] shrink-0 mt-0.5" />
                <span>{logoutNotice}</span>
              </div>
            )}

            <form onSubmit={handleAuthSubmit} className="space-y-4">
              <label className="block text-xs font-bold text-neutral-900">
                Username
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={adminUsername}
                  onChange={(e) => setAdminUsername(e.target.value)}
                  placeholder="Enter username"
                  className="neu-inner-sm mt-1.5 w-full px-3.5 py-2.5 text-sm font-medium rounded-xl text-neutral-900 placeholder:text-neutral-500"
                />
              </label>

              <label className="block text-xs font-bold text-neutral-900">
                Password
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="Enter password"
                  className="neu-inner-sm mt-1.5 w-full px-3.5 py-2.5 text-sm font-medium rounded-xl text-neutral-900 placeholder:text-neutral-500"
                />
              </label>

              {authError && (
                <div
                  role="alert"
                  className="neu-inner-sm px-3.5 py-2.5 border border-red-300/70 text-[#b91c1c] rounded-xl text-xs font-semibold"
                >
                  {authError}
                </div>
              )}

              <button
                type="submit"
                disabled={authSubmitting}
                className="station-login-btn w-full py-3 px-4 rounded-xl inline-flex items-center justify-center gap-2 text-sm font-bold tracking-wide text-white cursor-pointer disabled:cursor-not-allowed"
              >
                {authSubmitting ? 'Verifying...' : 'Sign in to Toink Admin'}
              </button>
            </form>
          </section>
        </main>
      </div>
    );
  }

  const isOwnerAdmin = adminState.adminProfile?.isOwner !== false;

  /* ---------- Authenticated Admin Console (Gmail Desktop / Facebook Mobile) ---------- */
  return (
    <div className="min-h-screen flex flex-col md:flex-row text-neutral-900">
      {/* Desktop Sidebar */}
      <aside
        className={`no-print hidden md:flex flex-col shrink-0 sticky top-0 z-20 h-screen transition-all duration-200 ${
          sidebarCollapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        <div
          className={`h-16 border-b border-neutral-300/60 flex items-center gap-2 ${
            sidebarCollapsed ? 'px-2 justify-center' : 'px-4 justify-between'
          }`}
        >
          {!sidebarCollapsed && (
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="neu-inner-sm p-1 rounded-lg shrink-0">
                <ToinkLogo className="h-7 w-auto shrink-0" />
              </div>
              <span className="text-base font-extrabold tracking-tight text-[#b91c1c] truncate">
                {isOwnerAdmin ? 'Toink Admin' : adminState.adminProfile?.businessName || 'Toink Admin'}
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? 'Show menu labels' : 'Hide menu labels'}
            title={sidebarCollapsed ? 'Expand menu' : 'Collapse to icons'}
            className="w-10 h-10 rounded-full inline-flex items-center justify-center text-[#b91c1c] cursor-pointer shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>
        </div>

        {isOwnerAdmin && (
          <div className={sidebarCollapsed ? 'p-3 flex justify-center' : 'p-4'}>
            <button
              type="button"
              data-guide="admin-create-station"
              onClick={handleStartCreateStation}
              aria-label="Create station"
              title="Create station"
              className={`rounded-2xl bg-[#15803d] text-white text-sm font-semibold hover:bg-[#166534] transition-all cursor-pointer whitespace-nowrap inline-flex items-center justify-center gap-2 ${
                sidebarCollapsed ? 'w-11 h-11 p-0' : 'w-full py-3 px-4'
              }`}
            >
              {sidebarCollapsed ? (
                <Plus className="w-5 h-5 shrink-0" />
              ) : (
                <span>+ Create station</span>
              )}
            </button>
          </div>
        )}

        <nav
          aria-label="Desktop sidebar navigation"
          className={`flex-1 py-3 space-y-1.5 overflow-y-auto ${sidebarCollapsed ? 'px-2.5' : 'px-3'}`}
        >
          {TABS.map((item) => {
            const Icon = item.icon;
            const isActive = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                data-guide={`admin-nav-${item.key}`}
                aria-current={isActive ? 'page' : undefined}
                aria-label={item.label}
                title={item.label}
                onClick={() => navigateTab(item.key)}
                className={`flex items-center rounded-full text-sm font-semibold transition-colors cursor-pointer ${
                  sidebarCollapsed
                    ? 'w-11 h-11 mx-auto justify-center'
                    : 'w-full gap-3.5 px-4 py-2.5'
                } ${
                  isActive
                    ? 'bg-[#dc2626] text-white'
                    : 'text-neutral-700 hover:text-[#b91c1c]'
                }`}
              >
                <Icon className="w-5 h-5 shrink-0" />
                {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Mobile Top Header */}
      <header className="no-print md:hidden sticky top-0 z-20">
        <div className="px-4 h-14 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => navigateTab('dash')}
            className="flex items-center gap-2 px-1.5 py-1 rounded-xl text-left cursor-pointer min-w-0"
          >
            <ToinkLogo className="h-7 w-auto shrink-0" />
            <span className="text-base font-extrabold tracking-tight text-[#b91c1c] truncate">
              {isOwnerAdmin ? 'Toink Admin' : adminState.adminProfile?.businessName || 'Toink Admin'}
            </span>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            {isOwnerAdmin && (
              <button
                type="button"
                data-guide="admin-create-station"
                onClick={handleStartCreateStation}
                className="px-3 py-1.5 rounded-lg bg-[#15803d] text-white text-xs font-semibold hover:bg-[#166534] cursor-pointer whitespace-nowrap"
              >
                + New
              </button>
            )}
            <button
              type="button"
              onClick={() => handleAdminSignOut()}
              aria-label="Sign out"
              className="p-1.5 text-white bg-[#dc2626] hover:bg-[#b91c1c] rounded-lg cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mobile Assigned Station strip */}
        <div className="px-4 py-1.5 border-t border-neutral-300/60 flex items-center gap-2 overflow-x-auto">
          <Fuel className="w-3.5 h-3.5 text-[#dc2626] shrink-0" />
          {adminState.stations.length === 0 ? (
            <span className="text-[11px] font-medium text-neutral-600 whitespace-nowrap">
              No station assigned
            </span>
          ) : (
            adminState.stations.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => handleOpenReport(st.id, '')}
                className="text-[11px] font-semibold text-neutral-800 px-2.5 py-0.5 rounded-md whitespace-nowrap cursor-pointer shrink-0"
              >
                {st.name}
              </button>
            ))
          )}
        </div>
      </header>

      {/* Main Column */}
      <div className="relative flex-1 min-w-0 flex flex-col overflow-x-clip">
        {/* Main Content Area */}
        <main className="relative z-10 flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 pt-6 pb-24 md:pb-12 min-w-0">

        {tab === 'dash' && (
          <DashboardView
            stations={adminState.stations}
            feeds={adminState.feeds}
            selectedDate={dashboardDate}
            onSelectDate={setDashboardDate}
            onOpenReport={handleOpenReport}
            onGoCreateStation={handleStartCreateStation}
            onLoadDemo={handleLoadDemo}
            statusMessage={statusMessage}
            filterConnectedOnly={filterConnectedOnly}
            onChangeFilterConnectedOnly={setFilterConnectedOnly}
          />
        )}

        {tab === 'rep' && (
          <ReportsView
            stations={adminState.stations}
            feeds={adminState.feeds}
            selectedStationId={reportStationId}
            selectedDate={reportDate}
            isLoading={stateLoading || !stateLoaded}
            onSelectStation={setReportStationId}
            onSelectDate={setReportDate}
          />
        )}

        {tab === 'stn' && (
          <StationsView
            stations={adminState.stations}
            feeds={adminState.feeds}
            editingMode={editingMode}
            draft={stationDraft}
            onStartCreate={handleStartCreateStation}
            onStartEdit={handleStartEditStation}
            onCancelForm={() => {
              setEditingMode(null);
              setStationDraft({});
            }}
            onChangeDraft={setStationDraft}
            onSaveStation={handleSaveStation}
            onDeleteStation={handleDeleteStation}
            onOpenReport={(sid) => handleOpenReport(sid, '')}
            onOpenToinkStation={onOpenToinkStation}
          />
        )}

        {tab === 'data' && (
          <DataView
            feeds={adminState.feeds}
            stationLink={adminState.stationLink}
            onImportFeed={handleImportFeed}
            onUpdateStationLink={handleUpdateStationLink}
            onLoadDemo={handleLoadDemo}
            onRemoveDemo={handleRemoveDemo}
            statusMessage={statusMessage}
          />
        )}

        {tab === 'set' && (
          <SettingsView
            onSignOut={() => handleAdminSignOut()}
            stations={adminState.stations}
            feeds={adminState.feeds}
            filterConnectedOnly={filterConnectedOnly}
            onChangeFilterConnectedOnly={setFilterConnectedOnly}
          />
        )}
      </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile Facebook style navigation"
        className="no-print md:hidden fixed bottom-0 left-0 right-0 z-20 flex items-stretch justify-around h-14 px-1"
      >
        {TABS.map((item) => {
          const Icon = item.icon;
          const isActive = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              data-guide={`admin-nav-${item.key}`}
              onClick={() => navigateTab(item.key)}
              aria-current={isActive ? 'page' : undefined}
              aria-label={item.label}
              title={item.label}
              className={`flex-1 flex flex-col items-center justify-center gap-1 rounded-xl transition-colors cursor-pointer ${
                isActive
                  ? 'text-white bg-[#dc2626] my-1 mx-0.5'
                  : 'text-neutral-700 hover:text-[#b91c1c]'
              }`}
            >
              <span
                aria-hidden="true"
                className={`h-0.5 w-7 rounded-full transition-opacity ${
                  isActive ? 'bg-white/90 opacity-100' : 'opacity-0'
                }`}
              />
              <Icon className="w-5 h-5 shrink-0" />
            </button>
          );
        })}
      </nav>
    </div>
  );
}
