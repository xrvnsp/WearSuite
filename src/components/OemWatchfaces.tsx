import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FolderOpen,
  Loader2,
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
  description: string;
  apkmirrorUrl: string;
}

const OEM_WATCHFACES: OemWatchfaceItem[] = [
  {
    id: 'simple-ultra',
    name: 'Simple Ultra',
    brand: 'Samsung',
    packageName: 'com.samsung.android.watch.watchface.simpleultra',
    description: 'Clean high-contrast digital watch face from Galaxy Watch Ultra.',
    apkmirrorUrl:
      'https://www.apkmirror.com/apk/samsung-electronics-co-ltd/simple-ultra-wear-os/',
  },
  {
    id: 'ultra-info-board',
    name: 'Ultra Info Board',
    brand: 'Samsung',
    packageName: 'com.samsung.android.watch.watchface.ultrainfoboard',
    description: 'Data-dense dashboard with multi-complication slots for fitness and weather.',
    apkmirrorUrl:
      'https://www.apkmirror.com/apk/samsung-electronics-co-ltd/ultra-info-board-wear-os/',
  },
  {
    id: 'ultra-analog',
    name: 'Ultra Analog',
    brand: 'Samsung',
    packageName: 'com.samsung.android.watch.watchface.ultraanalog',
    description: 'Rugged analog dial with compass ring and night-mode red tint.',
    apkmirrorUrl:
      'https://www.apkmirror.com/apk/samsung-electronics-co-ltd/ultra-analog-wear-os/',
  },
  {
    id: 'info-board',
    name: 'Info Board',
    brand: 'Samsung',
    packageName: 'com.samsung.android.watch.watchface.infomodular',
    description: 'One UI Watch daily overview with battery, steps, and calendar.',
    apkmirrorUrl:
      'https://www.apkmirror.com/apk/samsung-electronics-co-ltd/info-board-wear-os/',
  },
  {
    id: 'spatial-number',
    name: 'Spatial Number',
    brand: 'Samsung',
    packageName: 'com.samsung.android.watch.watchface.spatialnumber',
    description: 'Layered 3D typography digits that react to wrist movement.',
    apkmirrorUrl:
      'https://www.apkmirror.com/apk/samsung-electronics-co-ltd/spatial-number-wear-os/',
  },
  {
    id: 'stretched-time',
    name: 'Stretched Time',
    brand: 'Samsung',
    packageName: 'com.samsung.android.watch.watchface.stretchedtime',
    description: 'Bold expressive vertical numerals with customizable accent colors.',
    apkmirrorUrl:
      'https://www.apkmirror.com/apk/samsung-electronics-co-ltd/stretched-time-wear-os/',
  },
  {
    id: 'heritage-classic',
    name: 'Heritage Classic',
    brand: 'Samsung',
    packageName: 'com.samsung.android.watch.watchface.heritageclassic',
    description: 'Traditional dress-watch chronograph with date and sub-dials.',
    apkmirrorUrl:
      'https://www.apkmirror.com/?post_type=app_release&searchtype=apk&s=Heritage+Classic+Wear+OS',
  },
  {
    id: 'minimal-analog',
    name: 'Minimal Analog',
    brand: 'Samsung',
    packageName: 'com.samsung.android.watch.watchface.minimalanalog',
    description: 'Clean AMOLED-friendly analog hands with subtle tick marks.',
    apkmirrorUrl:
      'https://www.apkmirror.com/?post_type=app_release&searchtype=apk&s=Minimal+Analog+Wear+OS',
  },
  {
    id: 'fitness-centric',
    name: 'Fitness centric',
    brand: 'Samsung',
    packageName: 'com.samsung.android.watch.watchface.fitnesscentric',
    description: 'Samsung fitness-focused watch face. Availability and compatibility vary by watch.',
    apkmirrorUrl:
      'https://www.apkmirror.com/apk/samsung-electronics-co-ltd/fitness-centric-wear-os/',
  },
  {
    id: 'perpetual',
    name: 'Perpetual',
    brand: 'Samsung',
    packageName: 'com.samsung.android.watch.watchface.perpetual',
    description: 'Perpetual calendar dial with moon phase and day-date subdials.',
    apkmirrorUrl:
      'https://www.apkmirror.com/?post_type=app_release&searchtype=apk&s=Perpetual+Wear+OS',
  },
  {
    id: 'pixel-watch-faces',
    name: 'Google Pixel Watch Faces (Concentric, Field, Index)',
    brand: 'Google',
    packageName: 'com.google.android.wearable.watchface.rwf',
    description: 'Official Google Pixel Watch suite including Concentric, Field, Index, and Adventure.',
    apkmirrorUrl:
      'https://www.apkmirror.com/apk/google-inc/google-watch-faces-wear-os/',
  },
];

interface OemWatchfacesProps {
  installedApps: WatchApp[];
  isConnected: boolean;
  onSelectFileForInstall: (filePath: string) => void;
  onBrowseLocalFile: () => void;
  onError: (report: DiagnosticReport) => void;
}

export function OemWatchfaces({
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
  const [checkingVersion, setCheckingVersion] = useState<string | null>(null);
  const [versionMessages, setVersionMessages] = useState<Record<string, string>>({});
  const [newerVersions, setNewerVersions] = useState<Record<string, boolean>>({});

  const installedSet = useMemo(
    () => new Set(installedApps.map((a) => a.packageName)),
    [installedApps]
  );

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

  // Poll Downloads folder for the newly downloaded APK/APKM from APKMirror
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

  const handleCheckVersion = async (face: OemWatchfaceItem) => {
    setCheckingVersion(face.id);
    try {
      const result = await tauriApi.checkOemUpdate(face.packageName);
      setNewerVersions((versions) => ({ ...versions, [face.id]: result.newer }));
      setVersionMessages((messages) => ({
        ...messages,
        [face.id]: result.newer
          ? `Newer listing: ${result.latest} (installed: ${result.installed}). Check compatibility before installing.`
          : `Installed: ${result.installed}. Listed: ${result.latest}. No newer version found.`,
      }));
    } catch (error) {
      setNewerVersions((versions) => ({ ...versions, [face.id]: false }));
      setVersionMessages((messages) => ({
        ...messages,
        [face.id]: typeof error === 'string' ? error : error instanceof Error ? error.message : 'Version check unavailable.',
      }));
    } finally {
      setCheckingVersion(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Filter Bar */}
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

          <div className="flex items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search OEM watchfaces..."
                className="pl-8 pr-3 py-2 w-60 rounded-xl bg-[#0e1118] border border-[#252c3b] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#0381fe]"
              />
            </div>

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

      {/* Waiting for APKMirror download banner */}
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

      {/* Watchfaces Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filtered.map((face) => {
          const isInstalled = installedSet.has(face.packageName);
          return (
            <div
              key={face.id}
              className="rounded-[22px] bg-[#151922] border border-[#252c3b] p-5 flex flex-col justify-between gap-4 hover:border-[#0381fe]/50 transition-colors"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-12 h-12 rounded-2xl bg-[#0381fe]/15 flex items-center justify-center shrink-0">
                      <NotoEmoji code="2728" fallback="✨" size={28} />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-white truncate">{face.name}</h3>
                      <span className="text-[11px] font-medium text-slate-400">
                        {face.brand} • Watch Face Format
                      </span>
                    </div>
                  </div>

                  {isInstalled && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-400 shrink-0">
                      <CheckCircle2 className="w-3 h-3" />
                      Installed
                    </span>
                  )}
                </div>

                <p className="text-xs text-slate-300 mt-3 leading-relaxed">{face.description}</p>
                <p className="text-[11px] font-mono text-slate-500 mt-2 truncate">
                  {face.packageName}
                </p>
                {versionMessages[face.id] && (
                  <p role="status" className="text-xs text-slate-300 mt-2">{versionMessages[face.id]}</p>
                )}
                {isInstalled && (
                  <button
                    onClick={() => handleCheckVersion(face)}
                    disabled={checkingVersion !== null}
                    className="mt-2 text-xs font-medium text-[#62adff] hover:text-white disabled:opacity-50"
                  >
                    {checkingVersion === face.id ? 'Checking version…' : 'Check for updates'}
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#252c3b]">
                <button
                  onClick={() => tauriApi.openExternalUrl(face.apkmirrorUrl)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-slate-200"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  {face.apkmirrorUrl.includes('?') ? 'Search APKMirror' : 'APKMirror Page'}
                </button>

                <button
                  onClick={() => handleDownloadAndInstall(face)}
                  disabled={!isConnected}
                  title={!isConnected ? 'Connect your watch first' : 'Download from APKMirror & Install'}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0381fe] hover:bg-[#1a8eff] text-xs font-semibold text-white transition-colors disabled:opacity-40"
                >
                  <Download className="w-3.5 h-3.5" />
                  {isInstalled ? (newerVersions[face.id] ? 'Review Update' : 'Reinstall') : 'Download & Install'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
