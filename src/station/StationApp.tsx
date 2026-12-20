import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CreditCard,
  Droplets,
  FilePlus2,
  FileText,
  Fuel,
  Gauge,
  History,
  LayoutDashboard,
  LogIn,
  Mail,
  Menu,
  Printer,
  ReceiptText,
  RefreshCw,
  Settings,
  UserCheck,
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';
import { HelpBooth } from '../components/HelpBooth';
import { ToinkLogo } from '../components/ToinkLogo';
import { apiRequest } from '../lib/apiClient';
import {
  getLocalStationGmail,
  loadLocalDeveloperMessages,
  loadStationGmailLocalPref,
  saveStationGmailLocalPref,
} from '../lib/gmailStorageRule';
import {
  loadStoredGuardSettings,
  normalizeGuardSettings,
  saveStoredGuardSettings,
  useConnectionGuard,
} from '../lib/sessionGuard';
import {
  compareReportKeys,
  createNextDayReport,
  createSampleReport,
  formatDateShort,
  getNextReportKeyForDate,
  getReportsForDate,
  MAX_REPORTS_PER_DAY,
  reportDateOfKey,
  reportNumberOfKey,
  todayKey,
} from '../lib/toinkEngine';
import type {
  ConnectionGuardSettings,
  DailyReport,
  StationConfig,
  StationWorkspacePayload,
} from '../types/toink';
import { StationDashTab } from './StationDashTab';
import { StationChargeTab, StationSettingsTab, StationSoaTab } from './StationLedgerTabs';
import {
  StationCashTab,
  StationHistoryTab,
  StationOilTab,
  StationPumpTab,
  StationStockTab,
} from './StationOpsTabs';
import { StationReportTab } from './StationReportTab';

type StationTab = 'dash' | 'rep' | 'create' | 'soa' | 'set';
type CreateReportSub = 'pump' | 'cash' | 'oil' | 'stock' | 'charge' | 'history';

const STATION_NAV: { key: StationTab; label: string; icon: typeof LayoutDashboard }[] = [
  { key: 'dash', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'rep', label: 'Daily Report', icon: FileText },
  { key: 'create', label: 'Create Report', icon: FilePlus2 },
  { key: 'soa', label: 'SOA', icon: ReceiptText },
  { key: 'set', label: 'Settings', icon: Settings },
];

const CREATE_REPORT_SECTIONS: {
  key: CreateReportSub;
  label: string;
  icon: typeof Gauge;
}[] = [
  { key: 'pump', label: 'Pump Meters', icon: Gauge },
  { key: 'cash', label: 'Cash & Ledger', icon: Wallet },
  { key: 'oil', label: 'Oil & Lubes', icon: Droplets },
  { key: 'stock', label: 'Fuel Stock', icon: Fuel },
  { key: 'charge', label: 'Charge Sales', icon: CreditCard },
  { key: 'history', label: 'History', icon: History },
];

export function StationApp() {
  const [token, setToken] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<StationWorkspacePayload | null>(null);
  const [activeReportKey, setActiveReportKey] = useState<string>(todayKey());
  const [tab, setTab] = useState<StationTab>('dash');
  const [createSub, setCreateSub] = useState<CreateReportSub>('pump');
  const [cashierDraft, setCashierDraft] = useState('');
  const [editingCashier, setEditingCashier] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(
    () => localStorage.getItem('toink_station_sidebar_collapsed') === 'true'
  );
  const [requestedSettingsSub, setRequestedSettingsSub] = useState<
    'info' | 'session' | 'cashiers' | 'drivers' | 'manager' | 'prices' | 'pumps' | 'opening' | 'oils' | null
  >(null);

  // Login form state
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  // Sync & sample confirmation state
  const [syncState, setSyncState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [syncError, setSyncError] = useState('');
  const [confirmSample, setConfirmSample] = useState(false);
  const [logoutNotice, setLogoutNotice] = useState('');
  const [localGuard, setLocalGuard] = useState<ConnectionGuardSettings>(() =>
    loadStoredGuardSettings('toink_station_guard')
  );
  const [dismissedMsgIds, setDismissedMsgIds] = useState<string[]>([]);
  const [inboxOpen, setInboxOpen] = useState(true);
  const [stationGmailPref, setStationGmailPref] = useState(true);
  const [localGmailTick, setLocalGmailTick] = useState(0);

  const saveTimerRef = useRef<number | null>(null);
  const workspaceRef = useRef<StationWorkspacePayload | null>(null);
  const pendingSyncRef = useRef<{ days: Record<string, DailyReport>; config: StationConfig } | null>(null);
  workspaceRef.current = workspace;

  const guardSettings = normalizeGuardSettings(workspace?.config?.guard || localGuard);

  const loadWorkspace = useCallback(async (authToken: string) => {
    const data = await apiRequest<StationWorkspacePayload>('/api/station/workspace', {
      token: authToken,
    });
    workspaceRef.current = data;
    setWorkspace(data);
    setStationGmailPref(loadStationGmailLocalPref(data.station.code));
    setActiveReportKey(data.activeDate || todayKey());
    setSyncState('idle');
    setLogoutNotice('');
    if (data.config?.guard) {
      const normalized = normalizeGuardSettings(data.config.guard);
      setLocalGuard(normalized);
      saveStoredGuardSettings('toink_station_guard', normalized);
    }
  }, []);

  useEffect(() => {
    localStorage.setItem('toink_station_sidebar_collapsed', String(sidebarCollapsed));
  }, [sidebarCollapsed]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const r = workspaceRef.current?.days[activeReportKey];
    setCashierDraft(r?.cashier || '');
    setEditingCashier(false);
  }, [activeReportKey]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loggingIn) return;
    setLoggingIn(true);
    setLoginError('');
    setLogoutNotice('');
    try {
      const res = await apiRequest<{ token: string }>('/api/station/login', {
        method: 'POST',
        body: { username: username.trim(), password },
      });
      setToken(res.token);
      setPassword('');
      await loadWorkspace(res.token);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = useCallback((reason?: string) => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    pendingSyncRef.current = null;
    setToken(null);
    setWorkspace(null);
    setTab('dash');
    setSyncState('idle');
    setSyncError('');
    setLogoutNotice(typeof reason === 'string' ? reason : '');
  }, []);

  const flushSyncRef = useRef<() => Promise<void>>(async () => {});

  const connectionGuard = useConnectionGuard({
    enabled: Boolean(token && workspace),
    settings: guardSettings,
    checkServer: useCallback(async () => {
      if (!token) return;
      await apiRequest('/api/station/session', { token, timeoutMs: 8000 });
    }, [token]),
    onForceLogout: handleLogout,
    onRecovered: useCallback(() => {
      if (pendingSyncRef.current) {
        void flushSyncRef.current();
      }
    }, []),
  });

  const refreshDeveloperMessages = useCallback(async () => {
    if (!token) return;
    try {
      const fresh = await apiRequest<StationWorkspacePayload>('/api/station/workspace', {
        token,
        timeoutMs: 8000,
      });
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              devMessages: fresh.devMessages || [],
              gmailUseDatabase: fresh.gmailUseDatabase,
            }
          : fresh
      );
    } catch {
      // Quietly ignore background inbox poll failures; connectionGuard handles network state
    }
  }, [token]);

  useEffect(() => {
    const onStorage = () => setLocalGmailTick((n) => n + 1);
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const pushWorkspaceToServer = useCallback(
    async (nextDays: Record<string, DailyReport>, nextConfig: StationConfig) => {
      if (!token) return;
      pendingSyncRef.current = { days: nextDays, config: nextConfig };
      setSyncState('saving');
      setSyncError('');
      try {
        await apiRequest('/api/station/workspace', {
          method: 'PUT',
          token,
          body: { days: nextDays, config: nextConfig },
        });
        pendingSyncRef.current = null;
        setSyncState('saved');
        void refreshDeveloperMessages();
      } catch (err) {
        connectionGuard.reportApiError(err);
        setSyncState('error');
        setSyncError(err instanceof Error ? err.message : 'Failed to save changes.');
      }
    },
    [token, connectionGuard, refreshDeveloperMessages]
  );

  flushSyncRef.current = async () => {
    const pending = pendingSyncRef.current;
    if (!pending) return;
    await pushWorkspaceToServer(pending.days, pending.config);
  };

  // Refresh developer messages periodically when signed in
  useEffect(() => {
    if (!token) return;
    const id = window.setInterval(() => {
      void refreshDeveloperMessages();
    }, 25000);
    return () => window.clearInterval(id);
  }, [token, refreshDeveloperMessages]);

  // Retry pending saves automatically while lagging/offline if detectLag is enabled
  useEffect(() => {
    if (!token || !guardSettings.detectLag) return;
    if (connectionGuard.status.health === 'online' && syncState !== 'error') return;
    const id = window.setInterval(() => {
      if (pendingSyncRef.current) {
        void flushSyncRef.current();
      }
    }, 5000);
    return () => window.clearInterval(id);
  }, [token, guardSettings.detectLag, connectionGuard.status.health, syncState]);

  const scheduleSync = useCallback(
    (nextDays: Record<string, DailyReport>, nextConfig: StationConfig) => {
      if (!token) return;
      pendingSyncRef.current = { days: nextDays, config: nextConfig };
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      setSyncState('saving');
      setSyncError('');
      saveTimerRef.current = window.setTimeout(() => {
        const pending = pendingSyncRef.current;
        if (pending) {
          void pushWorkspaceToServer(pending.days, pending.config);
        }
      }, 250);
    },
    [token, pushWorkspaceToServer]
  );

  const updateDays = useCallback(
    (nextDays: Record<string, DailyReport>) => {
      const current = workspaceRef.current;
      if (!current) return;
      const updated = { ...current, days: nextDays };
      workspaceRef.current = updated;
      setWorkspace(updated);
      scheduleSync(nextDays, updated.config);
    },
    [scheduleSync]
  );

  const updateConfig = useCallback(
    (nextConfig: StationConfig) => {
      const current = workspaceRef.current;
      if (!current) return;
      const updated = { ...current, config: nextConfig };
      workspaceRef.current = updated;
      setWorkspace(updated);
      scheduleSync(updated.days, nextConfig);
    },
    [scheduleSync]
  );

  const handleUpdateGuardSettings = useCallback(
    (next: ConnectionGuardSettings) => {
      const normalized = normalizeGuardSettings(next);
      setLocalGuard(normalized);
      saveStoredGuardSettings('toink_station_guard', normalized);
      const current = workspaceRef.current;
      if (current) {
        updateConfig({ ...current.config, guard: normalized });
      }
    },
    [updateConfig]
  );

  const updateActiveReport = useCallback(
    (nextReport: DailyReport) => {
      const current = workspaceRef.current;
      if (!current) return;
      const key = activeReportKey || nextReport.date;
      const nextDays = { ...current.days, [key]: nextReport };
      updateDays(nextDays);
    },
    [activeReportKey, updateDays]
  );

  const handleSelectCalendarDate = useCallback(
    (targetDate: string) => {
      const current = workspaceRef.current;
      const existing = getReportsForDate(current?.days, targetDate);
      setActiveReportKey(existing.length ? existing[existing.length - 1].key : targetDate);
    },
    []
  );

  const handleCreateDay = useCallback(
    (targetDate: string) => {
      if (!workspace) return;
      const existing = getReportsForDate(workspace.days, targetDate);
      if (existing.length > 0) {
        const latest = existing[existing.length - 1];
        setActiveReportKey(latest.key);
        setCashierDraft(latest.report.cashier || '');
        setEditingCashier(!(latest.report.cashier || '').trim());
        setTab('create');
        setCreateSub('pump');
        return;
      }
      const nextReport = createNextDayReport(
        targetDate,
        workspace.days,
        workspace.station,
        workspace.config
      );
      const nextDays = { ...workspace.days, [targetDate]: nextReport };
      setActiveReportKey(targetDate);
      setCashierDraft(nextReport.cashier || '');
      setEditingCashier(!(nextReport.cashier || '').trim());
      setTab('create');
      setCreateSub('pump');
      updateDays(nextDays);
    },
    [workspace, updateDays]
  );

  const handleCreateNewReportForDate = useCallback(
    (targetDate: string) => {
      if (!workspace) return;
      const nextSlot = getNextReportKeyForDate(workspace.days, targetDate);
      if (!nextSlot) return;
      const nextReport = createNextDayReport(
        nextSlot.key,
        workspace.days,
        workspace.station,
        workspace.config
      );
      const nextDays = { ...workspace.days, [nextSlot.key]: nextReport };
      setActiveReportKey(nextSlot.key);
      setCashierDraft('');
      setEditingCashier(true);
      setTab('create');
      setCreateSub('pump');
      updateDays(nextDays);
    },
    [workspace, updateDays]
  );

  const handleConfirmReportCashier = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeReport) return;
    const cleanName = cashierDraft.trim();
    if (!cleanName) return;

    updateActiveReport({
      ...activeReport,
      cashier: cleanName,
      stockCn: cleanName,
      pumpH: (activeReport.pumpH || []).map((x) => ({ ...x, cn: cleanName })),
      oilH: (activeReport.oilH || []).map((x) => ({ ...x, cn: cleanName })),
      remit: (activeReport.remit || []).map((x) => ({ ...x, cn: cleanName })),
      recv: (activeReport.recv || []).map((x) => ({ ...x, cn: cleanName })),
      other: (activeReport.other || []).map((x) => ({ ...x, cn: cleanName })),
      disbL: (activeReport.disbL || []).map((x) => ({ ...x, cn: cleanName })),
      savedRemit: (activeReport.savedRemit || []).map((x) => ({ ...x, cn: cleanName })),
      savedRecv: (activeReport.savedRecv || []).map((x) => ({ ...x, cn: cleanName })),
      savedOther: (activeReport.savedOther || []).map((x) => ({ ...x, cn: cleanName })),
      savedDisbL: (activeReport.savedDisbL || []).map((x) => ({ ...x, cn: cleanName })),
      chargeL: (activeReport.chargeL || []).map((x) => ({ ...x, cn: cleanName })),
    });
    setEditingCashier(false);
  };

  const handleLoadSample = () => {
    if (!workspace) return;
    const d = reportDateOfKey(activeReportKey);
    const sample = {
      ...createSampleReport(workspace.station, workspace.config, d),
      reportNo: reportNumberOfKey(activeReportKey, workspace.days[activeReportKey]),
    };
    const nextDays = { ...workspace.days, [activeReportKey]: sample };
    updateDays(nextDays);
    setConfirmSample(false);
    setTab('rep');
  };

  /* ---------- Login Screen ---------- */
  if (!token || !workspace) {
    return (
      <div className="min-h-screen flex flex-col">
        <header className="relative z-20 px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="neu-inner-sm p-1.5 rounded-xl">
              <ToinkLogo className="h-8 w-auto shrink-0" />
            </div>
            <span className="text-lg font-extrabold tracking-tight text-[#b91c1c]">
              Toink Station
            </span>
          </div>
        </header>

        <main className="relative flex-1 flex items-center justify-center px-4 sm:px-8 py-12">
          <section className="neu-outer relative z-10 w-full max-w-md rounded-3xl p-8">
            <div className="flex items-center gap-3.5 mb-6">
              <div className="neu-inner-sm p-2.5 rounded-2xl shrink-0">
                <ToinkLogo className="h-10 w-auto shrink-0" />
              </div>
              <div>
                <h1 className="text-xl font-extrabold text-[#b91c1c]">
                  Toink Station
                </h1>
                <p className="text-xs font-medium text-neutral-600">
                  Station manager daily report portal
                </p>
              </div>
            </div>

            {logoutNotice && (
              <div
                role="alert"
                className="neu-inner-sm mb-4 px-3.5 py-2.5 border border-red-300/70 text-[#b91c1c] rounded-xl text-xs font-semibold flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 text-[#dc2626] shrink-0 mt-0.5" />
                <span>{logoutNotice}</span>
              </div>
            )}

            <form onSubmit={handleLogin} className="space-y-4">
              <label className="block text-xs font-bold text-black">
                Username
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="manager1"
                  className="neu-inner-sm mt-1.5 w-full px-3.5 py-2.5 text-sm font-medium rounded-xl text-black placeholder:text-neutral-500"
                />
              </label>

              <label className="block text-xs font-bold text-black">
                Password
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="neu-inner-sm mt-1.5 w-full px-3.5 py-2.5 text-sm font-medium rounded-xl text-black placeholder:text-neutral-500"
                />
              </label>

              {loginError && (
                <div
                  role="alert"
                  className="neu-inner-sm px-3.5 py-2.5 border border-red-300/70 text-[#b91c1c] rounded-xl text-xs font-semibold"
                >
                  {loginError}
                </div>
              )}

              <button
                type="submit"
                disabled={loggingIn}
                className="station-login-btn w-full py-3 px-4 rounded-xl inline-flex items-center justify-center gap-2 text-sm font-bold tracking-wide text-white cursor-pointer disabled:cursor-not-allowed"
              >
                <LogIn className="w-4 h-4 shrink-0" />
                <span>{loggingIn ? 'Signing in...' : 'Log in to station'}</span>
              </button>
            </form>
          </section>
        </main>
      </div>
    );
  }

  /* ---------- Authenticated Station Workspace ---------- */
  const { station, config, days } = workspace;
  const activeDate = reportDateOfKey(activeReportKey);
  const activeReport = days[activeReportKey];
  const dayReports = getReportsForDate(days, activeDate);
  const nextSlotForDay = getNextReportKeyForDate(days, activeDate);
  const hasPriorDays = Object.keys(days).some((k) => compareReportKeys(k, activeReportKey) < 0);

  void localGmailTick;
  const developerGmailUseDb = workspace.gmailUseDatabase !== false;
  const effectiveGmailUseDb = developerGmailUseDb && stationGmailPref;
  const activeLinkedGmail = effectiveGmailUseDb
    ? (config.linkedGmail || '').trim()
    : getLocalStationGmail(station.code);
  const activeDevMessages = !activeLinkedGmail
    ? []
    : effectiveGmailUseDb
      ? workspace.devMessages || []
      : loadLocalDeveloperMessages()
          .filter(
            (m) =>
              m.targetMode === 'all' ||
              (m.targetMode === 'one' && m.targetCode === station.code)
          )
          .sort((a, b) => b.createdAt - a.createdAt);

  return (
    <div className="toink-station-root min-h-screen bg-neutral-100 text-black flex flex-col md:flex-row">
      {/* Desktop Sidebar (Modern Gmail-style collapsible menu) */}
      <aside
        className={`no-print md:sticky md:top-0 md:h-screen md:self-start z-20 hidden md:flex flex-col bg-white border-r border-neutral-200 shrink-0 transition-all duration-200 ${
          sidebarCollapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        <div
          className={`h-16 border-b border-neutral-200 flex items-center gap-2 ${
            sidebarCollapsed ? 'px-2 justify-center' : 'px-4 justify-between'
          }`}
        >
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setTab('dash')}
              className="flex items-center gap-2.5 px-1.5 py-1 rounded-xl min-w-0 text-left cursor-pointer"
            >
              <div className="neu-inner-sm p-1 rounded-lg shrink-0">
                <ToinkLogo className="h-7 w-auto shrink-0" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-[#b91c1c] truncate">
                  {station.name}
                </div>
                <div className="text-[11px] font-mono text-neutral-600">
                  {station.code}
                </div>
              </div>
            </button>
          )}
          <button
            type="button"
            aria-label={sidebarCollapsed ? 'Show menu labels' : 'Hide menu labels'}
            title={sidebarCollapsed ? 'Expand menu' : 'Collapse to icons'}
            onClick={() => setSidebarCollapsed((c) => !c)}
            className="w-10 h-10 rounded-full inline-flex items-center justify-center text-[#b91c1c] hover:bg-red-50 cursor-pointer shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>
        </div>

        <nav
          aria-label="Station navigation"
          className={`flex-1 overflow-y-auto py-3 space-y-1 ${sidebarCollapsed ? 'px-2.5' : 'px-3'}`}
        >
          {STATION_NAV.map((item) => {
            const Icon = item.icon;
            const isActive = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                data-guide={`nav-${item.key}`}
                aria-current={isActive ? 'page' : undefined}
                aria-label={item.label}
                title={item.label}
                onClick={() => {
                  setTab(item.key);
                  window.scrollTo({ top: 0 });
                }}
                className={`flex items-center rounded-full text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  sidebarCollapsed
                    ? 'w-11 h-11 mx-auto justify-center'
                    : 'w-full gap-3.5 px-4 py-2.5'
                } ${
                  isActive
                    ? 'bg-[#dc2626] text-white shadow-xs'
                    : 'text-neutral-700 hover:bg-red-50 hover:text-[#b91c1c]'
                }`}
              >
                <Icon className="w-5 h-5 shrink-0" />
                {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Main Column */}
      <div className="relative flex-1 min-w-0 flex flex-col overflow-x-clip">
        <header className="no-print sticky top-0 z-20 px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="md:hidden flex items-center gap-2">
              <ToinkLogo className="h-8 w-auto shrink-0" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold text-black truncate">
                {STATION_NAV.find((n) => n.key === tab)?.label} · {station.name}
              </h1>
              <p className="text-[11px] text-neutral-500 truncate">
                Manager: {station.mgr || station.user}{' '}
                {syncState === 'saving' && '· Saving to server...'}
                {syncState === 'saved' && '· Synced to Toink Admin ✓'}
                {syncState === 'error' && `· ${syncError}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">

            {confirmSample ? (
              <span className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleLoadSample}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-[#15803d] hover:bg-[#166534] rounded-lg cursor-pointer whitespace-nowrap"
                >
                  Confirm sample
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmSample(false)}
                  className="px-2.5 py-1.5 text-xs font-semibold text-[#b91c1c] bg-white border border-red-300 hover:bg-red-50 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmSample(true)}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer whitespace-nowrap"
              >
                Load sample
              </button>
            )}

            {activeLinkedGmail && activeDevMessages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setDismissedMsgIds([]);
                  setInboxOpen((v) => !v);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#b91c1c] bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 cursor-pointer whitespace-nowrap"
              >
                <Mail className="w-3.5 h-3.5" />
                Inbox ({activeDevMessages.length})
              </button>
            )}

            {tab === 'rep' && (
              <button
                type="button"
                data-guide="btn-print-report"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                Print
              </button>
            )}
          </div>
        </header>

        <main className="relative z-10 flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 pt-6 pb-24 md:pb-12">
          {guardSettings.detectLag && connectionGuard.status.health !== 'online' && (
            <div
              role="alert"
              className="no-print mb-5 px-4 py-3 rounded-xl border bg-red-50 border-red-200 text-[#b91c1c] flex flex-wrap items-center justify-between gap-3 text-sm font-medium"
            >
              <div className="flex items-center gap-2.5">
                {connectionGuard.status.health === 'offline' ? (
                  <WifiOff className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-[#dc2626] shrink-0" />
                )}
                <span>
                  {connectionGuard.status.health === 'offline'
                    ? 'Connection lost (offline). '
                    : 'Network lag detected. '}
                  {connectionGuard.status.message || 'Pending changes will retry automatically.'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  void connectionGuard.runHealthCheck();
                  void flushSyncRef.current();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#dc2626] rounded-lg hover:bg-[#b91c1c] cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${connectionGuard.checking ? 'animate-spin' : ''}`} />
                Retry now
              </button>
            </div>
          )}

          {inboxOpen &&
            Boolean(activeLinkedGmail) &&
            (() => {
              const visibleMessages = activeDevMessages.filter(
                (m) => !dismissedMsgIds.includes(m.id)
              );
              if (visibleMessages.length === 0) return null;
              return (
                <section
                  aria-label="Messages from Toink Developer"
                  className="no-print mb-5 bg-white border border-red-200 rounded-xl p-4 space-y-3 shadow-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Mail className="w-4 h-4 text-[#dc2626]" />
                      <h2 className="text-sm font-bold text-[#b91c1c]">
                        Messages from Toink Developer ({visibleMessages.length})
                      </h2>
                      <span className="text-[11px] text-neutral-500 font-mono">
                        {activeLinkedGmail}
                      </span>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                          effectiveGmailUseDb
                            ? 'bg-neutral-900 text-white border-neutral-800'
                            : 'bg-red-50 text-[#b91c1c] border-red-200'
                        }`}
                      >
                        {effectiveGmailUseDb ? 'Database' : 'Local Storage'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setLocalGmailTick((n) => n + 1);
                          void refreshDeveloperMessages();
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#b91c1c] bg-red-50 border border-red-200 rounded-md hover:bg-red-100 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        Refresh
                      </button>
                      <button
                        type="button"
                        onClick={() => setInboxOpen(false)}
                        aria-label="Hide developer messages"
                        className="p-1 text-[#b91c1c] hover:bg-red-50 rounded-md cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <div className="space-y-2">
                    {visibleMessages.map((msg) => (
                      <div
                        key={msg.id}
                        className="rounded-lg border border-neutral-200 bg-neutral-50 px-3.5 py-2.5 flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-black">{msg.subject}</span>
                            <span className="text-[11px] text-neutral-500">
                              {msg.targetMode === 'all' ? 'All Linked Stations' : 'Direct Message'} ·{' '}
                              {new Date(msg.createdAt).toLocaleString()}
                            </span>
                          </div>
                          {msg.senderGmail && (
                            <div className="text-[11px] text-neutral-500">
                              From: <span className="font-mono">{msg.senderGmail}</span>
                            </div>
                          )}
                          <p className="text-xs text-neutral-700 whitespace-pre-wrap leading-relaxed">
                            {msg.body}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setDismissedMsgIds((prev) => [...prev, msg.id])}
                          title="Dismiss message"
                          aria-label="Dismiss message"
                          className="p-1 text-[#b91c1c] hover:bg-red-50 rounded shrink-0 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              );
            })()}

          {tab === 'dash' && (
            <StationDashTab
              station={station}
              config={config}
              days={days}
              activeDate={activeDate}
              onOpenReportDate={(keyOrDate) => {
                const existing = days[keyOrDate]
                  ? keyOrDate
                  : getReportsForDate(days, keyOrDate).pop()?.key || keyOrDate;
                setActiveReportKey(existing);
                setTab('rep');
              }}
              onCreateDay={handleCreateDay}
              onSaveDays={updateDays}
            />
          )}

          {tab === 'soa' && (
            <StationSoaTab
              station={station}
              config={config}
              onUpdateConfig={updateConfig}
            />
          )}

          {tab === 'set' && (
            <StationSettingsTab
              station={station}
              config={config}
              days={days}
              report={
                activeReport ||
                createNextDayReport(activeReportKey, days, station, config)
              }
              activeDate={activeDate}
              hasPriorDays={hasPriorDays}
              guardSettings={guardSettings}
              connectionStatus={connectionGuard.status}
              checkingConnection={connectionGuard.checking}
              onTestConnection={() => void connectionGuard.runHealthCheck()}
              onUpdateGuardSettings={handleUpdateGuardSettings}
              onSelectDate={handleSelectCalendarDate}
              onUpdateReport={updateActiveReport}
              onUpdateConfig={updateConfig}
              onLogout={() => handleLogout()}
              requestedSub={requestedSettingsSub}
              developerGmailUseDb={developerGmailUseDb}
              stationGmailPref={stationGmailPref}
              onToggleStationGmailPref={(next) => {
                saveStationGmailLocalPref(station.code, next);
                setStationGmailPref(next);
                setLocalGmailTick((n) => n + 1);
              }}
              onLocalGmailChange={() => setLocalGmailTick((n) => n + 1)}
            />
          )}

          {(tab === 'rep' || tab === 'create') && !activeReport && (
            <section className="bg-white border border-neutral-200 rounded-xl p-8 max-w-xl">
              <h2 className="text-lg font-bold text-[#b91c1c] mb-2">
                No report for {formatDateShort(activeDate)}
              </h2>
              <p className="text-sm text-neutral-600 mb-5">
                Start a clean report for <strong>{station.name}</strong> on{' '}
                {formatDateShort(activeDate)}. Opening readings and starting tank stock
                automatically carry forward from any previous saved report.
              </p>
              <button
                type="button"
                data-guide="btn-create-today"
                onClick={() => handleCreateDay(activeDate)}
                className="px-4 py-2.5 text-sm font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer"
              >
                Create report for {formatDateShort(activeDate)}
              </button>
            </section>
          )}

          {tab === 'rep' && activeReport && (
            <>
              <section className="no-print bg-white border border-neutral-200 rounded-xl px-4 py-3 mb-6 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-neutral-500 mr-1">
                    {formatDateShort(activeDate)} Reports ({dayReports.length}/{MAX_REPORTS_PER_DAY}):
                  </span>
                  {dayReports.map((item) => {
                    const isCurrent = item.key === activeReportKey;
                    const cname = (item.report.cashier || '').trim() || 'New';
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => setActiveReportKey(item.key)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                          isCurrent
                            ? 'bg-[#dc2626] text-white border-[#b91c1c]'
                            : 'bg-white text-[#b91c1c] border-red-300 hover:bg-red-50'
                        }`}
                      >
                        Report {item.reportNo} · {cname} ({item.report.shift || 'First'})
                      </button>
                    );
                  })}
                </div>
                {nextSlotForDay ? (
                  <button
                    type="button"
                    data-guide="btn-new-cutoff"
                    onClick={() => handleCreateNewReportForDate(activeDate)}
                    className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer whitespace-nowrap"
                  >
                    + New Report (Report {nextSlotForDay.reportNo})
                  </button>
                ) : (
                  <span className="text-xs font-medium text-neutral-500">
                    Max {MAX_REPORTS_PER_DAY} reports reached
                  </span>
                )}
              </section>
              <StationReportTab station={station} config={config} report={activeReport} />
            </>
          )}

          {tab === 'create' && activeReport && (() => {
            const hasCashier = Boolean((activeReport.cashier || '').trim());
            const showCashierEditor = !hasCashier || editingCashier;

            return (
              <div className="space-y-4">
                <div className="no-print grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto] gap-3 items-stretch">
                  <section className="bg-white border border-neutral-200 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className="text-xs font-semibold text-neutral-500 mr-1 whitespace-nowrap">
                        {formatDateShort(activeDate)} ({dayReports.length}/{MAX_REPORTS_PER_DAY}):
                      </span>
                      {dayReports.map((item) => {
                        const isCurrent = item.key === activeReportKey;
                        const cname = (item.report.cashier || '').trim() || 'New';
                        return (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() => setActiveReportKey(item.key)}
                            className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                              isCurrent
                                ? 'bg-[#dc2626] text-white border-[#b91c1c]'
                                : 'bg-white text-[#b91c1c] border-red-300 hover:bg-red-50'
                            }`}
                          >
                            Report {item.reportNo} · {cname} ({item.report.shift || 'First'})
                          </button>
                        );
                      })}
                    </div>
                    {nextSlotForDay ? (
                      <button
                        type="button"
                        data-guide="btn-new-cutoff"
                        onClick={() => handleCreateNewReportForDate(activeDate)}
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer whitespace-nowrap shrink-0"
                      >
                        + New Report (Report {nextSlotForDay.reportNo})
                      </button>
                    ) : (
                      <span className="text-xs font-medium text-neutral-500 shrink-0">
                        Max {MAX_REPORTS_PER_DAY} reports reached
                      </span>
                    )}
                  </section>

                  {/* Step 1: Cashier Name before report sections */}
                  {showCashierEditor ? (
                    <section data-guide="input-cashier-name" className="bg-white border border-neutral-200 rounded-xl px-4 py-3">
                      <form
                        onSubmit={handleConfirmReportCashier}
                        className="flex flex-wrap items-end gap-2.5"
                      >
                        <label className="flex-1 min-w-[170px] block text-xs font-semibold text-neutral-700">
                          Cashier ({formatDateShort(activeReport.date)})
                          <input
                            type="text"
                            required
                            list="toink-create-cashiers"
                            value={cashierDraft}
                            onChange={(e) => setCashierDraft(e.target.value)}
                            placeholder="Enter cashier name"
                            className="mt-1 w-full px-3 py-1.5 text-sm bg-white border border-neutral-300 rounded-lg focus-visible:outline-2 focus-visible:outline-[#dc2626]"
                          />
                          <datalist id="toink-create-cashiers">
                            {config.cashiers.map((c) => (
                              <option key={c} value={c} />
                            ))}
                          </datalist>
                        </label>

                        <label className="w-28 block text-xs font-semibold text-neutral-700">
                          Shift
                          <select
                            value={activeReport.shift || 'First'}
                            onChange={(e) =>
                              updateActiveReport({ ...activeReport, shift: e.target.value })
                            }
                            className="mt-1 w-full px-2.5 py-1.5 text-sm bg-white border border-neutral-300 rounded-lg focus-visible:outline-2 focus-visible:outline-[#dc2626]"
                          >
                            <option value="First">First</option>
                            <option value="Second">Second</option>
                            <option value="Night">Night</option>
                          </select>
                        </label>

                        <div className="flex items-center gap-2">
                          <button
                            type="submit"
                            data-guide="btn-set-cashier"
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer whitespace-nowrap"
                          >
                            <UserCheck className="w-4 h-4" />
                            {hasCashier ? 'Save' : 'Start'}
                          </button>
                          {hasCashier && (
                            <button
                              type="button"
                              onClick={() => {
                                setCashierDraft(activeReport.cashier || '');
                                setEditingCashier(false);
                              }}
                              className="px-3 py-1.5 text-xs sm:text-sm font-semibold text-[#b91c1c] bg-white border border-red-300 rounded-lg hover:bg-red-50 cursor-pointer"
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      </form>
                    </section>
                  ) : (
                    <section data-guide="input-cashier-name" className="bg-white border border-neutral-200 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-sm">
                        <span className="inline-flex items-center gap-1.5 text-neutral-700 whitespace-nowrap">
                          <UserCheck className="w-4 h-4 text-[#dc2626] shrink-0" />
                          Cashier:{' '}
                          <strong className="text-[#b91c1c]">{activeReport.cashier}</strong>
                        </span>
                        <span className="text-xs text-neutral-500 whitespace-nowrap">
                          Shift: <strong className="text-black">{activeReport.shift || 'First'}</strong>
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setCashierDraft(activeReport.cashier || '');
                          setEditingCashier(true);
                        }}
                        className="px-3 py-1.5 text-xs font-semibold text-[#b91c1c] bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 cursor-pointer whitespace-nowrap"
                      >
                        Change cashier
                      </button>
                    </section>
                  )}
                </div>

                <div className="no-print bg-white border border-neutral-200 rounded-xl p-2 flex flex-wrap gap-1.5">
                  {CREATE_REPORT_SECTIONS.map((sec) => {
                    const Icon = sec.icon;
                    const isActive = createSub === sec.key;
                    return (
                      <button
                        key={sec.key}
                        type="button"
                        data-guide={`sub-${sec.key}`}
                        disabled={!hasCashier}
                        onClick={() => setCreateSub(sec.key)}
                        className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                          !hasCashier
                            ? 'text-neutral-400 bg-neutral-100 cursor-not-allowed opacity-60'
                            : isActive
                              ? 'bg-[#dc2626] text-white cursor-pointer'
                              : 'text-[#b91c1c] hover:bg-red-50 cursor-pointer'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{sec.label}</span>
                      </button>
                    );
                  })}
                </div>

                {!hasCashier ? (
                  <section className="bg-white border border-neutral-200 rounded-xl p-8 text-center space-y-2">
                    <h2 className="text-base font-bold text-[#b91c1c]">
                      Enter Cashier Name First
                    </h2>
                    <p className="text-sm text-neutral-600 max-w-lg mx-auto">
                      Add the cashier&apos;s name above before encoding. Once saved, Pump Meters, Cash &amp; Ledger, Oil &amp; Lubes, Fuel Stock, and Charge Sales will all be recorded under that cashier in this report.
                    </p>
                  </section>
                ) : (
                  <>
                    {createSub === 'pump' && (
                      <StationPumpTab
                        report={activeReport}
                        pumpOrder={config.pumpOrder}
                        hasPriorDays={hasPriorDays}
                        onUpdateReport={updateActiveReport}
                      />
                    )}

                    {createSub === 'cash' && (
                      <StationCashTab
                        config={config}
                        report={activeReport}
                        onUpdateReport={updateActiveReport}
                      />
                    )}

                    {createSub === 'oil' && (
                      <StationOilTab
                        config={config}
                        report={activeReport}
                        hasPriorDays={hasPriorDays}
                        onUpdateReport={updateActiveReport}
                        onUpdateConfig={updateConfig}
                      />
                    )}

                    {createSub === 'stock' && (
                      <StationStockTab
                        config={config}
                        report={activeReport}
                        hasPriorDays={hasPriorDays}
                        onUpdateReport={updateActiveReport}
                      />
                    )}

                    {createSub === 'charge' && (
                      <StationChargeTab
                        config={config}
                        report={activeReport}
                        onUpdateReport={updateActiveReport}
                        onUpdateConfig={updateConfig}
                      />
                    )}

                    {createSub === 'history' && (
                      <StationHistoryTab
                        config={config}
                        report={activeReport}
                        reportKey={activeReportKey}
                        days={days}
                        onUpdateReport={updateActiveReport}
                        onUpdateConfig={updateConfig}
                        onOpenDailyReport={() => setTab('rep')}
                        onSelectReportDate={(key) => setActiveReportKey(key)}
                      />
                    )}
                  </>
                )}
              </div>
            );
          })()}
        </main>
      </div>

      {/* Mobile Bottom Nav (Modern Facebook-style icon tab bar) */}
      <nav
        aria-label="Mobile station navigation"
        className="no-print md:hidden fixed bottom-0 left-0 right-0 z-20 bg-white border-t border-neutral-200 flex items-stretch justify-around h-14 px-1 shadow-md"
      >
        {STATION_NAV.map((item) => {
          const Icon = item.icon;
          const isActive = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              data-guide={`nav-${item.key}`}
              onClick={() => {
                setTab(item.key);
                window.scrollTo({ top: 0 });
              }}
              aria-current={isActive ? 'page' : undefined}
              aria-label={item.label}
              title={item.label}
              className={`flex-1 flex flex-col items-center justify-center gap-1 rounded-xl transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#dc2626] text-white my-1 mx-0.5'
                  : 'text-neutral-700 hover:bg-red-50 hover:text-[#b91c1c]'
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

      <HelpBooth
        mode="station"
        stationContext={{
          stationName: station.name,
          hasCashiers: config.cashiers.length > 0,
          cashierCount: config.cashiers.length,
          hasActiveReport: Boolean(activeReport),
          activeHasCashier: Boolean((activeReport?.cashier || '').trim()),
          activeCashierName: activeReport?.cashier || '',
          todayReportCount: dayReports.length,
          customerCount: config.customers.length,
          currentTab: tab,
          currentCreateSub: createSub,
        }}
        onNavigate={(target) => {
          if (target.tab) {
            setTab(target.tab as StationTab);
          }
          if (target.createSub) {
            setCreateSub(target.createSub as CreateReportSub);
          }
          if (target.settingsSub) {
            setRequestedSettingsSub(
              target.settingsSub as
                | 'info'
                | 'session'
                | 'cashiers'
                | 'drivers'
                | 'manager'
                | 'prices'
                | 'pumps'
                | 'opening'
                | 'oils'
            );
          }
        }}
      />
    </div>
  );
}
