import { useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { formatAgo } from '../lib/toinkEngine';
import type { StationFeed } from '../types/toink';

interface DataViewProps {
  feeds: Record<string, StationFeed>;
  stationLink: string;
  onImportFeed: (feed: StationFeed) => Promise<void>;
  onUpdateStationLink: (link: string) => Promise<void>;
  onLoadDemo: () => Promise<void>;
  onRemoveDemo: () => Promise<void>;
  statusMessage: string;
}

export function DataView({
  feeds,
  stationLink,
  onImportFeed,
  onUpdateStationLink,
  onLoadDemo,
  onRemoveDemo,
  statusMessage,
}: DataViewProps) {
  const [importStatus, setImportStatus] = useState('');
  const [linkDraft, setLinkDraft] = useState(stationLink);
  const [linkSaved, setLinkSaved] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const feedCodes = feeds ? Object.keys(feeds) : [];

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as StationFeed;
        if (!parsed.code || !parsed.days) {
          throw new Error('Invalid format');
        }
        await onImportFeed(parsed);
        setImportStatus(
          `Imported ${Object.keys(parsed.days).length} reports for ${parsed.code} ✓`
        );
      } catch {
        setImportStatus('That file is not a valid station data file.');
      }
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-6">
      {statusMessage && (
        <div
          role="status"
          className="px-4 py-2.5 bg-red-50 dark:bg-zinc-900 border border-red-200 dark:border-red-500/40 text-[#b91c1c] dark:text-white rounded-xl text-sm font-medium"
        >
          {statusMessage}
        </div>
      )}

      <section className="neumorphism-card rounded-2xl p-6 space-y-3">
        <h2 className="text-lg font-bold text-[#b91c1c] dark:text-red-400">Connect a station</h2>
        <p className="text-sm text-neutral-600 dark:text-zinc-300 leading-relaxed">
          <strong className="text-neutral-900 dark:text-white">Live backend sync:</strong> when managers
          log into Toink Station (<span className="font-mono">/</span>) on any
          device, every saved report syncs directly to the shared backend and updates
          Toink Admin automatically.
        </p>
        <p className="text-sm text-neutral-600 dark:text-zinc-300 leading-relaxed">
          <strong className="text-neutral-900 dark:text-white">Offline backup import:</strong> import a
          downloaded station JSON file below to merge offline reports into the backend.
        </p>

        <div className="pt-2">
          <label className="block text-xs font-medium text-neutral-700 dark:text-zinc-300 max-w-sm">
            Import station data file
            <div className="mt-1.5 flex items-center gap-3">
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleFileChange}
                className="block w-full text-sm text-neutral-600 dark:text-zinc-300 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border file:border-[#166534] file:text-sm file:font-semibold file:bg-[#15803d] file:text-white hover:file:bg-[#166534] cursor-pointer"
              />
            </div>
          </label>
          {importStatus && (
            <p className="mt-2 text-sm font-semibold text-[#b91c1c] dark:text-red-400 flex items-center gap-1.5">
              <Upload className="w-4 h-4" />
              {importStatus}
            </p>
          )}
        </div>
      </section>

      <section className="neumorphism-card rounded-2xl p-6">
        <h2 className="text-lg font-bold text-[#b91c1c] dark:text-red-400 mb-3">Detected station data</h2>
        {feedCodes.length ? (
          <div className="divide-y divide-neutral-200 dark:divide-zinc-800">
            {feedCodes.map((code) => {
              const fd = feeds[code];
              const reportCount = Object.keys(fd.days || {}).length;
              return (
                <div key={code} className="py-3">
                  <div className="text-sm font-bold text-neutral-900 dark:text-white">
                    <span className="font-mono">{code}</span> · {fd.name || 'Unnamed'}
                  </div>
                  <div className="text-xs text-neutral-500 dark:text-zinc-400 mt-0.5">
                    {reportCount} reports · {fd.live ? 'live server sync' : 'imported'}
                    {fd.demo ? ' · demo' : ''} · {formatAgo(fd.updated)}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-neutral-500 dark:text-zinc-400">Nothing detected yet.</p>
        )}
      </section>

      <section className="neumorphism-card rounded-2xl p-6 space-y-3">
        <h2 className="text-lg font-bold text-[#b91c1c] dark:text-red-400">Toink Station link</h2>
        <div className="flex flex-wrap items-end gap-3 max-w-xl">
          <label className="flex-1 min-w-[240px] block text-xs font-medium text-neutral-700 dark:text-zinc-300">
            Route or URL of Toink Station
            <input
              type="text"
              value={linkDraft}
              onChange={(e) => {
                setLinkDraft(e.target.value);
                setLinkSaved('');
              }}
              className="mt-1.5 w-full px-3 py-2 text-sm bg-white dark:bg-zinc-900 border border-neutral-300 dark:border-zinc-700 rounded-lg text-neutral-900 dark:text-white focus-visible:outline-2 focus-visible:outline-[#dc2626]"
            />
          </label>
          <button
            type="button"
            onClick={async () => {
              const trimmed = linkDraft.trim() || '/';
              setLinkDraft(trimmed);
              await onUpdateStationLink(trimmed);
              setLinkSaved('Link saved ✓');
            }}
            className="px-4 py-2 text-sm font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer whitespace-nowrap"
          >
            Save link
          </button>
          {linkSaved && (
            <span className="text-sm font-semibold text-neutral-900 dark:text-white pb-2">{linkSaved}</span>
          )}
        </div>
      </section>

      <section className="neumorphism-card rounded-2xl p-6 space-y-3">
        <h2 className="text-lg font-bold text-[#b91c1c] dark:text-red-400">Demo</h2>
        <p className="text-sm text-neutral-600 dark:text-zinc-300">
          Load 5 demo stations with 14 days of reports each into the backend to preview
          the admin console and station app.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onLoadDemo}
            className="px-4 py-2 text-sm font-semibold text-white bg-[#15803d] rounded-lg hover:bg-[#166534] cursor-pointer whitespace-nowrap"
          >
            Load demo stations
          </button>
          <button
            type="button"
            onClick={onRemoveDemo}
            className="px-4 py-2 text-sm font-semibold text-white bg-[#dc2626] rounded-lg hover:bg-[#b91c1c] cursor-pointer whitespace-nowrap"
          >
            Remove demo stations
          </button>
        </div>
        <p className="text-xs text-neutral-500 dark:text-zinc-400 pt-1">
          Demo logins: <strong className="text-neutral-900 dark:text-white">mine</strong> (your own
          station, STN-1) and <strong className="text-neutral-900 dark:text-white">demo1</strong> to{' '}
          <strong className="text-neutral-900 dark:text-white">demo5</strong>, all with password{' '}
          <strong className="text-neutral-900 dark:text-white">1234</strong>.
        </p>
      </section>
    </div>
  );
}
