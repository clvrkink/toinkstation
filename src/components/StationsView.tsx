import { useState } from 'react';
import { ExternalLink, Plus } from 'lucide-react';
import { formatAgo, nextStationCode } from '../lib/toinkEngine';
import type { Station, StationFeed } from '../types/toink';

export interface StationFormPayload {
  name: string;
  addr: string;
  tin: string;
  mgr: string;
  phone: string;
  code: string;
  user: string;
  pass: string;
}

interface StationsViewProps {
  stations: Station[];
  feeds: Record<string, StationFeed>;
  editingMode: 'new' | number | null;
  draft: Partial<StationFormPayload>;
  onStartCreate: () => void;
  onStartEdit: (index: number) => void;
  onCancelForm: () => void;
  onChangeDraft: (next: Partial<StationFormPayload>) => void;
  onSaveStation: (
    station: StationFormPayload,
    editIndex: 'new' | number
  ) => Promise<string | null>;
  onDeleteStation: (id: string) => Promise<void>;
  onOpenReport: (stationId: string) => void;
  onOpenToinkStation: () => void;
}

export function StationsView({
  stations,
  feeds,
  editingMode,
  draft,
  onStartCreate,
  onStartEdit,
  onCancelForm,
  onChangeDraft,
  onSaveStation,
  onDeleteStation,
  onOpenReport,
  onOpenToinkStation,
}: StationsViewProps) {
  const [formMsg, setFormMsg] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedStation, setSavedStation] = useState<{
    name: string;
    user: string;
    code: string;
  } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editingMode === null || saving) return;

    const clean: StationFormPayload = {
      name: (draft.name || '').trim(),
      addr: (draft.addr || '').trim(),
      tin: (draft.tin || '').trim(),
      mgr: (draft.mgr || '').trim(),
      phone: (draft.phone || '').trim(),
      code: (draft.code || nextStationCode(stations)).trim().toUpperCase(),
      user: (draft.user || '').trim(),
      pass: (draft.pass || '').trim(),
    };

    setSaving(true);
    setFormMsg('');
    const error = await onSaveStation(clean, editingMode);
    setSaving(false);

    if (error) {
      setFormMsg(error);
      setSavedStation(null);
    } else {
      setFormMsg('');
      setSavedStation({
        name: clean.name,
        user: clean.user,
        code: clean.code,
      });
    }
  };

  return (
    <div className="space-y-6">
      {editingMode !== null && (
        <section className="neumorphism-card rounded-2xl p-6">
          <h2 className="text-lg font-bold text-[#b91c1c] dark:text-red-400 mb-4">
            {editingMode === 'new' ? 'Create station' : 'Edit station'}
          </h2>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <FieldInput
                label="Station name (shown in Toink Station)"
                value={draft.name || ''}
                placeholder="Mine Station"
                onChange={(v) => onChangeDraft({ ...draft, name: v })}
              />
              <FieldInput
                label="Manager name"
                value={draft.mgr || ''}
                placeholder="Juan Dela Cruz"
                onChange={(v) => onChangeDraft({ ...draft, mgr: v })}
              />
              <FieldInput
                label="Manager username"
                value={draft.user || ''}
                placeholder="manager1"
                onChange={(v) => onChangeDraft({ ...draft, user: v })}
              />
              <FieldInput
                label={
                  editingMode === 'new'
                    ? 'Manager password'
                    : 'New password (leave blank to keep)'
                }
                value={draft.pass || ''}
                placeholder={editingMode === 'new' ? '1234' : 'Unchanged'}
                onChange={(v) => onChangeDraft({ ...draft, pass: v })}
              />
              <FieldInput
                label="Station code"
                value={draft.code || nextStationCode(stations)}
                placeholder="STN-1"
                onChange={(v) => onChangeDraft({ ...draft, code: v })}
              />
              <FieldInput
                label="Address"
                value={draft.addr || ''}
                placeholder="Optional"
                onChange={(v) => onChangeDraft({ ...draft, addr: v })}
              />
              <FieldInput
                label="TIN"
                value={draft.tin || ''}
                placeholder="Optional"
                onChange={(v) => onChangeDraft({ ...draft, tin: v })}
              />
              <FieldInput
                label="Manager phone"
                value={draft.phone || ''}
                placeholder="Optional"
                onChange={(v) => onChangeDraft({ ...draft, phone: v })}
              />
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              The manager logs in to Toink Station with this username and password and
              lands in this station&apos;s own clean workspace.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-sm font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {saving
                  ? 'Saving...'
                  : editingMode === 'new'
                    ? 'Save station'
                    : 'Update station'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setFormMsg('');
                  onCancelForm();
                }}
                className="px-4 py-2 text-sm font-semibold text-white bg-[#dc2626] rounded-lg hover:bg-[#b91c1c] cursor-pointer whitespace-nowrap"
              >
                Cancel
              </button>
              {formMsg && (
                <span className="text-sm font-semibold text-[#dc2626] dark:text-red-400">{formMsg}</span>
              )}
            </div>
          </form>
        </section>
      )}

      <section className="neumorphism-card rounded-2xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-neutral-200 dark:border-zinc-800">
          <h2 className="text-lg font-bold text-[#b91c1c] dark:text-red-400">Stations</h2>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onOpenToinkStation}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold text-[#b91c1c] dark:text-red-300 bg-white dark:bg-zinc-900 border border-red-300 dark:border-red-500/40 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open Toink Station
            </button>
            <a
              href="/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-semibold text-neutral-800 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-neutral-300 dark:border-zinc-700 rounded-lg hover:bg-neutral-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
              title="Open Toink Station in a new tab"
            >
              New tab
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <button
              type="button"
              onClick={() => {
                setFormMsg('');
                setSavedStation(null);
                onStartCreate();
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Create station
            </button>
          </div>
        </div>

        {editingMode === null && savedStation && (
          <div className="mt-4 p-4 rounded-xl bg-neutral-50 dark:bg-zinc-900 border border-neutral-200 dark:border-zinc-700 flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm text-neutral-900 dark:text-white">
              <strong>{savedStation.name}</strong> saved ({savedStation.code}). Log in on
              Toink Station with username <strong>{savedStation.user}</strong>.
            </div>
            <button
              type="button"
              onClick={onOpenToinkStation}
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer whitespace-nowrap"
            >
              Log in to Toink Station
            </button>
          </div>
        )}

        {stations.length ? (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {stations.map((s, idx) => {
              const fd = feeds[s.code];
              const count = fd?.days ? Object.keys(fd.days).length : 0;
              const isConfirming = confirmDeleteId === s.id;

              return (
                <div
                  key={s.id}
                  className="py-4 flex flex-wrap items-center justify-between gap-4"
                >
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white text-[15px]">{s.name}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 space-y-0.5">
                      <div>
                        {s.addr || 'No address'} · Manager: {s.mgr || '-'}{' '}
                        {s.phone ? `· ${s.phone}` : ''}
                      </div>
                      <div>
                        Login: <strong className="text-slate-800 dark:text-slate-200">{s.user || 'none'}</strong> ·
                        Code <span className="font-mono text-slate-700 dark:text-slate-300">{s.code}</span> ·{' '}
                        {fd
                          ? `${count} reports · updated ${formatAgo(fd.updated)}${
                              fd.live ? ' (live)' : ' (imported)'
                            }`
                          : 'not connected yet'}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {isConfirming ? (
                      <>
                        <span className="text-xs text-slate-600 dark:text-slate-300 mr-1">
                          Remove from admin?
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            await onDeleteStation(s.id);
                            setConfirmDeleteId(null);
                          }}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-[#dc2626] rounded-lg hover:bg-[#b91c1c] cursor-pointer whitespace-nowrap"
                        >
                          Confirm remove
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-3 py-1.5 text-xs font-semibold text-[#b91c1c] dark:text-red-300 bg-white dark:bg-zinc-900 border border-red-300 dark:border-red-500/40 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/60 cursor-pointer whitespace-nowrap"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onOpenReport(s.id)}
                          className="px-3.5 py-1.5 text-sm font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer whitespace-nowrap"
                        >
                          Reports
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setFormMsg('');
                            setSavedStation(null);
                            onStartEdit(idx);
                          }}
                          className="px-3.5 py-1.5 text-sm font-semibold text-[#b91c1c] dark:text-red-300 bg-white dark:bg-zinc-900 border border-red-300 dark:border-red-500/40 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/60 cursor-pointer whitespace-nowrap"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(s.id)}
                          className="px-3.5 py-1.5 text-sm font-semibold text-white bg-[#dc2626] rounded-lg hover:bg-[#b91c1c] cursor-pointer whitespace-nowrap"
                        >
                          Remove
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="py-6 text-sm text-neutral-500 dark:text-zinc-400">
            No stations yet. Click Create station above to add your first station.
          </p>
        )}
      </section>
    </div>
  );
}

function FieldInput({
  label,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  value: string;
  placeholder?: string;
  onChange: (val: string) => void;
}) {
  return (
    <label className="block text-xs font-medium text-neutral-700 dark:text-zinc-300">
      {label}
      <input
        type="text"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1.5 w-full px-3 py-2 text-sm bg-white dark:bg-zinc-900 border border-neutral-300 dark:border-zinc-700 rounded-lg text-neutral-900 dark:text-white placeholder:text-neutral-400 dark:placeholder:text-zinc-500 focus-visible:outline-2 focus-visible:outline-[#dc2626]"
      />
    </label>
  );
}
