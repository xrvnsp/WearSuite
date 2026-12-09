import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArchiveRestore,
  CheckSquare,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type { AppCategory, DiagnosticReport, RemovedSystemApp, WatchApp } from '../types';
import { normalizeDiagnosticError, tauriApi } from '../lib/tauriApi';

interface AppManagerProps {
  target?: string;
  apps: WatchApp[];
  loading: boolean;
  onRefresh: () => void;
  onError: (report: DiagnosticReport) => void;
}

const TABS: { id: AppCategory; label: string }[] = [
  { id: 'user', label: 'User Apps' },
  { id: 'sideloaded', label: 'Sideloaded' },
  { id: 'system', label: 'System Apps' },
];

const DEBLOAT_PRESETS: { label: string; packages: { pkg: string; name: string }[] }[] = [
  {
    label: 'Bixby & Assistant Bloat',
    packages: [
      { pkg: 'com.samsung.android.bixby.agent', name: 'Bixby Voice' },
      { pkg: 'com.samsung.android.bixby.wakeup', name: 'Bixby Wakeup' },
    ],
  },
  {
    label: 'Samsung Global Goals & Pay',
    packages: [
      { pkg: 'com.samsung.sree', name: 'Samsung Global Goals' },
      { pkg: 'com.samsung.android.samsungpay.gear', name: 'Samsung Pay' },
    ],
  },
];

export function AppManager({ target, apps, loading, onRefresh, onError }: AppManagerProps) {
  const [activeTab, setActiveTab] = useState<AppCategory>('user');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busyPkg, setBusyPkg] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);

  const [systemConfirmApp, setSystemConfirmApp] = useState<WatchApp | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [removedApps, setRemovedApps] = useState<RemovedSystemApp[]>([]);
  const [restoringPkg, setRestoringPkg] = useState<string | null>(null);

  const loadRemovedApps = async () => {
    try {
      const list = await tauriApi.getRemovedSystemApps();
      setRemovedApps(list);
    } catch (err) {
      onError(normalizeDiagnosticError(err, 'Load restore log'));
    }
  };

  useEffect(() => {
    loadRemovedApps();
  }, []);

  const filteredApps = useMemo(() => {
    const q = search.trim().toLowerCase();
    return apps.filter((app) => {
      if (app.category !== activeTab) return false;
      if (!q) return true;
      return (
        app.label.toLowerCase().includes(q) || app.packageName.toLowerCase().includes(q)
      );
    });
  }, [apps, activeTab, search]);

  const counts = useMemo(
    () => ({
      user: apps.filter((a) => a.category === 'user').length,
      sideloaded: apps.filter((a) => a.category === 'sideloaded').length,
      system: apps.filter((a) => a.category === 'system').length,
    }),
    [apps]
  );

  const toggleSelect = (pkg: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(pkg)) next.delete(pkg);
      else next.add(pkg);
      return next;
    });
  };

  const handleUninstallSingle = async (app: WatchApp) => {
    if (app.category === 'system') {
      setSystemConfirmApp(app);
      return;
    }
    setBusyPkg(app.packageName);
    try {
      await tauriApi.uninstallUserApp(app.packageName, target);
      setSelected((prev) => {
        const next = new Set(prev);
        next.delete(app.packageName);
        return next;
      });
      onRefresh();
    } catch (err) {
      onError(normalizeDiagnosticError(err, `Uninstall ${app.label}`));
    } finally {
      setBusyPkg(null);
    }
  };

  const handleConfirmSystemDisable = async () => {
    if (!systemConfirmApp) return;
    const app = systemConfirmApp;
    setSystemConfirmApp(null);
    setBusyPkg(app.packageName);
    try {
      await tauriApi.disableSystemApp(app.packageName, app.label, target);
      await loadRemovedApps();
      onRefresh();
    } catch (err) {
      onError(normalizeDiagnosticError(err, `Disable ${app.label}`));
    } finally {
      setBusyPkg(null);
    }
  };

  const handleBatchUninstall = async () => {
    if (selected.size === 0) return;
    setBatchBusy(true);
    try {
      for (const pkg of selected) {
        const app = apps.find((a) => a.packageName === pkg);
        if (!app) continue;
        if (app.category === 'system') {
          await tauriApi.disableSystemApp(app.packageName, app.label, target);
        } else {
          await tauriApi.uninstallUserApp(app.packageName, target);
        }
      }
      setSelected(new Set());
      await loadRemovedApps();
      onRefresh();
    } catch (err) {
      onError(normalizeDiagnosticError(err, 'Batch uninstall'));
    } finally {
      setBatchBusy(false);
    }
  };

  const handleRestoreSystemApp = async (pkg: string) => {
    setRestoringPkg(pkg);
    try {
      await tauriApi.restoreSystemApp(pkg, target);
      await loadRemovedApps();
      onRefresh();
    } catch (err) {
      onError(normalizeDiagnosticError(err, `Restore ${pkg}`));
    } finally {
      setRestoringPkg(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-[22px] bg-[#151922] border border-[#252c3b] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-1.5 p-1 rounded-2xl bg-[#0e1118] border border-[#252c3b]">
            {TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => {
                    setActiveTab(tab.id);
                    setSelected(new Set());
                  }}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all flex items-center gap-2 ${
                    active
                      ? 'bg-[#0381fe] text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] ${
                      active ? 'bg-white/20 text-white' : 'bg-[#1c222e] text-slate-400'
                    }`}
                  >
                    {counts[tab.id]}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name or package..."
                className="pl-8 pr-3 py-2 w-56 rounded-xl bg-[#0e1118] border border-[#252c3b] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#0381fe]"
              />
            </div>

            <button
              onClick={() => {
                loadRemovedApps();
                setDrawerOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1c222e] hover:bg-[#252c3b] text-xs font-medium text-slate-200"
            >
              <ArchiveRestore className="w-3.5 h-3.5 text-[#0381fe]" />
              <span>Restore ({removedApps.length})</span>
            </button>

            <button
              onClick={onRefresh}
              disabled={loading}
              className="p-2 rounded-xl bg-[#1c222e] hover:bg-[#252c3b] text-slate-200 disabled:opacity-50"
              title="Refresh packages"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {selected.size > 0 && (
          <div className="mt-4 pt-4 border-t border-[#252c3b] flex items-center justify-between">
            <span className="text-xs font-medium text-slate-300">
              {selected.size} {selected.size === 1 ? 'package' : 'packages'} selected
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setSelected(new Set())}
                className="px-3 py-1.5 rounded-xl bg-[#1c222e] hover:bg-[#252c3b] text-xs text-slate-300"
              >
                Clear
              </button>
              <button
                onClick={handleBatchUninstall}
                disabled={batchBusy}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-rose-500 hover:bg-rose-400 text-xs font-semibold text-white disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {batchBusy
                  ? 'Removing...'
                  : activeTab === 'system'
                  ? `Disable Selected (${selected.size})`
                  : `Uninstall Selected (${selected.size})`}
              </button>
            </div>
          </div>
        )}
      </div>

      {activeTab === 'system' && (
        <div className="space-y-2.5">
          <div className="rounded-2xl bg-[#151922] border border-amber-500/25 px-4 py-3 flex items-center gap-3 text-xs text-slate-300">
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              System apps are disabled safely per-user (<code className="text-amber-300">pm uninstall -k --user 0</code>) and logged for 1-click restoration.
            </span>
          </div>

          <div className="rounded-2xl bg-[#151922] border border-[#252c3b] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-300">1-Click Safe Debloat Presets:</span>
            <div className="flex flex-wrap items-center gap-2">
              {DEBLOAT_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  disabled={batchBusy}
                  onClick={async () => {
                    setBatchBusy(true);
                    try {
                      for (const item of preset.packages) {
                        if (apps.some((a) => a.packageName === item.pkg)) {
                          await tauriApi.disableSystemApp(item.pkg, item.name, target);
                        }
                      }
                      await loadRemovedApps();
                      onRefresh();
                    } catch (err) {
                      onError(normalizeDiagnosticError(err, preset.label));
                    } finally {
                      setBatchBusy(false);
                    }
                  }}
                  className="px-3 py-1.5 rounded-xl bg-[#1c222e] hover:bg-[#252c3b] text-xs font-medium text-amber-300 transition-colors disabled:opacity-50"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="rounded-[22px] bg-[#151922] border border-[#252c3b] divide-y divide-[#252c3b]">
        {filteredApps.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-400">
            {loading ? 'Loading installed packages from watch...' : 'No packages match your filter.'}
          </div>
        ) : (
          filteredApps.map((app) => {
            const isSelected = selected.has(app.packageName);
            const isBusy = busyPkg === app.packageName;
            return (
              <div
                key={app.packageName}
                className="flex items-center justify-between px-5 py-3.5 hover:bg-[#1c222e]/50 transition-colors"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <button
                    onClick={() => toggleSelect(app.packageName)}
                    className="text-slate-400 hover:text-[#0381fe] shrink-0"
                    aria-label={`Select ${app.label}`}
                  >
                    {isSelected ? (
                      <CheckSquare className="w-4 h-4 text-[#0381fe]" />
                    ) : (
                      <Square className="w-4 h-4" />
                    )}
                  </button>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white truncate">{app.label}</div>
                    <div className="text-xs font-mono text-slate-400 truncate">
                      {app.packageName}
                    </div>
                  </div>
                </div>

                <button
                  onClick={() => handleUninstallSingle(app)}
                  disabled={isBusy}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium transition-colors disabled:opacity-50 ${
                    app.category === 'system'
                      ? 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300'
                      : 'bg-rose-500/15 hover:bg-rose-500/25 text-rose-300'
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {isBusy
                    ? 'Working...'
                    : app.category === 'system'
                    ? 'Disable'
                    : 'Uninstall'}
                </button>
              </div>
            );
          })
        )}
      </div>

      {systemConfirmApp && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-[22px] bg-[#151922] border border-[#252c3b] p-6 shadow-2xl">
            <div className="flex items-center gap-3 text-amber-400 mb-3">
              <div className="w-10 h-10 rounded-2xl bg-amber-500/15 flex items-center justify-center">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-white">Disable System Package?</h3>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              You are about to disable <strong className="text-white">{systemConfirmApp.label}</strong>{' '}
              (<code className="text-amber-300">{systemConfirmApp.packageName}</code>) for user 0.
              Disabling core watch services can affect sensors, notifications, or watch faces. You
              can restore it anytime from the <strong>Restore</strong> drawer.
            </p>
            <div className="mt-6 flex justify-end gap-2.5">
              <button
                onClick={() => setSystemConfirmApp(null)}
                className="px-4 py-2 rounded-2xl bg-[#1c222e] hover:bg-[#252c3b] text-xs font-medium text-slate-200"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmSystemDisable}
                className="px-4 py-2 rounded-2xl bg-amber-500 hover:bg-amber-400 text-xs font-semibold text-slate-950"
              >
                Disable Safely
              </button>
            </div>
          </div>
        </div>
      )}

      {drawerOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex justify-end">
          <div className="w-full max-w-md h-full bg-[#151922] border-l border-[#252c3b] p-6 flex flex-col">
            <div className="flex items-center justify-between pb-4 border-b border-[#252c3b]">
              <div>
                <h3 className="text-base font-bold text-white">Removed System Apps</h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  1-click restore via <code className="text-slate-300">cmd package install-existing</code>
                </p>
              </div>
              <button
                onClick={() => setDrawerOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-[#1c222e]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto py-4 space-y-2.5">
              {removedApps.length === 0 ? (
                <div className="text-center py-12 text-xs text-slate-400">
                  No disabled system apps logged yet.
                </div>
              ) : (
                removedApps.map((item) => (
                  <div
                    key={item.packageName}
                    className="p-3.5 rounded-2xl bg-[#0e1118] border border-[#252c3b] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white truncate">
                        {item.label}
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 truncate">
                        {item.packageName}
                      </div>
                    </div>
                    <button
                      onClick={() => handleRestoreSystemApp(item.packageName)}
                      disabled={restoringPkg === item.packageName}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0381fe] hover:bg-[#1a8eff] text-xs font-semibold text-white shrink-0 disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      {restoringPkg === item.packageName ? 'Restoring...' : 'Restore'}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
