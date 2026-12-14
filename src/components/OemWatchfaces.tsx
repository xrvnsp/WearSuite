import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  FolderOpen,
  Loader2,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import type { DiagnosticReport, WatchApp } from '../types';
import { normalizeDiagnosticError, tauriApi } from '../lib/tauriApi';
import { NotoEmoji } from './NotoEmoji';

interface OemWatchfaceItem {
  id: string;
  name: string;
  brand: 'Samsung' | 'Google';
  packageName: string;
  latestVersion: string;
  description: string;
  apkmirrorUrl: string;
}

const OEM_WATCHFACES: OemWatchfaceItem[] = [
  {
    id: 'simple-ultra',
    name: 'Simple Ultra',
    brand: 'Samsung',
    packageName: 'com.samsung.android.watch.watchface.simpleultra',
    latestVersion: '1.0.01.4050',
    description: 'Clean high-contrast digital watch face from Galaxy Watch Ultra.',
    apkmirrorUrl:
      'https://www.apkmirror.com/?post_type=app_release&searchtype=apk&s=com.samsung.android.watch.watchface.simpleultra',
  },
  {
    id: 'ultra-info-board',
    name: 'Ultra Info Board',
    brand: 'Samsung',
    packageName: 'com.samsung.android.watch.watchface.ultrainfoboard',
    latestVersion: '1.0.01.5065',
    description: 'Data-dense dashboard with multi-complication slots for fitness and weather.',
    apkmirrorUrl:
      'https://www.apkmirror.com/?post_type=app_release&searchtype=apk&s=com.samsung.android.watch.watchface.ultrainfoboard',
  },
  {
    id: 'ultra-analog',
    name: 'Ultra Analog',
    brand: 'Samsung',
    packageName: 'com.samsung.android.watch.watchface.ultraanalog',
    latestVersion: '1.0.01.4053',
    description: 'Rugged analog dial with compass ring and night-mode red tint.',
    apkmirrorUrl:
      'https://www.apkmirror.com/?post_type=app_release&searchtype=apk&s=com.samsung.android.watch.watchface.ultraanalog',
  },
  {
    id: 'info-board',
    name: 'Info Board',
    brand: 'Samsung',
    packageName: 'com.samsung.android.watch.watchface.infoboard',
    latestVersion: '1.0.01.4050',
    description: 'One UI Watch daily overview with battery, steps, and calendar.',
    apkmirrorUrl:
      'https://www.apkmirror.com/?post_type=app_release&searchtype=apk&s=com.samsung.android.watch.watchface.infoboard',
  },
  {
    id: 'spatial-number',
    name: 'Spatial Number',
    brand: 'Samsung',
    packageName: 'com.samsung.android.watch.watchface.spatialnumber',
    latestVersion: '1.0.01.4050',
    description: 'Layered 3D typography digits that react to wrist movement.',
    apkmirrorUrl:
      'https://www.apkmirror.com/?post_type=app_release&searchtype=apk&s=com.samsung.android.watch.watchface.spatialnumber',
  },
  {
    id: 'stretched-time',
    name: 'Stretched Time',
    brand: 'Samsung',
    packageName: 'com.samsung.android.watch.watchface.stretchedtime',
    latestVersion: '1.0.01.4050',
    description: 'Bold expressive vertical numerals with customizable accent colors.',
    apkmirrorUrl:
      'https://www.apkmirror.com/?post_type=app_release&searchtype=apk&s=com.samsung.android.watch.watchface.stretchedtime',
  },
  {
    id: 'heritage-classic',
    name: 'Heritage Classic',
    brand: 'Samsung',
    packageName: 'com.samsung.android.watch.watchface.heritageclassic',
    latestVersion: '1.0.01.4050',
    description: 'Traditional dress-watch chronograph with date and sub-dials.',
    apkmirrorUrl:
      'https://www.apkmirror.com/?post_type=app_release&searchtype=apk&s=com.samsung.android.watch.watchface.heritageclassic',
  },
  {
    id: 'minimal-analog',
    name: 'Minimal Analog',
    brand: 'Samsung',
    packageName: 'com.samsung.android.watch.watchface.minimalanalog',
    latestVersion: '1.0.01.4050',
    description: 'Clean AMOLED-friendly analog hands with subtle tick marks.',
    apkmirrorUrl:
      'https://www.apkmirror.com/?post_type=app_release&searchtype=apk&s=com.samsung.android.watch.watchface.minimalanalog',
  },
  {
    id: 'fitness-board',
    name: 'Fitness Board',
    brand: 'Samsung',
    packageName: 'com.samsung.android.watch.watchface.fitnessboard',
    latestVersion: '1.0.01.4050',
    description: 'Activity rings, heart rate, and workout shortcut complications.',
    apkmirrorUrl:
      'https://www.apkmirror.com/?post_type=app_release&searchtype=apk&s=com.samsung.android.watch.watchface.fitnessboard',
  },
  {
    id: 'perpetual',
    name: 'Perpetual',
    brand: 'Samsung',
    packageName: 'com.samsung.android.watch.watchface.perpetual',
    latestVersion: '1.0.01.4050',
    description: 'Perpetual calendar dial with moon phase and day-date subdials.',
    apkmirrorUrl:
      'https://www.apkmirror.com/?post_type=app_release&searchtype=apk&s=com.samsung.android.watch.watchface.perpetual',
  },
  {
    id: 'pixel-watch-faces',
    name: 'Google Pixel Watch Faces (Concentric, Field, Index)',
    brand: 'Google',
    packageName: 'com.google.android.wearable.watchface',
    latestVersion: '2.0.0',
    description: 'Official Google Pixel Watch suite including Concentric, Field, Index, and Adventure.',
    apkmirrorUrl:
      'https://www.apkmirror.com/?post_type=app_release&searchtype=apk&s=Google+Watch+Faces',
  },
];

function isNewerVersion(latest: string, installed: string): boolean {
  const a = latest.split('.').map((n) => parseInt(n.replace(/\D/g, ''), 10) || 0);
  const b = installed.split('.').map((n) => parseInt(n.replace(/\D/g, ''), 10) || 0);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    if (va > vb) return true;
    if (va < vb) return false;
  }
  return false;
}

interface OemWatchfacesProps {
  target?: string;
  installedApps: WatchApp[];
  isConnected: boolean;
  onSelectFileForInstall: (filePath: string) => void;
  onBrowseLocalFile: () => void;
  onError: (report: DiagnosticReport) => void;
}

export function OemWatchfaces({
  target,
  installedApps,
  isConnected,
  onSelectFileForInstall,
  onBrowseLocalFile,
  onError,
}: OemWatchfacesProps) {
  const [brandFilter, setBrandFilter] = useState<'All' | 'Samsung' | 'Google'>('All');
  const [search, setSearch] = useState('');
  const [waitingFace, setWaitingFace] = useState<OemWatchfaceItem | null>(null);
  const [watchStartedAt, setWatchStartedAt] = useState<number>(0);
  const [installedVersions, setInstalledVersions] = useState<Record<string, string>>({});
  const [checkingVersions, setCheckingVersions] = useState(false);

  const installedSet = useMemo(
    () => new Set(installedApps.map((a) => a.packageName)),
    [installedApps]
  );

  const checkVersions = useCallback(async () => {
    if (!isConnected) return;
    const installedOemPkgs = OEM_WATCHFACES.map((f) => f.packageName).filter((p) =>
      installedSet.has(p)
    );
    if (installedOemPkgs.length === 0) return;

    setCheckingVersions(true);
    try {
      const map = await tauriApi.getInstalledVersions(installedOemPkgs, target);
      setInstalledVersions(map);
    } catch {
      // ignore transient errors
    } finally {
      setCheckingVersions(false);
    }
  }, [isConnected, installedSet, target]);

  useEffect(() => {
    checkVersions();
  }, [checkVersions]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return OEM_WATCHFACES.filter((item) => {
      if (brandFilter !== 'All' && item.brand !== brandFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.packageName.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
  }, [brandFilter, search]);

  useEffect(() => {
    if (!waitingFace || !watchStartedAt) return;

    const timer = setInterval(async () => {
      try {
        const foundPath = await tauriApi.findRecentDownloadedApk(watchStartedAt);
        if (foundPath) {
          setWaitingFace(null);
          setWatchStartedAt(0);
          tauriApi.closeApkMirrorWebview().catch(() => {});
          onSelectFileForInstall(foundPath);
        }
      } catch {
        // ignore transient polling errors
      }
    }, 1500);

    return () => clearInterval(timer);
  }, [waitingFace, watchStartedAt, onSelectFileForInstall]);

  const handleDownloadAndInstall = async (face: OemWatchfaceItem) => {
    try {
      const nowMs = Date.now();
      setWatchStartedAt(nowMs);
      setWaitingFace(face);
      await tauriApi.openApkMirrorWebview(face.apkmirrorUrl);
    } catch (err) {
      setWaitingFace(null);
      onError(normalizeDiagnosticError(err, `Open APKMirror for ${face.name}`));
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-[22px] bg-[#151922] border border-[#252c3b] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-1.5 p-1 rounded-2xl bg-[#0e1118] border border-[#252c3b]">
            {(['All', 'Samsung', 'Google'] as const).map((brand) => {
              const active = brandFilter === brand;
              return (
                <button
                  key={brand}
                  onClick={() => setBrandFilter(brand)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all ${
                    active ? 'bg-[#0381fe] text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {brand}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search OEM watchfaces..."
                className="pl-8 pr-3 py-2 w-56 rounded-xl bg-[#0e1118] border border-[#252c3b] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#0381fe]"
              />
            </div>

            <button
              onClick={checkVersions}
              disabled={!isConnected || checkingVersions}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1c222e] hover:bg-[#252c3b] text-xs font-medium text-slate-200 disabled:opacity-40"
              title="Check installed watchface versions against latest"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#0381fe] ${checkingVersions ? 'animate-spin' : ''}`} />
              <span>{checkingVersions ? 'Checking...' : 'Check Updates'}</span>
            </button>

            <button
              onClick={onBrowseLocalFile}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1c222e] hover:bg-[#252c3b] text-xs font-medium text-slate-200"
            >
              <FolderOpen className="w-3.5 h-3.5 text-[#0381fe]" />
              <span>Browse APK</span>
            </button>
          </div>
        </div>
      </div>

      {waitingFace && (
        <div className="rounded-[22px] bg-[#0381fe]/10 border border-[#0381fe]/40 p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-2xl bg-[#0381fe]/20 text-[#0381fe] flex items-center justify-center shrink-0">
              <Loader2 className="w-4 h-4 animate-spin" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-white">
                Waiting for {waitingFace.name} download from APKMirror...
              </h3>
              <p className="text-xs text-slate-300 mt-0.5">
                Click <strong>Download APK</strong> in your browser. As soon as the{' '}
                <code className="text-slate-100">.apk</code> /{' '}
                <code className="text-slate-100">.apkm</code> lands in your{' '}
                <strong>Downloads</strong> folder, WearSuite will install it automatically.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onBrowseLocalFile}
              className="px-3 py-1.5 rounded-xl bg-[#1c222e] hover:bg-[#252c3b] text-xs font-medium text-slate-200"
            >
              Pick File Manually
            </button>
            <button
              onClick={() => {
                setWaitingFace(null);
                setWatchStartedAt(0);
              }}
              className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-white/10"
              aria-label="Cancel download wait"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filtered.map((face) => {
          const isInstalled = installedSet.has(face.packageName);
          const installedVer = installedVersions[face.packageName];
          const hasUpdate = Boolean(
            isInstalled && installedVer && isNewerVersion(face.latestVersion, installedVer)
          );

          return (
            <div
              key={face.id}
              className="rounded-[22px] bg-[#151922] border border-[#252c3b] p-5 flex flex-col justify-between gap-4 hover:border-[#0381fe]/50 transition-colors"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-2xl bg-[#0381fe]/15 flex items-center justify-center shrink-0">
                      <NotoEmoji code="2728" fallback="✨" size={20} />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-white truncate">{face.name}</h3>
                      <span className="text-[11px] font-medium text-slate-400">
                        {face.brand} • Latest v{face.latestVersion}
                      </span>
                    </div>
                  </div>

                  {hasUpdate ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-300 shrink-0">
                      <ArrowUpCircle className="w-3 h-3" />
                      Update (v{installedVer} → v{face.latestVersion})
                    </span>
                  ) : isInstalled ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-400 shrink-0">
                      <CheckCircle2 className="w-3 h-3" />
                      {installedVer ? `v${installedVer}` : 'Installed'}
                    </span>
                  ) : null}
                </div>

                <p className="text-xs text-slate-300 mt-3 leading-relaxed">{face.description}</p>
                <p className="text-[11px] font-mono text-slate-500 mt-2 truncate">
                  {face.packageName}
                </p>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#252c3b]">
                <button
                  onClick={() => tauriApi.openExternalUrl(face.apkmirrorUrl)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-slate-200"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  APKMirror Page
                </button>

                <button
                  onClick={() => handleDownloadAndInstall(face)}
                  disabled={!isConnected}
                  title={!isConnected ? 'Connect your watch first' : 'Download from APKMirror & Install'}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold transition-colors disabled:opacity-40 ${
                    hasUpdate
                      ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                      : 'bg-[#0381fe] hover:bg-[#1a8eff] text-white'
                  }`}
                >
                  {hasUpdate ? (
                    <ArrowUpCircle className="w-3.5 h-3.5" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  {hasUpdate ? 'Update' : isInstalled ? 'Reinstall' : 'Download & Install'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
