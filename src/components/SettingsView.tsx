import { useMemo } from 'react';
import { Cloud, LogOut, ShieldCheck, Layers } from 'lucide-react';
import { sum } from '../lib/toinkEngine';
import type { Station, StationFeed } from '../types/toink';
import { ButtonThemeSelector } from './ButtonThemeSelector';

interface SettingsViewProps {
  onSignOut: () => void;
  stations: Station[];
  feeds: Record<string, StationFeed>;
  filterConnectedOnly: boolean;
  onChangeFilterConnectedOnly: (val: boolean) => void;
}

export function SettingsView({
  onSignOut,
  stations,
  feeds,
  filterConnectedOnly,
  onChangeFilterConnectedOnly,
}: SettingsViewProps) {
  const safeStations = useMemo(() => (Array.isArray(stations) ? stations : []), [stations]);
  const safeFeeds = useMemo(() => feeds || {}, [feeds]);

  const connectedCount = useMemo(
    () =>
      safeStations.filter((s) => {
        const fd = safeFeeds[s.code];
        return Boolean(fd && (fd.live || Object.keys(fd.days || {}).length > 0));
      }).length,
    [safeStations, safeFeeds]
  );

  const totalReportsCount = useMemo(
    () => sum(Object.values(safeFeeds).map((f) => Object.keys(f?.days || {}).length)),
    [safeFeeds]
  );

  const estimatedUsedKb = Math.max(140, totalReportsCount * 3.4 + safeStations.length * 18);
  const usedMb = Number((estimatedUsedKb / 1024).toFixed(2));
  const totalQuotaMb = 500;
  const pctUsed = Math.min(100, Math.max(0.35, (usedMb / totalQuotaMb) * 100));
  const remainingMb = (totalQuotaMb - usedMb).toFixed(2);

  return (
    <div className="space-y-6 max-w-2xl mx-auto">
      <div className="neumorphism-card rounded-2xl p-6">
        <h1 className="text-2xl font-extrabold text-neutral-900 tracking-tight">
          Admin Settings
        </h1>
        <p className="text-sm text-neutral-600 mt-1">
          Manage appearance details, station sync filter, and your admin session.
        </p>
      </div>

      {/* Appearance Section */}
      <div className="neumorphism-card rounded-2xl p-6 space-y-4">
        <h2 className="text-base font-bold text-neutral-900 flex items-center gap-2">
          <Layers className="w-5 h-5 text-[#dc2626]" />
          Appearance
        </h2>
        <div className="pt-4 border-t border-neutral-300/60">
          <ButtonThemeSelector />
        </div>
      </div>

      {/* Cloud Sync Storage & Filter Section */}
      <div className="neumorphism-card rounded-2xl p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="neu-inner-sm p-2.5 rounded-xl text-[#dc2626] shrink-0">
              <Cloud className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm sm:text-base font-bold text-neutral-900 truncate">
                  Cloud Sync Storage
                </h3>
                <span className="text-[11px] font-bold text-[#b91c1c]">
                  · 500 MB Free
                </span>
              </div>
              <p className="text-xs text-neutral-600 mt-0.5">
                Live database synchronization quota for connected stations
              </p>
            </div>
          </div>

          {/* Filter: Connected vs All */}
          <div className="neu-inner-sm flex items-center gap-1.5 p-1.5 rounded-xl self-start sm:self-center shrink-0">
            <button
              type="button"
              onClick={() => onChangeFilterConnectedOnly(true)}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                filterConnectedOnly
                  ? 'bg-[#15803d] text-white'
                  : 'text-neutral-700'
              }`}
            >
              Connected ({connectedCount})
            </button>
            <button
              type="button"
              onClick={() => onChangeFilterConnectedOnly(false)}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                !filterConnectedOnly
                  ? 'bg-[#dc2626] text-white'
                  : 'text-neutral-700'
              }`}
            >
              All ({safeStations.length})
            </button>
          </div>
        </div>

        {/* Storage Meter Line */}
        <div className="space-y-1.5 pt-1">
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="font-semibold text-neutral-900 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#dc2626]" />
              {usedMb} MB used
            </span>
            <span className="text-neutral-600">
              {remainingMb} MB free of 500.00 MB ({pctUsed.toFixed(2)}% used)
            </span>
          </div>
          <div
            className="neu-inner-sm w-full h-3 rounded-full overflow-hidden relative p-0.5"
            role="progressbar"
            aria-valuenow={usedMb}
            aria-valuemin={0}
            aria-valuemax={totalQuotaMb}
            aria-label="Cloud sync storage usage"
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#dc2626] to-[#ef4444] transition-all duration-500"
              style={{ width: `${Math.max(pctUsed, 0.8)}%` }}
            />
          </div>
        </div>
      </div>

      {/* Session Section */}
      <div className="neumorphism-card rounded-2xl p-6 space-y-4">
        <h2 className="text-base font-bold text-neutral-900 flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-[#dc2626]" />
          Admin Session
        </h2>
        <div className="flex items-center justify-between py-2 border-t border-neutral-300/60">
          <div>
            <p className="text-sm font-semibold text-neutral-900">Sign Out</p>
            <p className="text-xs text-neutral-600">
              End your active admin session and return to the sign-in screen.
            </p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#dc2626] hover:bg-[#b91c1c] text-white text-xs font-semibold cursor-pointer transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );
}
