import { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  ExternalLink,
  Eye,
  EyeOff,
  Fuel,
  LayoutDashboard,
  Lock,
  LogOut,
  Mail,
  Menu,
  MessageSquare,
  Plus,
  RefreshCw,
  Save,
  Send,
  Settings,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/apiClient';
import {
  loadAllLocalStationGmails,
  loadLocalDeveloperGmail,
  loadLocalDeveloperMessages,
  saveLocalDeveloperGmail,
  saveLocalDeveloperMessages,
} from '../lib/gmailStorageRule';
import type { DeveloperMessage, DeveloperOverviewPayload } from '../types/toink';
import { ButtonThemeSelector } from './ButtonThemeSelector';
import { ToinkLogo } from './ToinkLogo';
import { AutoFitNumber } from './AutoFitNumber';

type DevTab = 'dash' | 'gmails' | 'messages' | 'admins' | 'stations' | 'settings';

const DEV_NAV: { key: DevTab; label: string; icon: typeof LayoutDashboard }[] = [
  { key: 'dash', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'gmails', label: 'Linked Gmails', icon: Mail },
  { key: 'messages', label: 'Messages', icon: MessageSquare },
  { key: 'admins', label: 'Admin', icon: ShieldCheck },
  { key: 'stations', label: 'Station', icon: Building2 },
  { key: 'settings', label: 'Settings', icon: Settings },
];

interface DeveloperAppProps {
  onOpenToinkStation: () => void;
  onOpenToinkAdmin: () => void;
}

function buildMailtoHref(
  recipients: string[],
  subject: string,
  body: string
): string | null {
  const validRecipients = recipients.filter((r) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r));
  if (validRecipients.length === 0) return null;
  const params = new URLSearchParams();
  if (subject.trim()) params.set('subject', subject.trim());
  if (body.trim()) params.set('body', body.trim());
  const query = params.toString();
  return `mailto:${validRecipients.map((e) => encodeURIComponent(e)).join(',')}${
    query ? `?${query}` : ''
  }`;
}

export function DeveloperApp({ onOpenToinkStation, onOpenToinkAdmin }: DeveloperAppProps) {
  const [devToken, setDevToken] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<{ loaded: boolean; needsSetup: boolean }>({
    loaded: false,
    needsSetup: false,
  });

  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [authError, setAuthError] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [tab, setTab] = useState<DevTab>('dash');
  const [overview, setOverview] = useState<DeveloperOverviewPayload | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);

  // Developer Gmail sender profile
  const [gmailDraft, setGmailDraft] = useState('');
  const [gmailNotice, setGmailNotice] = useState('');
  const [gmailError, setGmailError] = useState('');
  const [savingGmail, setSavingGmail] = useState(false);

  // Message composer
  const [targetMode, setTargetMode] = useState<'all' | 'one'>('all');
  const [targetCode, setTargetCode] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [sendNotice, setSendNotice] = useState('');
  const [sendError, setSendError] = useState('');
  const [sending, setSending] = useState(false);

  // Per-station Gmail Display ON/OFF storage rule state
  const [togglingCode, setTogglingCode] = useState<string | null>(null);
  const [localTick, setLocalTick] = useState(0);

  // Developer-managed Admin accounts & modal state
  const [showAddAdminModal, setShowAddAdminModal] = useState(false);
  const [adminBusinessName, setAdminBusinessName] = useState('');
  const [adminUsername, setAdminUsername] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [adminFormError, setAdminFormError] = useState('');
  const [adminNotice, setAdminNotice] = useState('');
  const [savingAdmin, setSavingAdmin] = useState(false);
  const [deletingAdminId, setDeletingAdminId] = useState<string | null>(null);
  const [stationPickByAdmin, setStationPickByAdmin] = useState<Record<string, string>>({});
  const [assigningAdminId, setAssigningAdminId] = useState<string | null>(null);
  const [removingStationKey, setRemovingStationKey] = useState<string | null>(null);

  // Developer-managed Station accounts & modal state
  const [showAddStationModal, setShowAddStationModal] = useState(false);
  const [stationBusinessName, setStationBusinessName] = useState('');
  const [stationUsername, setStationUsername] = useState('');
  const [stationPassword, setStationPassword] = useState('');
  const [showStationPassword, setShowStationPassword] = useState(false);
  const [stationFormError, setStationFormError] = useState('');
  const [stationNotice, setStationNotice] = useState('');
  const [savingStation, setSavingStation] = useState(false);
  const [deletingStationId, setDeletingStationId] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(
    () => localStorage.getItem('toink_dev_sidebar_collapsed') === 'true'
  );

  useEffect(() => {
    localStorage.setItem('toink_dev_sidebar_collapsed', String(sidebarCollapsed));
  }, [sidebarCollapsed]);

  const fetchStatus = useCallback(async () => {
    try {
      const status = await apiRequest<{ needsSetup: boolean; authenticated: boolean }>(
        '/api/developer/status'
      );
      setAuthStatus({ loaded: true, needsSetup: status.needsSetup });
    } catch {
      setAuthStatus({ loaded: true, needsSetup: false });
    }
  }, []);

  const fetchOverview = useCallback(async (token: string, syncGmailInput = false, silent = false) => {
    if (!silent) setLoadingOverview(true);
    try {
      const data = await apiRequest<DeveloperOverviewPayload>('/api/developer/overview', {
        token,
      });
      const nextJson = JSON.stringify(data);
      setOverview((prev) => (JSON.stringify(prev) === nextJson ? prev : data));
      if (syncGmailInput) {
        setGmailDraft(data.developerGmail || loadLocalDeveloperGmail());
      }
      const localMap = loadAllLocalStationGmails();
      const linked = data.stations.filter((s) => {
        const useDb = s.gmailUseDatabase !== false;
        return Boolean(useDb ? s.linkedGmail : localMap[s.code]?.gmail);
      });
      setTargetCode((prev) => {
        if (prev && linked.some((s) => s.code === prev)) return prev;
        return linked[0]?.code || '';
      });
    } catch (err) {
      if (err instanceof Error && /expired|required/i.test(err.message)) {
        setDevToken(null);
        setOverview(null);
        setAuthError('Your developer session expired. Please sign in again.');
      }
    } finally {
      if (!silent) setLoadingOverview(false);
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus]);

  useEffect(() => {
    const onStorage = () => setLocalTick((n) => n + 1);
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    if (!devToken) return;
    void fetchOverview(devToken, true);
    const id = window.setInterval(() => {
      const active = document.activeElement;
      if (
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'SELECT' ||
          active.tagName === 'TEXTAREA')
      ) {
        return;
      }
      void fetchOverview(devToken, false, true);
    }, 8000);
    return () => window.clearInterval(id);
  }, [devToken, fetchOverview]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (authSubmitting) return;
    setAuthError('');

    if (authStatus.needsSetup) {
      if (passcode.trim().length < 4) {
        setAuthError('Choose a developer passcode of at least 4 characters.');
        return;
      }
      if (passcode !== confirmPasscode) {
        setAuthError('Passcodes do not match.');
        return;
      }
    }

    setAuthSubmitting(true);
    try {
      const endpoint = authStatus.needsSetup ? '/api/developer/setup' : '/api/developer/login';
      const res = await apiRequest<{ token: string }>(endpoint, {
        method: 'POST',
        body: { passcode: passcode.trim() },
      });
      setDevToken(res.token);
      setPasscode('');
      setConfirmPasscode('');
      setAuthStatus({ loaded: true, needsSetup: false });
      await fetchOverview(res.token, true);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleToggleStationRule = async (code: string, currentUseDb: boolean) => {
    if (!devToken || togglingCode) return;
    setTogglingCode(code);
    setGmailNotice('');
    setGmailError('');
    setSendNotice('');
    setSendError('');
    try {
      await apiRequest('/api/developer/station-rule', {
        method: 'PUT',
        token: devToken,
        body: { code, gmailUseDatabase: !currentUseDb },
      });
      await fetchOverview(devToken, true);
      setLocalTick((n) => n + 1);
    } catch {
      // ignore transient toggle error
    } finally {
      setTogglingCode(null);
    }
  };

  const handleSaveDeveloperGmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!devToken || savingGmail) return;
    setGmailNotice('');
    setGmailError('');
    const cleaned = gmailDraft.trim();
    if (cleaned && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      setGmailError('Enter a valid Gmail address (for example, dev@gmail.com).');
      return;
    }

    saveLocalDeveloperGmail(cleaned);
    setLocalTick((n) => n + 1);

    const anyDb = (overview?.stations || []).some((s) => s.gmailUseDatabase !== false);
    if (!anyDb && (overview?.stations || []).length > 0) {
      setGmailDraft(cleaned);
      setGmailNotice(
        cleaned
          ? 'Developer Gmail saved to Local Storage ✓'
          : 'Developer Gmail cleared from Local Storage.'
      );
      return;
    }

    setSavingGmail(true);
    try {
      const res = await apiRequest<{ ok: boolean; developerGmail: string }>(
        '/api/developer/gmail',
        {
          method: 'PUT',
          token: devToken,
          body: { gmail: cleaned },
        }
      );
      setGmailDraft(res.developerGmail);
      setGmailNotice(
        res.developerGmail
          ? 'Developer Gmail saved ✓'
          : 'Developer Gmail cleared.'
      );
      await fetchOverview(devToken, false);
    } catch (err) {
      setGmailError(err instanceof Error ? err.message : 'Failed to save Gmail.');
    } finally {
      setSavingGmail(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!devToken || sending) return;
    setSendNotice('');
    setSendError('');

    if (!subject.trim()) {
      setSendError('Enter a subject.');
      return;
    }
    if (!body.trim()) {
      setSendError('Enter a message.');
      return;
    }
    if (targetMode === 'one' && !targetCode) {
      setSendError('Select a station with a linked Gmail.');
      return;
    }

    const localMap = loadAllLocalStationGmails();
    const mappedStations = (overview?.stations || []).map((s) => ({
      ...s,
      useDb: s.gmailUseDatabase !== false,
      effectiveGmail:
        s.gmailUseDatabase !== false ? s.linkedGmail : localMap[s.code]?.gmail || '',
    }));

    const saveLocalCopy = (
      mode: 'all' | 'one',
      oneTarget?: { code: string; name: string; gmail: string }
    ) => {
      const sender = gmailDraft.trim() || loadLocalDeveloperGmail();
      const newMsg: DeveloperMessage = {
        id: `dml-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        subject: subject.trim(),
        body: body.trim(),
        targetMode: mode,
        ...(oneTarget
          ? {
              targetCode: oneTarget.code,
              targetName: oneTarget.name,
              targetGmail: oneTarget.gmail,
            }
          : {}),
        ...(sender ? { senderGmail: sender } : {}),
        createdAt: Date.now(),
      };
      const existing = loadLocalDeveloperMessages();
      saveLocalDeveloperMessages([newMsg, ...existing]);
      setLocalTick((n) => n + 1);
    };

    if (targetMode === 'one') {
      const target = mappedStations.find((s) => s.code === targetCode);
      if (!target || !target.effectiveGmail) {
        setSendError('Selected station does not have a linked Gmail.');
        return;
      }
      if (!target.useDb) {
        saveLocalCopy('one', {
          code: target.code,
          name: target.name,
          gmail: target.effectiveGmail,
        });
        setSubject('');
        setBody('');
        setSendNotice('Message saved to Local Storage for the selected station ✓');
        return;
      }
    }

    const dbLinked = mappedStations.filter((s) => s.useDb && Boolean(s.effectiveGmail));
    const localLinked = mappedStations.filter((s) => !s.useDb && Boolean(s.effectiveGmail));

    if (targetMode === 'all' && dbLinked.length === 0 && localLinked.length > 0) {
      saveLocalCopy('all');
      setSubject('');
      setBody('');
      setSendNotice('Message saved to Local Storage for locally linked stations ✓');
      return;
    }

    setSending(true);
    try {
      await apiRequest('/api/developer/messages', {
        method: 'POST',
        token: devToken,
        body: {
          subject: subject.trim(),
          body: body.trim(),
          targetMode,
          targetCode: targetMode === 'one' ? targetCode : undefined,
        },
      });
      if (targetMode === 'all' && localLinked.length > 0) {
        saveLocalCopy('all');
      }
      setSubject('');
      setBody('');
      setSendNotice(
        targetMode === 'all'
          ? 'Message sent to all linked station Gmail accounts ✓'
          : 'Message sent to the selected station Gmail account ✓'
      );
      await fetchOverview(devToken, false);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMessage = async (id: string) => {
    if (!devToken) return;
    if (id.startsWith('dml-')) {
      const next = loadLocalDeveloperMessages().filter((m) => m.id !== id);
      saveLocalDeveloperMessages(next);
      setLocalTick((n) => n + 1);
      return;
    }
    try {
      await apiRequest(`/api/developer/messages/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        token: devToken,
      });
      await fetchOverview(devToken, false);
    } catch {
      // ignore transient delete errors
    }
  };

  const handleQuickMessageStation = (code: string) => {
    setTargetMode('one');
    setTargetCode(code);
    setSendNotice('');
    setSendError('');
    setTab('messages');
    window.scrollTo({ top: 0 });
  };

  const handleOpenAddAdminModal = () => {
    setAdminBusinessName('');
    setAdminUsername('');
    setAdminPassword('');
    setShowAdminPassword(false);
    setAdminFormError('');
    setShowAddAdminModal(true);
  };

  const handleCloseAddAdminModal = () => {
    if (savingAdmin) return;
    setShowAddAdminModal(false);
    setAdminFormError('');
  };

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!devToken || savingAdmin) return;
    setAdminFormError('');
    setAdminNotice('');

    const cleanBusiness = adminBusinessName.trim();
    const cleanUsername = adminUsername.trim();
    if (!cleanBusiness) {
      setAdminFormError('Enter the name of the business.');
      return;
    }
    if (!cleanUsername) {
      setAdminFormError('Enter a username for the admin.');
      return;
    }
    if (adminPassword.length < 4) {
      setAdminFormError('Choose a password of at least 4 characters.');
      return;
    }

    setSavingAdmin(true);
    try {
      await apiRequest('/api/developer/admins', {
        method: 'POST',
        token: devToken,
        body: {
          businessName: cleanBusiness,
          username: cleanUsername,
          password: adminPassword,
        },
      });
      setShowAddAdminModal(false);
      setAdminBusinessName('');
      setAdminUsername('');
      setAdminPassword('');
      setShowAdminPassword(false);
      setAdminNotice(`Admin "${cleanUsername}" for ${cleanBusiness} added ✓`);
      await fetchOverview(devToken, false);
    } catch (err) {
      setAdminFormError(err instanceof Error ? err.message : 'Failed to create admin account.');
    } finally {
      setSavingAdmin(false);
    }
  };

  const handleDeleteAdmin = async (id: string) => {
    if (!devToken || deletingAdminId) return;
    setDeletingAdminId(id);
    setAdminNotice('');
    try {
      await apiRequest(`/api/developer/admins/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        token: devToken,
      });
      setAdminNotice('Admin account removed.');
      await fetchOverview(devToken, false);
    } catch {
      // ignore transient errors
    } finally {
      setDeletingAdminId(null);
    }
  };

  const handleAssignStationToAdmin = async (adminId: string, stationId: string) => {
    if (!devToken || !stationId || assigningAdminId) return;
    setAssigningAdminId(adminId);
    setAdminNotice('');
    try {
      await apiRequest(`/api/developer/admins/${encodeURIComponent(adminId)}/stations`, {
        method: 'POST',
        token: devToken,
        body: { stationId },
      });
      setStationPickByAdmin((prev) => ({ ...prev, [adminId]: '' }));
      const stationName = overview?.stations.find((s) => s.id === stationId)?.name || 'Station';
      setAdminNotice(`${stationName} assigned to admin ✓`);
      await fetchOverview(devToken, false);
    } catch (err) {
      setAdminNotice(err instanceof Error ? err.message : 'Failed to assign station.');
    } finally {
      setAssigningAdminId(null);
    }
  };

  const handleRemoveStationFromAdmin = async (adminId: string, stationId: string) => {
    if (!devToken || removingStationKey) return;
    const key = `${adminId}:${stationId}`;
    setRemovingStationKey(key);
    setAdminNotice('');
    try {
      await apiRequest(
        `/api/developer/admins/${encodeURIComponent(adminId)}/stations/${encodeURIComponent(stationId)}`,
        {
          method: 'DELETE',
          token: devToken,
        }
      );
      setAdminNotice('Station removed from admin.');
      await fetchOverview(devToken, false);
    } catch (err) {
      setAdminNotice(err instanceof Error ? err.message : 'Failed to remove station.');
    } finally {
      setRemovingStationKey(null);
    }
  };

  useEffect(() => {
    if (!showAddAdminModal && !showAddStationModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showAddAdminModal && !savingAdmin) {
          setShowAddAdminModal(false);
          setAdminFormError('');
        }
        if (showAddStationModal && !savingStation) {
          setShowAddStationModal(false);
          setStationFormError('');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showAddAdminModal, savingAdmin, showAddStationModal, savingStation]);

  const handleOpenAddStationModal = () => {
    setStationBusinessName('');
    setStationUsername('');
    setStationPassword('');
    setShowStationPassword(false);
    setStationFormError('');
    setShowAddStationModal(true);
  };

  const handleCloseAddStationModal = () => {
    if (savingStation) return;
    setShowAddStationModal(false);
    setStationFormError('');
  };

  const handleCreateStation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!devToken || savingStation) return;
    setStationFormError('');
    setStationNotice('');

    const cleanBusiness = stationBusinessName.trim();
    const cleanUsername = stationUsername.trim();
    if (!cleanBusiness) {
      setStationFormError('Enter the name of the business.');
      return;
    }
    if (!cleanUsername) {
      setStationFormError('Enter a username for the station.');
      return;
    }
    if (stationPassword.length < 4) {
      setStationFormError('Choose a password of at least 4 characters.');
      return;
    }

    setSavingStation(true);
    try {
      const res = await apiRequest<{ ok: boolean; station?: { code: string } }>(
        '/api/developer/stations',
        {
          method: 'POST',
          token: devToken,
          body: {
            businessName: cleanBusiness,
            username: cleanUsername,
            password: stationPassword,
          },
        }
      );
      setShowAddStationModal(false);
      setStationBusinessName('');
      setStationUsername('');
      setStationPassword('');
      setShowStationPassword(false);
      const codeText = res.station?.code ? ` (${res.station.code})` : '';
      setStationNotice(`Station "${cleanBusiness}"${codeText} added ✓`);
      await fetchOverview(devToken, false);
    } catch (err) {
      setStationFormError(err instanceof Error ? err.message : 'Failed to create station account.');
    } finally {
      setSavingStation(false);
    }
  };

  const handleDeleteStation = async (id: string) => {
    if (!devToken || deletingStationId) return;
    setDeletingStationId(id);
    setStationNotice('');
    try {
      await apiRequest(`/api/developer/stations/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        token: devToken,
      });
      setStationNotice('Station account removed.');
      await fetchOverview(devToken, false);
    } catch {
      // ignore transient errors
    } finally {
      setDeletingStationId(null);
    }
  };

  /* ---------- Developer Passcode Gate ---------- */
  if (!devToken) {
    return (
      <div className="min-h-screen flex flex-col">
        <header className="relative z-20 px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="neu-inner-sm p-1.5 rounded-xl">
              <ToinkLogo className="h-8 w-auto shrink-0" />
            </div>
            <span className="text-lg font-extrabold tracking-tight text-[#b91c1c]">
              Toink Developer
            </span>
          </div>
        </header>

        <main className="relative flex-1 flex items-center justify-center px-4 sm:px-8 py-12">
          <section className="neu-outer relative z-10 w-full max-w-md rounded-3xl p-8">
            <div className="flex items-center gap-3.5 mb-5">
              <div className="neu-inner-sm w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 text-[#b91c1c]">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-xl font-extrabold text-[#b91c1c]">
                  Toink Developer
                </h1>
                <p className="text-xs font-medium text-neutral-600">
                  {authStatus.needsSetup
                    ? 'Set your developer passcode'
                    : 'Enter developer passcode to continue'}
                </p>
              </div>
            </div>

            <p className="text-sm mb-6 leading-relaxed text-neutral-700">
              {authStatus.needsSetup
                ? 'First-time setup: create a developer passcode to unlock user/admin/station counts and station Gmail messaging.'
                : 'View total users, admins, and stations, inspect station-linked Gmails, and broadcast or message one station directly.'}
            </p>

            {!authStatus.loaded ? (
              <p className="text-sm text-neutral-800 font-semibold">
                Checking developer access...
              </p>
            ) : (
              <form onSubmit={handleAuthSubmit} className="space-y-4">
                <label className="block text-xs font-bold text-neutral-900">
                  Developer passcode
                  <input
                    type="password"
                    required
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder={authStatus.needsSetup ? 'At least 4 characters' : 'Enter passcode'}
                    className="neu-inner-sm mt-1.5 w-full px-3.5 py-2.5 text-sm font-medium rounded-xl text-neutral-900 placeholder:text-neutral-500"
                  />
                </label>

                {authStatus.needsSetup && (
                  <label className="block text-xs font-bold text-neutral-900">
                    Confirm developer passcode
                    <input
                      type="password"
                      required
                      value={confirmPasscode}
                      onChange={(e) => setConfirmPasscode(e.target.value)}
                      placeholder="Re-enter passcode"
                      className="neu-inner-sm mt-1.5 w-full px-3.5 py-2.5 text-sm font-medium rounded-xl text-neutral-900 placeholder:text-neutral-500"
                    />
                  </label>
                )}

                {authError && (
                  <div
                    role="alert"
                    className="neu-inner-sm px-3.5 py-2.5 border border-red-300/70 text-[#b3261e] rounded-xl text-xs font-semibold"
                  >
                    {authError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={authSubmitting}
                  className="station-login-btn w-full py-3 px-4 rounded-xl inline-flex items-center justify-center gap-2 text-sm font-bold tracking-wide text-white cursor-pointer disabled:cursor-not-allowed"
                >
                  {authSubmitting
                    ? 'Verifying...'
                    : authStatus.needsSetup
                      ? 'Save passcode & enter'
                      : 'Sign in to Toink Developer'}
                </button>
              </form>
            )}
          </section>
        </main>
      </div>
    );
  }

  void localTick;
  const localStationMap = loadAllLocalStationGmails();
  const effectiveDevGmail = overview?.developerGmail || loadLocalDeveloperGmail();

  const stations = (overview?.stations || []).map((s) => {
    const useDb = s.gmailUseDatabase !== false;
    return {
      ...s,
      gmailUseDatabase: useDb,
      linkedGmail: useDb ? s.linkedGmail : localStationMap[s.code]?.gmail || '',
    };
  });
  const gmailUseDatabase =
    stations.length === 0
      ? overview?.gmailUseDatabase ?? true
      : stations.some((s) => s.gmailUseDatabase);
  const linkedStations = stations.filter((s) => Boolean(s.linkedGmail));
  const mergedMessagesMap = new Map<string, DeveloperMessage>();
  for (const m of overview?.messages || []) mergedMessagesMap.set(m.id, m);
  for (const m of loadLocalDeveloperMessages()) mergedMessagesMap.set(m.id, m);
  const messages = Array.from(mergedMessagesMap.values()).sort(
    (a, b) => b.createdAt - a.createdAt
  );

  const rawCounts = overview?.counts || {
    admins: 0,
    stations: 0,
    users: 0,
    stationAccounts: 0,
    cashiers: 0,
    linkedGmails: 0,
    reports: 0,
  };
  const counts = {
    ...rawCounts,
    linkedGmails: linkedStations.length,
  };

  const targetGmailList =
    targetMode === 'all'
      ? linkedStations.map((s) => s.linkedGmail)
      : linkedStations.filter((s) => s.code === targetCode).map((s) => s.linkedGmail);
  const mailtoHref = buildMailtoHref(targetGmailList, subject, body);

  return (
    <div className="min-h-screen bg-neutral-100 text-neutral-900 flex flex-col md:flex-row">
      {/* Desktop Sidebar (Modern Gmail-style collapsible menu) */}
      <aside
        className={`hidden md:flex flex-col bg-white border-r border-neutral-200 shrink-0 sticky top-0 z-20 h-screen transition-all duration-200 ${
          sidebarCollapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        <div
          className={`h-16 border-b border-neutral-100 flex items-center gap-2 ${
            sidebarCollapsed ? 'px-2 justify-center' : 'px-4 justify-between'
          }`}
        >
          {!sidebarCollapsed && (
            <div className="flex items-center gap-2.5 min-w-0">
              <ToinkLogo className="h-8 w-auto shrink-0" />
              <div className="min-w-0">
                <div className="text-base font-extrabold tracking-tight text-[#b91c1c] truncate">
                  Toink Developer
                </div>
                <div className="text-[11px] text-neutral-500 truncate">
                  {effectiveDevGmail || (gmailUseDatabase ? 'Database Mode' : 'Local Storage Mode')}
                </div>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? 'Show menu labels' : 'Hide menu labels'}
            title={sidebarCollapsed ? 'Expand menu' : 'Collapse to icons'}
            className="w-10 h-10 rounded-full inline-flex items-center justify-center text-[#b91c1c] hover:bg-red-50 cursor-pointer shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>
        </div>

        <nav
          aria-label="Developer navigation"
          className={`flex-1 py-3 space-y-1 overflow-y-auto ${sidebarCollapsed ? 'px-2.5' : 'px-3'}`}
        >
          {DEV_NAV.map((item) => {
            const Icon = item.icon;
            const isActive = tab === item.key;
            const badgeCount =
              item.key === 'gmails'
                ? linkedStations.length
                : item.key === 'admins'
                  ? (overview?.admins || []).length
                  : item.key === 'stations'
                    ? (overview?.stations || []).length
                    : null;
            const titleLabel =
              badgeCount !== null ? `${item.label} (${badgeCount})` : item.label;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                aria-current={isActive ? 'page' : undefined}
                aria-label={titleLabel}
                title={titleLabel}
                className={`flex items-center rounded-full text-sm font-semibold transition-colors cursor-pointer ${
                  sidebarCollapsed
                    ? 'w-11 h-11 mx-auto justify-center'
                    : 'w-full justify-between gap-3 px-4 py-2.5'
                } ${
                  isActive
                    ? 'bg-[#dc2626] text-white shadow-xs'
                    : 'text-neutral-700 hover:bg-red-50 hover:text-[#b91c1c]'
                }`}
              >
                <span className="flex items-center gap-3.5 min-w-0">
                  <Icon className="w-5 h-5 shrink-0" />
                  {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                </span>
                {!sidebarCollapsed && badgeCount !== null && (
                  <span
                    className={`text-[11px] font-mono px-1.5 py-0.5 rounded shrink-0 ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : 'neu-inner-sm text-neutral-800'
                    }`}
                  >
                    {badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Main Column */}
      <div className="relative flex-1 min-w-0 flex flex-col overflow-x-clip">
        <header className="sticky top-0 z-20 px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="md:hidden">
              <ToinkLogo className="h-8 w-auto shrink-0" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-bold text-black truncate">
                {DEV_NAV.find((n) => n.key === tab)?.label} · Toink Developer
              </h1>
              <p className="text-xs text-neutral-500 truncate">
                {counts.users} users · {counts.admins} admin · {counts.stations} stations ·{' '}
                {counts.linkedGmails} linked Gmails
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loadingOverview}
              onClick={() => devToken && void fetchOverview(devToken, false)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#b91c1c] bg-white border border-red-300 rounded-lg hover:bg-red-50 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingOverview ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => {
                setDevToken(null);
                setOverview(null);
              }}
              aria-label="Sign out"
              className="md:hidden p-2 text-[#b91c1c] bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        <main className="relative z-10 flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 pt-6 pb-24 md:pb-12 space-y-6">
          {tab === 'dash' && (
            <>
              {/* KPI Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <article className="min-w-0 bg-white border border-neutral-200 rounded-xl p-5 space-y-1.5">
                  <div className="flex items-center justify-between text-neutral-500">
                    <span className="text-xs font-semibold uppercase tracking-wide">Total Users</span>
                    <Users className="w-4 h-4 text-[#dc2626]" />
                  </div>
                  <div className="text-3xl font-extrabold font-mono text-black">
                    <AutoFitNumber>{counts.users}</AutoFitNumber>
                  </div>
                  <p className="text-xs text-neutral-500">
                    {counts.stationAccounts} station logins + {counts.cashiers} cashiers
                  </p>
                </article>

                <article className="min-w-0 bg-white border border-neutral-200 rounded-xl p-5 space-y-1.5">
                  <div className="flex items-center justify-between text-neutral-500">
                    <span className="text-xs font-semibold uppercase tracking-wide">Admins</span>
                    <ShieldCheck className="w-4 h-4 text-black" />
                  </div>
                  <div className="text-3xl font-extrabold font-mono text-black">
                    <AutoFitNumber>{counts.admins}</AutoFitNumber>
                  </div>
                  <p className="text-xs text-neutral-500">
                    {counts.admins > 0 ? 'Owner Admin console configured' : 'Admin not set up yet'}
                  </p>
                </article>

                <article className="min-w-0 bg-white border border-neutral-200 rounded-xl p-5 space-y-1.5">
                  <div className="flex items-center justify-between text-neutral-500">
                    <span className="text-xs font-semibold uppercase tracking-wide">Stations</span>
                    <Building2 className="w-4 h-4 text-[#dc2626]" />
                  </div>
                  <div className="text-3xl font-extrabold font-mono text-black">
                    <AutoFitNumber>{counts.stations}</AutoFitNumber>
                  </div>
                  <p className="text-xs text-neutral-500">
                    {counts.reports} daily reports saved across stations
                  </p>
                </article>

                <article className="min-w-0 bg-white border border-neutral-200 rounded-xl p-5 space-y-1.5">
                  <div className="flex items-center justify-between text-neutral-500">
                    <span className="text-xs font-semibold uppercase tracking-wide">Linked Gmails</span>
                    <Mail className="w-4 h-4 text-[#dc2626]" />
                  </div>
                  <div className="text-3xl font-extrabold font-mono text-black">
                    <AutoFitNumber>{counts.linkedGmails}</AutoFitNumber>
                  </div>
                  <p className="text-xs text-neutral-500">
                    Linked inside Toink Station → Settings
                  </p>
                </article>
              </div>

              {/* Station Breakdown Table */}
              <section className="bg-white border border-neutral-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-neutral-100 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-[#b91c1c]">
                      System Accounts &amp; Stations Overview
                    </h2>
                    <p className="text-xs text-neutral-500 mt-0.5">
                      Station Gmail addresses appear here only after being linked in Toink Station → Settings.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab('messages')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#dc2626] rounded-lg hover:bg-[#b91c1c] cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Message Stations
                  </button>
                </div>

                {stations.length === 0 ? (
                  <div className="p-8 text-center text-sm text-neutral-500">
                    No stations created yet. Add stations in Toink Admin first.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-neutral-50 text-neutral-600 border-b border-neutral-200">
                        <tr>
                          <th className="px-4 py-3 font-semibold">Station</th>
                          <th className="px-4 py-3 font-semibold">Station User</th>
                          <th className="px-4 py-3 font-semibold">Cashiers</th>
                          <th className="px-4 py-3 font-semibold">Reports</th>
                          <th className="px-4 py-3 font-semibold">Linked Gmail (Station Settings)</th>
                          <th className="px-4 py-3 font-semibold text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100">
                        {stations.map((s) => (
                          <tr key={s.id} className="hover:bg-neutral-50/70">
                            <td className="px-4 py-3">
                              <div className="font-bold text-black">{s.name}</div>
                              <div className="text-[11px] font-mono text-neutral-500">
                                {s.code} {s.mgr ? `· ${s.mgr}` : ''}
                              </div>
                            </td>
                            <td className="px-4 py-3 font-mono text-neutral-700">
                              {s.user || '—'}
                            </td>
                            <td className="px-4 py-3 font-mono text-neutral-700">{s.cashierCount}</td>
                            <td className="px-4 py-3 font-mono text-neutral-700">{s.reportCount}</td>
                            <td className="px-4 py-3">
                              {s.linkedGmail ? (
                                <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-black">
                                  <UserCheck className="w-3.5 h-3.5 text-[#dc2626]" />
                                  {s.linkedGmail}
                                </span>
                              ) : (
                                <span className="text-neutral-400">Not linked in Station Settings</span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  disabled={togglingCode === s.code}
                                  onClick={() =>
                                    void handleToggleStationRule(s.code, s.gmailUseDatabase)
                                  }
                                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                                    s.gmailUseDatabase
                                      ? 'bg-[#15803d] text-white border-[#166534] hover:bg-[#166534]'
                                      : 'bg-[#dc2626] text-white border-[#b91c1c] hover:bg-[#b91c1c]'
                                  }`}
                                >
                                  {togglingCode === s.code
                                    ? '...'
                                    : s.gmailUseDatabase
                                      ? 'ON · Database'
                                      : 'OFF · Local Storage'}
                                </button>
                                {s.linkedGmail && (
                                  <button
                                    type="button"
                                    onClick={() => handleQuickMessageStation(s.code)}
                                    className="px-3 py-1.5 text-xs font-semibold text-[#b91c1c] bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 cursor-pointer"
                                  >
                                    Message
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}

          {tab === 'gmails' && (
            <section className="bg-white border border-neutral-200 rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-neutral-100">
                <div>
                  <h2 className="text-lg font-bold text-[#b91c1c]">
                    Linked Station Gmail Accounts ({linkedStations.length})
                  </h2>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    {gmailUseDatabase
                      ? 'Showing Gmail accounts linked in Toink Station → Settings (Database).'
                      : 'Database mode is OFF — showing Gmail accounts saved in browser Local Storage.'}
                  </p>
                </div>
                {linkedStations.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setTargetMode('all');
                      setTab('messages');
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#dc2626] rounded-lg hover:bg-[#b91c1c] cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Message All Linked Gmails
                  </button>
                )}
              </div>

              {linkedStations.length === 0 ? (
                <div className="rounded-xl bg-neutral-50 border border-neutral-200 p-6 text-center space-y-2">
                  <Mail className="w-8 h-8 text-neutral-400 mx-auto" />
                  <h3 className="text-sm font-bold text-black">
                    {gmailUseDatabase
                      ? 'No Linked Station Gmails in Database'
                      : 'No Linked Station Gmails in Local Storage'}
                  </h3>
                  <p className="text-xs text-neutral-500 max-w-md mx-auto">
                    Ask a station manager to open <strong>Toink Station → Settings → Station info</strong>{' '}
                    and save their Gmail under <strong>Linked Gmail Account</strong>. Only linked stations appear here.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {linkedStations.map((s) => (
                    <article
                      key={s.id}
                      className="border border-neutral-200 rounded-xl p-4 flex items-center justify-between gap-3 bg-neutral-50/50"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-black truncate">
                            {s.name}
                          </span>
                          <span className="text-[11px] font-mono text-neutral-500">
                            {s.code}
                          </span>
                        </div>
                        <div className="text-xs font-mono font-semibold text-[#15803d] truncate">
                          {s.linkedGmail}
                        </div>
                        <div className="text-[11px] text-neutral-500">
                          Manager: {s.mgr || s.user || '—'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleQuickMessageStation(s.code)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#dc2626] rounded-lg hover:bg-[#b91c1c] shrink-0 cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Message 1
                      </button>
                    </article>
                  ))}
                </div>
              )}
            </section>
          )}

          {tab === 'messages' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left Column: Developer Gmail + Composer */}
              <div className="lg:col-span-7 space-y-6">
                <section className="bg-white border border-neutral-200 rounded-xl p-5 space-y-3">
                  <div>
                    <h2 className="text-base font-bold text-[#b91c1c] flex items-center gap-2">
                      <Mail className="w-4 h-4" />
                      Developer Gmail Account
                    </h2>
                    <p className="text-xs text-neutral-500 mt-0.5">
                      Set your developer sender Gmail shown on announcements sent to linked stations.
                    </p>
                  </div>

                  <form onSubmit={handleSaveDeveloperGmail} className="flex flex-wrap items-end gap-2.5">
                    <label className="flex-1 min-w-[220px] block text-xs font-medium text-neutral-700">
                      Developer Gmail Address
                      <input
                        type="email"
                        value={gmailDraft}
                        onChange={(e) => {
                          setGmailDraft(e.target.value);
                          setGmailNotice('');
                          setGmailError('');
                        }}
                        placeholder="developer@gmail.com"
                        className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg focus-visible:outline-2 focus-visible:outline-[#dc2626]"
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={savingGmail}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] disabled:opacity-50 cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {savingGmail ? 'Saving...' : 'Save Gmail'}
                    </button>
                  </form>
                  {gmailError && <p className="text-xs font-semibold text-[#b91c1c]">{gmailError}</p>}
                  {gmailNotice && <p className="text-xs font-semibold text-[#15803d]">{gmailNotice}</p>}
                </section>

                <section className="bg-white border border-neutral-200 rounded-xl p-5 space-y-4">
                  <div>
                    <h2 className="text-base font-bold text-[#b91c1c] flex items-center gap-2">
                      <Send className="w-4 h-4" />
                      Send Message to Station Gmail(s)
                    </h2>
                    <p className="text-xs text-neutral-500 mt-0.5">
                      Choose whether to message all linked station Gmail accounts or 1 linked station Gmail only.
                    </p>
                  </div>

                  {linkedStations.length === 0 ? (
                    <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-xs text-black">
                      No station Gmail accounts are linked yet. Link at least one Gmail inside{' '}
                      <strong>Toink Station → Settings → Station info</strong> to send messages.
                    </div>
                  ) : (
                    <form onSubmit={handleSendMessage} className="space-y-4">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setTargetMode('all')}
                          className={`px-3.5 py-2 text-xs font-semibold rounded-lg border cursor-pointer ${
                            targetMode === 'all'
                              ? 'bg-[#dc2626] text-white border-[#b91c1c]'
                              : 'bg-white text-[#b91c1c] border-red-300 hover:bg-red-50'
                          }`}
                        >
                          All Linked Gmails ({linkedStations.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setTargetMode('one')}
                          className={`px-3.5 py-2 text-xs font-semibold rounded-lg border cursor-pointer ${
                            targetMode === 'one'
                              ? 'bg-[#dc2626] text-white border-[#b91c1c]'
                              : 'bg-white text-[#b91c1c] border-red-300 hover:bg-red-50'
                          }`}
                        >
                          1 Station Gmail Only
                        </button>
                      </div>

                      {targetMode === 'one' ? (
                        <label className="block text-xs font-medium text-neutral-700">
                          Recipient Linked Station Gmail
                          <select
                            value={targetCode}
                            onChange={(e) => setTargetCode(e.target.value)}
                            className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg focus-visible:outline-2 focus-visible:outline-[#dc2626]"
                          >
                            {linkedStations.map((s) => (
                              <option key={s.code} value={s.code}>
                                {s.linkedGmail} — {s.name} ({s.code})
                              </option>
                            ))}
                          </select>
                        </label>
                      ) : (
                        <div className="rounded-lg bg-neutral-50 border border-neutral-200 px-3.5 py-2.5 text-xs text-neutral-600">
                          <span className="font-semibold text-black">Recipients: </span>
                          {linkedStations.map((s) => s.linkedGmail).join(', ')}
                        </div>
                      )}

                      <label className="block text-xs font-medium text-neutral-700">
                        Subject
                        <input
                          type="text"
                          required
                          maxLength={160}
                          value={subject}
                          onChange={(e) => {
                            setSubject(e.target.value);
                            setSendNotice('');
                            setSendError('');
                          }}
                          placeholder="e.g., Price update reminder or Cutoff notice"
                          className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg focus-visible:outline-2 focus-visible:outline-[#dc2626]"
                        />
                      </label>

                      <label className="block text-xs font-medium text-neutral-700">
                        Message
                        <textarea
                          rows={4}
                          required
                          maxLength={4000}
                          value={body}
                          onChange={(e) => {
                            setBody(e.target.value);
                            setSendNotice('');
                            setSendError('');
                          }}
                          placeholder="Write your message for the selected station(s)..."
                          className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg focus-visible:outline-2 focus-visible:outline-[#dc2626]"
                        />
                      </label>

                      {sendError && (
                        <p className="text-xs font-semibold text-[#b91c1c]">{sendError}</p>
                      )}
                      {sendNotice && (
                        <p className="text-xs font-semibold text-[#15803d]">{sendNotice}</p>
                      )}

                      <div className="flex flex-wrap items-center gap-2.5">
                        <button
                          type="submit"
                          disabled={sending}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] disabled:opacity-50 cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          {sending
                            ? 'Sending...'
                            : targetMode === 'all'
                              ? 'Send to All Linked Stations'
                              : 'Send to 1 Station'}
                        </button>

                        {mailtoHref && (
                          <a
                            href={mailtoHref}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#b91c1c] bg-white border border-red-300 rounded-lg hover:bg-red-50"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            Draft in Email App
                          </a>
                        )}
                      </div>
                    </form>
                  )}
                </section>
              </div>

              {/* Right Column: Sent Messages History */}
              <div className="lg:col-span-5">
                <section className="bg-white border border-neutral-200 rounded-xl p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold text-[#b91c1c]">
                      Sent Messages ({messages.length})
                    </h2>
                  </div>

                  {messages.length === 0 ? (
                    <p className="text-xs text-neutral-500 py-6 text-center">
                      No developer messages sent yet.
                    </p>
                  ) : (
                    <div className="space-y-3 max-h-[560px] overflow-y-auto pr-1">
                      {messages.map((msg) => (
                        <article
                          key={msg.id}
                          className="border border-neutral-200 rounded-lg p-3.5 bg-neutral-50/70 space-y-1.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <h3 className="text-xs font-bold text-black truncate">
                                {msg.subject}
                              </h3>
                              <p className="text-[11px] text-neutral-500">
                                {msg.targetMode === 'all'
                                  ? 'To: All Linked Station Gmails'
                                  : `To: ${msg.targetGmail || msg.targetCode} (${msg.targetName || msg.targetCode})`}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleDeleteMessage(msg.id)}
                              aria-label="Delete message"
                              className="p-1 text-[#b91c1c] hover:bg-red-50 rounded cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          {msg.senderGmail && (
                            <div className="text-[11px] font-mono text-neutral-500">
                              From: {msg.senderGmail}
                            </div>
                          )}
                          <p className="text-xs text-neutral-700 whitespace-pre-wrap leading-relaxed">
                            {msg.body}
                          </p>
                          <div className="text-[10px] text-neutral-400">
                            {new Date(msg.createdAt).toLocaleString()}
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </div>
          )}

          {tab === 'admins' && (
            <div className="space-y-6">
              <section className="bg-white border border-neutral-200 rounded-xl p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-[#b91c1c]">
                    Admin Accounts
                  </h2>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    Create and manage business admin credentials from Toink Developer.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleOpenAddAdminModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  Add admin
                </button>
              </section>

              {adminNotice && (
                <div
                  role="status"
                  className="px-4 py-2.5 bg-red-50 border border-red-200 text-[#b91c1c] rounded-xl text-xs font-semibold"
                >
                  {adminNotice}
                </div>
              )}

              <section className="bg-transparent space-y-4">
                <div className="bg-white border border-neutral-200 rounded-xl px-5 py-3.5 flex items-center justify-between gap-3">
                  <h3 className="text-sm font-bold text-black">
                    Registered Admins ({(overview?.admins || []).length})
                  </h3>
                </div>

                {(overview?.admins || []).length === 0 ? (
                  <div className="bg-white border border-neutral-200 rounded-2xl p-8 text-center space-y-3">
                    <div className="w-12 h-12 rounded-2xl bg-red-50 border border-red-200 text-[#dc2626] flex items-center justify-center mx-auto">
                      <Fuel className="w-6 h-6" />
                    </div>
                    <p className="text-sm font-semibold text-black">No admin accounts added yet</p>
                    <p className="text-xs text-neutral-500 max-w-sm mx-auto">
                      Click Add admin to register a business name, username, and password.
                    </p>
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={handleOpenAddAdminModal}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Add admin
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                    {(overview?.admins || []).map((adm) => (
                      <article
                        key={adm.id}
                        className="group bg-white border border-neutral-200/90 rounded-2xl overflow-hidden shadow-[0_12px_30px_-8px_rgba(0,0,0,0.12)] hover:-translate-y-1 transition-all duration-200 flex flex-col"
                      >
                        {/* Sculpted 3D Neumorphic Emblem Header */}
                        <div className="relative h-36 w-full flex items-center justify-center p-5 border-b border-white/60">
                          <div className="neu-inner w-full h-full rounded-2xl flex flex-col items-center justify-center gap-2">
                            <div className="neu-outer-sm w-14 h-14 rounded-2xl flex items-center justify-center text-[#b91c1c] transition-transform duration-200 group-hover:scale-105">
                              <Fuel className="w-7 h-7" />
                            </div>
                            <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-neutral-700">
                              Toink Admin
                            </span>
                          </div>
                        </div>

                        {/* Card Body */}
                        <div className="p-5 flex-1 flex flex-col">
                          <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-500">
                            Admin Account
                          </div>
                          <h4 className="mt-1.5 text-lg font-extrabold text-black leading-snug line-clamp-2">
                            {adm.businessName}
                          </h4>
                          <p className="mt-2 text-xs text-neutral-500 leading-relaxed truncate">
                            Username:{' '}
                            <span className="font-mono font-semibold text-neutral-800">
                              {adm.username}
                            </span>
                          </p>

                          {/* Assigned Stations Chooser & Actions */}
                          {(() => {
                            const assignedIds = Array.isArray(adm.stationIds) ? adm.stationIds : [];
                            const assignedStations = assignedIds
                              .map((sid) => stations.find((s) => s.id === sid))
                              .filter((s): s is (typeof stations)[number] => Boolean(s));
                            const availableStations = stations.filter(
                              (s) => !assignedIds.includes(s.id)
                            );
                            const selectedPick = stationPickByAdmin[adm.id] || '';
                            const validPick = availableStations.some((s) => s.id === selectedPick)
                              ? selectedPick
                              : '';

                            return (
                              <div className="mt-3 pt-3 border-t border-neutral-100 space-y-2.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-neutral-600">
                                    Stations ({assignedStations.length})
                                  </span>
                                </div>

                                {assignedStations.length > 0 ? (
                                  <ul className="space-y-1.5">
                                    {assignedStations.map((st) => {
                                      const removeKey = `${adm.id}:${st.id}`;
                                      return (
                                        <li
                                          key={st.id}
                                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-neutral-50 border border-neutral-200"
                                        >
                                          <div className="min-w-0">
                                            <div className="text-xs font-semibold text-black truncate">
                                              {st.name}
                                            </div>
                                            <div className="text-[10px] font-mono text-neutral-500 truncate">
                                              {st.code}
                                            </div>
                                          </div>
                                          <button
                                            type="button"
                                            disabled={removingStationKey === removeKey}
                                            onClick={() =>
                                              void handleRemoveStationFromAdmin(adm.id, st.id)
                                            }
                                            aria-label={`Remove ${st.name} from ${adm.businessName}`}
                                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-white bg-[#dc2626] rounded-md hover:bg-[#b91c1c] disabled:opacity-50 cursor-pointer shrink-0"
                                          >
                                            <X className="w-3 h-3" />
                                            Remove
                                          </button>
                                        </li>
                                      );
                                    })}
                                  </ul>
                                ) : (
                                  <p className="text-[11px] text-neutral-400">
                                    No station assigned yet.
                                  </p>
                                )}

                                {stations.length === 0 ? (
                                  <p className="text-[11px] text-neutral-500">
                                    Create a station in the Station menu first.
                                  </p>
                                ) : availableStations.length === 0 ? (
                                  <p className="text-[11px] text-neutral-500">
                                    All created stations are already added.
                                  </p>
                                ) : (
                                  <div className="flex items-center gap-2">
                                    <select
                                      aria-label={`Choose station for ${adm.businessName}`}
                                      value={validPick}
                                      onChange={(e) =>
                                        setStationPickByAdmin((prev) => ({
                                          ...prev,
                                          [adm.id]: e.target.value,
                                        }))
                                      }
                                      className="flex-1 min-w-0 px-2.5 py-1.5 text-xs text-black bg-white border border-neutral-300 rounded-lg focus-visible:outline-2 focus-visible:outline-[#dc2626]"
                                    >
                                      <option value="">Choose station...</option>
                                      {availableStations.map((st) => (
                                        <option key={st.id} value={st.id}>
                                          {st.name} ({st.code})
                                        </option>
                                      ))}
                                    </select>
                                    <button
                                      type="button"
                                      disabled={!validPick || assigningAdminId === adm.id}
                                      onClick={() =>
                                        void handleAssignStationToAdmin(adm.id, validPick)
                                      }
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] disabled:opacity-50 cursor-pointer shrink-0 whitespace-nowrap"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                      Add
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })()}

                          <div className="mt-auto pt-4 flex items-center justify-between gap-2 border-t border-neutral-100">
                            <span className="text-xs text-neutral-500 truncate">
                              Added{' '}
                              <span className="font-semibold text-[#b91c1c]">
                                {new Date(adm.createdAt).toLocaleDateString()}
                              </span>
                            </span>
                            <button
                              type="button"
                              disabled={deletingAdminId === adm.id}
                              onClick={() => void handleDeleteAdmin(adm.id)}
                              aria-label={`Delete admin ${adm.username}`}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#dc2626] rounded-lg hover:bg-[#b91c1c] disabled:opacity-50 cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Delete
                            </button>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {tab === 'stations' && (
            <div className="space-y-6">
              <section className="bg-white border border-neutral-200 rounded-xl p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-[#b91c1c]">
                    Station Accounts
                  </h2>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    Create and manage station login credentials from Toink Developer.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleOpenAddStationModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  Add station
                </button>
              </section>

              {stationNotice && (
                <div
                  role="status"
                  className="px-4 py-2.5 bg-red-50 border border-red-200 text-[#b91c1c] rounded-xl text-xs font-semibold"
                >
                  {stationNotice}
                </div>
              )}

              <section className="bg-transparent space-y-4">
                <div className="bg-white border border-neutral-200 rounded-xl px-5 py-3.5 flex items-center justify-between gap-3">
                  <h3 className="text-sm font-bold text-black">
                    Registered Stations ({(overview?.stations || []).length})
                  </h3>
                </div>

                {(overview?.stations || []).length === 0 ? (
                  <div className="bg-white border border-neutral-200 rounded-2xl p-8 text-center space-y-3">
                    <div className="w-12 h-12 rounded-2xl bg-red-50 border border-red-200 text-[#dc2626] flex items-center justify-center mx-auto">
                      <Fuel className="w-6 h-6" />
                    </div>
                    <p className="text-sm font-semibold text-black">No station accounts added yet</p>
                    <p className="text-xs text-neutral-500 max-w-sm mx-auto">
                      Click Add station to register a business name, username, and password.
                    </p>
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={handleOpenAddStationModal}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Add station
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                    {(overview?.stations || []).map((st) => (
                      <article
                        key={st.id}
                        className="group bg-white border border-neutral-200/90 rounded-2xl overflow-hidden shadow-[0_12px_30px_-8px_rgba(0,0,0,0.12)] hover:-translate-y-1 transition-all duration-200 flex flex-col"
                      >
                        {/* Sculpted 3D Neumorphic Emblem Header */}
                        <div className="relative h-36 w-full flex items-center justify-center p-5 border-b border-white/60">
                          <div className="neu-inner w-full h-full rounded-2xl flex flex-col items-center justify-center gap-2">
                            <div className="neu-outer-sm w-14 h-14 rounded-2xl flex items-center justify-center text-[#18181b] transition-transform duration-200 group-hover:scale-105">
                              <Fuel className="w-7 h-7" />
                            </div>
                            <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-neutral-700">
                              Toink Station
                            </span>
                          </div>
                        </div>

                        {/* Card Body */}
                        <div className="p-5 flex-1 flex flex-col">
                          <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-500">
                            Station Account · <span className="font-mono">{st.code}</span>
                          </div>
                          <h4 className="mt-1.5 text-lg font-extrabold text-black leading-snug line-clamp-2">
                            {st.name}
                          </h4>
                          <p className="mt-2 text-xs text-neutral-500 leading-relaxed truncate">
                            Username:{' '}
                            <span className="font-mono font-semibold text-neutral-800">
                              {st.user || '—'}
                            </span>
                          </p>

                          <div className="mt-auto pt-4 flex items-center justify-between gap-2 border-t border-neutral-100">
                            <span className="text-xs text-neutral-500 truncate">
                              Reports{' '}
                              <span className="font-mono font-semibold text-[#b91c1c]">
                                {st.reportCount}
                              </span>
                            </span>
                            <button
                              type="button"
                              disabled={deletingStationId === st.id}
                              onClick={() => void handleDeleteStation(st.id)}
                              aria-label={`Delete station ${st.name}`}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#dc2626] rounded-lg hover:bg-[#b91c1c] disabled:opacity-50 cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Delete
                            </button>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {tab === 'settings' && (
            <div className="max-w-2xl space-y-6">
              <section className="bg-white border border-neutral-200 rounded-xl p-6 space-y-4">
                <ButtonThemeSelector />
              </section>

              <section className="bg-white border border-neutral-200 rounded-xl p-6 space-y-4">
                <div>
                  <h2 className="text-base font-bold text-[#b91c1c]">
                    Connected Portals
                  </h2>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    Switch to the owner console or station daily report portal.
                  </p>
                </div>

                <div className="divide-y divide-neutral-100">
                  <div className="py-3 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-black">Toink Admin</p>
                      <p className="text-xs text-neutral-500">
                        Manage stations, consolidated reports, and imports.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onOpenToinkAdmin}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#dc2626] rounded-lg hover:bg-[#b91c1c] cursor-pointer shrink-0"
                    >
                      <span>Open Toink Admin</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="py-3 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-black">Toink Station</p>
                      <p className="text-xs text-neutral-500">
                        Open the station manager daily report portal.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onOpenToinkStation}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer shrink-0"
                    >
                      <span>Open Toink Station</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </section>

              <section className="bg-white border border-neutral-200 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-black">Developer Session</h2>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    Sign out and lock the Toink Developer console.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDevToken(null);
                    setOverview(null);
                    setTab('dash');
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#b91c1c] bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign out
                </button>
              </section>
            </div>
          )}
        </main>
      </div>

      {/* Mobile Bottom Nav (Modern Facebook-style icon tab bar) */}
      <nav
        aria-label="Mobile developer navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-20 bg-white border-t border-neutral-200 flex items-stretch justify-around h-14 px-1 shadow-md"
      >
        {DEV_NAV.map((item) => {
          const Icon = item.icon;
          const isActive = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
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
                className={`h-0.5 w-6 rounded-full transition-opacity ${
                  isActive ? 'bg-white/90 opacity-100' : 'opacity-0'
                }`}
              />
              <Icon className="w-5 h-5 shrink-0" />
            </button>
          );
        })}
      </nav>

      {/* Add Admin Modal */}
      {showAddAdminModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) handleCloseAddAdminModal();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-admin-modal-title"
            className="w-full max-w-md bg-white border border-neutral-200 rounded-2xl shadow-2xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-neutral-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-red-50 border border-red-200 text-[#dc2626] flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <h2 id="add-admin-modal-title" className="text-base font-bold text-black">
                    Add Admin
                  </h2>
                  <p className="text-[11px] text-neutral-500">
                    Fill in business name, username, and password
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCloseAddAdminModal}
                disabled={savingAdmin}
                aria-label="Close modal"
                className="p-1.5 text-[#b91c1c] hover:bg-red-50 rounded-lg disabled:opacity-40 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateAdmin} className="p-6 space-y-4">
              <label className="block text-xs font-semibold text-neutral-800">
                Name of the business
                <input
                  type="text"
                  required
                  autoFocus
                  value={adminBusinessName}
                  onChange={(e) => setAdminBusinessName(e.target.value)}
                  placeholder="e.g., Toink Fuel Station Inc."
                  className="mt-1.5 w-full px-3.5 py-2.5 text-sm font-normal text-black bg-white border border-neutral-300 rounded-lg focus-visible:outline-2 focus-visible:outline-[#dc2626]"
                />
              </label>

              <label className="block text-xs font-semibold text-neutral-800">
                Username
                <input
                  type="text"
                  required
                  autoComplete="off"
                  value={adminUsername}
                  onChange={(e) => setAdminUsername(e.target.value)}
                  placeholder="Enter admin username"
                  className="mt-1.5 w-full px-3.5 py-2.5 text-sm font-normal font-mono text-black bg-white border border-neutral-300 rounded-lg focus-visible:outline-2 focus-visible:outline-[#dc2626]"
                />
              </label>

              <label className="block text-xs font-semibold text-neutral-800">
                Password
                <div className="flex items-center gap-2 mt-1.5">
                  <input
                    type={showAdminPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder="Enter password (min. 4 characters)"
                    className="flex-1 min-w-0 px-3.5 py-2.5 text-sm font-normal text-black bg-white border border-neutral-300 rounded-lg focus-visible:outline-2 focus-visible:outline-[#dc2626]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAdminPassword((v) => !v)}
                    aria-label={showAdminPassword ? 'Hide password' : 'Show password'}
                    className="p-2.5 text-[#b91c1c] bg-white border border-red-300 hover:bg-red-50 rounded-lg cursor-pointer shrink-0"
                  >
                    {showAdminPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </label>

              {adminFormError && (
                <div
                  role="alert"
                  className="px-3.5 py-2.5 bg-red-50 border border-red-300 text-[#b91c1c] rounded-lg text-xs font-semibold"
                >
                  {adminFormError}
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={handleCloseAddAdminModal}
                  disabled={savingAdmin}
                  className="px-4 py-2 text-xs font-semibold text-[#b91c1c] bg-white border border-red-300 rounded-lg hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingAdmin}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] disabled:opacity-50 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingAdmin ? 'Saving...' : 'Save admin'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Station Modal */}
      {showAddStationModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) handleCloseAddStationModal();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-station-modal-title"
            className="w-full max-w-md bg-white border border-neutral-200 rounded-2xl shadow-2xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-neutral-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-red-50 border border-red-200 text-[#dc2626] flex items-center justify-center shrink-0">
                  <Building2 className="w-4 h-4" />
                </div>
                <div>
                  <h2 id="add-station-modal-title" className="text-base font-bold text-black">
                    Add Station
                  </h2>
                  <p className="text-[11px] text-neutral-500">
                    Fill in business name, username, and password
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCloseAddStationModal}
                disabled={savingStation}
                aria-label="Close modal"
                className="p-1.5 text-[#b91c1c] hover:bg-red-50 rounded-lg disabled:opacity-40 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateStation} className="p-6 space-y-4">
              <label className="block text-xs font-semibold text-neutral-800">
                Name of the business
                <input
                  type="text"
                  required
                  autoFocus
                  value={stationBusinessName}
                  onChange={(e) => setStationBusinessName(e.target.value)}
                  placeholder="e.g., Toink Fuel Station — Main"
                  className="mt-1.5 w-full px-3.5 py-2.5 text-sm font-normal text-black bg-white border border-neutral-300 rounded-lg focus-visible:outline-2 focus-visible:outline-[#dc2626]"
                />
              </label>

              <label className="block text-xs font-semibold text-neutral-800">
                Username
                <input
                  type="text"
                  required
                  autoComplete="off"
                  value={stationUsername}
                  onChange={(e) => setStationUsername(e.target.value)}
                  placeholder="Enter station username"
                  className="mt-1.5 w-full px-3.5 py-2.5 text-sm font-normal font-mono text-black bg-white border border-neutral-300 rounded-lg focus-visible:outline-2 focus-visible:outline-[#dc2626]"
                />
              </label>

              <label className="block text-xs font-semibold text-neutral-800">
                Password
                <div className="flex items-center gap-2 mt-1.5">
                  <input
                    type={showStationPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={stationPassword}
                    onChange={(e) => setStationPassword(e.target.value)}
                    placeholder="Enter password (min. 4 characters)"
                    className="flex-1 min-w-0 px-3.5 py-2.5 text-sm font-normal text-black bg-white border border-neutral-300 rounded-lg focus-visible:outline-2 focus-visible:outline-[#dc2626]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowStationPassword((v) => !v)}
                    aria-label={showStationPassword ? 'Hide password' : 'Show password'}
                    className="p-2.5 text-[#b91c1c] bg-white border border-red-300 hover:bg-red-50 rounded-lg cursor-pointer shrink-0"
                  >
                    {showStationPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </label>

              {stationFormError && (
                <div
                  role="alert"
                  className="px-3.5 py-2.5 bg-red-50 border border-red-300 text-[#b91c1c] rounded-lg text-xs font-semibold"
                >
                  {stationFormError}
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={handleCloseAddStationModal}
                  disabled={savingStation}
                  className="px-4 py-2 text-xs font-semibold text-[#b91c1c] bg-white border border-red-300 rounded-lg hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingStation}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] disabled:opacity-50 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingStation ? 'Saving...' : 'Save station'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
