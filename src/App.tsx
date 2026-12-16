import { useCallback, useEffect, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import {
  Glasses,
  HardDrive,
  Package,
  RefreshCw,
  UploadCloud,
  Watch,
} from 'lucide-react';
import type {
  ApkMetadata,
  DeviceProfile,
  DiagnosticReport,
  DisplayInfo,
  InstallStage,
  NavSection,
  WatchApp,
  WatchTelemetry,
} from './types';
import { defaultDisplay } from './lib/displays';
import { isTauriRuntime, normalizeDiagnosticError, tauriApi } from './lib/tauriApi';
import { Sidebar } from './components/Sidebar';
import { WatchStatusPill } from './components/WatchStatusPill';
import { DiagnosticBanner } from './components/DiagnosticBanner';
import { OnboardingWizard } from './components/OnboardingWizard';
import { GlobalDropOverlay } from './components/GlobalDropOverlay';
import { AppManager } from './components/AppManager';
import { OemWatchfaces } from './components/OemWatchfaces';
import { WatchControls } from './components/WatchControls';
import { NotoEmoji } from './components/NotoEmoji';
import watchMockupImg from './assets/watch-mockup.png';

const PROFILE_KEY = 'wearsuite.deviceProfile';
const DEVICE_LOST = 'DEVICE_DISCONNECTED';
const SUPPORTED_EXT_RE = /\.(apk|apkm|xapk|apks)$/i;

export default function App() {
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [telemetry, setTelemetry] = useState<WatchTelemetry | null>(null);
  const [apps, setApps] = useState<WatchApp[]>([]);
  const [appsLoading, setAppsLoading] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [showWizard, setShowWizard] = useState(true);
  const [diagnostic, setDiagnostic] = useState<DiagnosticReport | null>(null);

  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [installStage, setInstallStage] = useState<InstallStage>('idle');
  const [apkMetadata, setApkMetadata] = useState<ApkMetadata | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [liveScreenUrl, setLiveScreenUrl] = useState<string | null>(null);
  const [autoSyncScreen, setAutoSyncScreen] = useState(false);
  const [syncingScreen, setSyncingScreen] = useState(false);
  const [deviceProfile, setDeviceProfile] = useState<DeviceProfile>(() =>
    localStorage.getItem(PROFILE_KEY) === 'xr' ? 'xr' : 'watch'
  );
  useEffect(() => localStorage.setItem(PROFILE_KEY, deviceProfile), [deviceProfile]);
  const [displays, setDisplays] = useState<DisplayInfo[]>([]);
  const [selectedDisplayId, setSelectedDisplayId] = useState<string | undefined>(undefined);

  const syncWatchScreen = useCallback(
    async (target?: string, wake = false, displayId?: string) => {
      setSyncingScreen(true);
      try {
        if (wake) {
          await tauriApi.sendKeyevent(224, target);
          await new Promise((resolve) => setTimeout(resolve, 600));
        }
        const dataUrl = await tauriApi.captureScreenshot(target, displayId ?? selectedDisplayId);
        setLiveScreenUrl(dataUrl);
      } catch (err) {
        if (wake) setDiagnostic(normalizeDiagnosticError(err, 'Capture device screen'));
      } finally {
        setSyncingScreen(false);
      }
    },
    [selectedDisplayId]
  );

  const loadWatchData = useCallback(async (target?: string, initialCapture = false) => {
    try {
      const info = await tauriApi.getTelemetry(target);
      setTelemetry(info);
      setShowWizard(false);

      let activeDispId: string | undefined;
      try {
        const dispList = await tauriApi.getDisplays(target ?? info.target);
        setDisplays(dispList);
        if (dispList.length > 0) {
          const preferred = defaultDisplay(dispList) ?? dispList[0];
          const existingValid =
            selectedDisplayId && dispList.some((d) => d.id === selectedDisplayId);
          activeDispId = existingValid ? selectedDisplayId : preferred.id;
          setSelectedDisplayId(activeDispId);

          const m = info.model.toLowerCase();
          if (
            dispList.length > 1 ||
            m.includes('neckband') ||
            m.includes('v1231') ||
            m.includes('viture') ||
            m.includes('xr') ||
            m.includes('glass') ||
            m.includes('xreal') ||
            m.includes('rokid')
          ) {
            setDeviceProfile('xr');
          }
        }
      } catch {
        // ignore display enumeration error
      }

      if (initialCapture) {
        setLiveScreenUrl(null);
        await syncWatchScreen(target ?? info.target, true, activeDispId);
      }
      if (info.target.includes(':')) {
        const [ip, portStr] = info.target.split(':');
        const port = Number(portStr);
        if (ip && port) {
          tauriApi
            .saveWatchProfile({
              model: info.model,
              ip,
              port,
              lastConnectedAt: Math.floor(Date.now() / 1000),
            })
            .catch(() => {});
        }
      }
      setAppsLoading(true);
      const pkgList = await tauriApi.listApps(target ?? info.target);
      setApps(pkgList);
    } catch (err) {
      setDiagnostic(normalizeDiagnosticError(err, 'Sync watch status'));
    } finally {
      setAppsLoading(false);
    }
  }, [syncWatchScreen]);

  // Notice when the device drops out, and when it comes back.
  const deviceTarget = telemetry?.target;
  const deviceModel = telemetry?.model;
  const deviceConnected = Boolean(telemetry?.connected);
  useEffect(() => {
    if (!deviceTarget || reconnecting) return;
    let cancelled = false;
    let missed = 0;
    const check = async () => {
      const state = await tauriApi.checkConnection(deviceTarget).catch(() => 'online' as const);
      if (cancelled) return;
      if (!deviceConnected) {
        if (state === 'online') {
          setDiagnostic((d) => (d?.code === DEVICE_LOST ? null : d));
          void tauriApi.notify('Device connected again', `${deviceModel} is back.`);
          await loadWatchData(deviceTarget);
          return;
        }
      } else if (state === 'online') {
        missed = 0;
      } else {
        // Silence can just mean a busy connection, so give it longer than a clear "not there".
        missed += state === 'gone' ? 3 : 2;
        if (missed >= 6) {
          setTelemetry((t) => (t?.target === deviceTarget ? { ...t, connected: false } : t));
          setDiagnostic({
            code: DEVICE_LOST,
            title: `${deviceModel} disconnected`,
            summary: 'WearSuite lost the connection. If you were recording, the video up to now is saved.',
            steps: [
              'Check that the device is switched on and on the same Wi-Fi as this PC.',
              'Check that Wireless debugging is still on, then press Reconnect.',
            ],
            technicalLog: `${deviceTarget}: ${state}`,
          });
          void tauriApi.notify(
            'Device disconnected',
            `WearSuite lost the connection to ${deviceModel}.`
          );
          return;
        }
      }
      timer = window.setTimeout(check, 4000);
    };
    let timer = window.setTimeout(check, 4000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [deviceTarget, deviceModel, deviceConnected, reconnecting, loadWatchData]);

  // Auto-reconnect on launch for previously paired watches
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let cancelled = false;
    (async () => {
      try {
        const saved = await tauriApi.getSavedWatches();
        if (saved.length === 0 || cancelled) return;
        const discovered = await tauriApi.scanWatches(2500);
        if (cancelled) return;
        const match = discovered.find(
          (w) => w.serviceType === 'connect' && saved.some((s) => s.ip === w.ip)
        );
        if (match) {
          await tauriApi.connectWatch(match.ip, match.port);
          if (!cancelled) await loadWatchData(`${match.ip}:${match.port}`, true);
        }
      } catch {
        // Silent fallback to onboarding wizard
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadWatchData]);

  // Periodically sync live watch screen into Dashboard mockup (streamed directly, no file left on watch)
  useEffect(() => {
    if (!telemetry?.connected || !autoSyncScreen || activeSection !== 'dashboard') return;
    const timer = setInterval(() => {
      syncWatchScreen(telemetry.target);
    }, 5000);
    return () => clearInterval(timer);
  }, [telemetry?.connected, telemetry?.target, autoSyncScreen, activeSection, syncWatchScreen]);

  const handleFileCandidate = useCallback(
    async (filePath: string) => {
      if (!SUPPORTED_EXT_RE.test(filePath)) {
        if (telemetry?.connected) {
          try {
            const remotePath = await tauriApi.pushFileToWatch(filePath, telemetry.target);
            setToastMessage(`Sent to watch: ${remotePath}`);
            setTimeout(() => setToastMessage(null), 4000);
          } catch (err) {
            setDiagnostic(normalizeDiagnosticError(err, 'Push file to watch'));
          }
          return;
        }
        setDiagnostic({
          code: 'UNSUPPORTED_FILE',
          title: 'Unsupported package file',
          summary: 'WearSuite installs .apk, .apkm, .xapk, and .apks files (or pushes media when connected).',
          steps: ['Select or drop a valid Wear OS APK or split bundle file.'],
          technicalLog: `Rejected file: ${filePath}`,
        });
        return;
      }

      try {
        const meta = await tauriApi.inspectApk(filePath);
        setApkMetadata(meta);
        setInstallStage('confirm');
      } catch (err) {
        setDiagnostic(normalizeDiagnosticError(err, 'Inspect APK'));
      }
    },
    [telemetry?.connected, telemetry?.target]
  );

  useEffect(() => {
    let unlisten: (() => void) | undefined;

    if (isTauriRuntime()) {
      getCurrentWebview()
        .onDragDropEvent((event) => {
          if (event.payload.type === 'enter' || event.payload.type === 'over') {
            setIsDraggingOver(true);
          } else if (event.payload.type === 'leave') {
            setIsDraggingOver(false);
          } else if (event.payload.type === 'drop') {
            setIsDraggingOver(false);
            const first = event.payload.paths?.[0];
            if (first) handleFileCandidate(first);
          }
        })
        .then((fn) => {
          unlisten = fn;
        })
        .catch(() => {});
    }

    const onDragOver = (e: DragEvent) => {
      e.preventDefault();
      if (!isTauriRuntime()) setIsDraggingOver(true);
    };
    const onDragLeave = (e: DragEvent) => {
      if (!isTauriRuntime() && e.relatedTarget === null) setIsDraggingOver(false);
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      if (!isTauriRuntime()) {
        setIsDraggingOver(false);
        const file = e.dataTransfer?.files?.[0];
        if (file) handleFileCandidate(file.name);
      }
    };

    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      unlisten?.();
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [handleFileCandidate]);

  const handleBrowseApk = async () => {
    if (isTauriRuntime()) {
      const selected = await open({
        multiple: false,
        filters: [{ name: 'Android Packages', extensions: ['apk', 'apkm', 'xapk', 'apks'] }],
      });
      if (typeof selected === 'string') {
        handleFileCandidate(selected);
      }
      return;
    }

    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.apk,.apkm,.xapk,.apks';
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) handleFileCandidate(file.name);
    };
    input.click();
  };

  const handleConfirmInstall = async () => {
    if (!apkMetadata) return;
    setInstallStage('transferring');
    try {
      const stageTimer = setTimeout(() => setInstallStage('installing'), 550);
      await tauriApi.installApk(apkMetadata.filePath, telemetry?.target);
      clearTimeout(stageTimer);
      setInstallStage('ready');
      await loadWatchData(telemetry?.target);
    } catch (err) {
      setInstallStage('error');
      setDiagnostic(normalizeDiagnosticError(err, 'Install APK'));
    }
  };

  const handleReconnect = async () => {
    setReconnecting(true);
    try {
      const discovered = await tauriApi.scanWatches(3000);
      const connectCandidate = discovered.find((w) => w.serviceType === 'connect');
      if (connectCandidate) {
        const target = `${connectCandidate.ip}:${connectCandidate.port}`;
        await tauriApi.connectWatch(connectCandidate.ip, connectCandidate.port);
        await loadWatchData(target, true);
      } else if (telemetry?.target) {
        const [ip, portStr] = telemetry.target.split(':');
        await tauriApi.connectWatch(ip, Number(portStr));
        await loadWatchData(telemetry.target, true);
      } else {
        setShowWizard(true);
      }
    } catch (err) {
      setDiagnostic(normalizeDiagnosticError(err, 'Reconnect watch'));
    } finally {
      setReconnecting(false);
    }
  };

  const handleDisconnect = async () => {
    try {
      await tauriApi.disconnectWatch(telemetry?.target);
      setTelemetry(null);
      setApps([]);
      setLiveScreenUrl(null);
      setShowWizard(true);
    } catch (err) {
      setDiagnostic(normalizeDiagnosticError(err, 'Disconnect watch'));
    }
  };

  const handleBrowseMedia = async () => {
    if (isTauriRuntime()) {
      const selected = await open({ multiple: false });
      if (typeof selected === 'string') {
        handleFileCandidate(selected);
      }
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) handleFileCandidate(file.name);
    };
    input.click();
  };

  const storagePercent =
    telemetry && telemetry.storageTotalMb > 0
      ? Math.round((telemetry.storageUsedMb / telemetry.storageTotalMb) * 100)
      : 0;

  return (
    <div className="min-h-screen flex bg-[#0b0d12] text-slate-100">
      <Sidebar
        activeSection={activeSection}
        onSelect={setActiveSection}
        deviceProfile={deviceProfile}
        isConnected={Boolean(telemetry?.connected)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 px-6 border-b border-[#252c3b] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-4">
            <div className="text-sm font-semibold text-slate-200 capitalize">
              {activeSection === 'apps'
                ? 'Installed Apps'
                : activeSection === 'watchfaces'
                ? 'OEM Watchfaces'
                : activeSection === 'install'
                ? 'Install APK & Split Bundles'
                : activeSection === 'controls'
                ? deviceProfile === 'xr'
                  ? 'Neckband Controls'
                  : 'Watch Controls'
                : 'Dashboard'}
            </div>

            {/* Always-visible Dynamic Device Profile Switcher */}
            <div className="inline-flex items-center p-0.5 rounded-xl bg-[#151922] border border-[#252c3b]">
              <button
                onClick={() => setDeviceProfile('watch')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                  deviceProfile === 'watch'
                    ? 'bg-[#0381fe] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Watch className="w-3 h-3" />
                Galaxy Watch
              </button>
              <button
                onClick={() => setDeviceProfile('xr')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                  deviceProfile === 'xr'
                    ? 'bg-[#0381fe] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Glasses className="w-3 h-3" />
                XR / Neckband
              </button>
            </div>
          </div>

          <WatchStatusPill
            deviceProfile={deviceProfile}
            telemetry={telemetry}
            reconnecting={reconnecting}
            onReconnect={handleReconnect}
            onDisconnect={handleDisconnect}
            onStartPairing={() => {
              setActiveSection('dashboard');
              setShowWizard(true);
            }}
          />
        </header>

        <main className="flex-1 overflow-y-auto p-6">
          <div className="max-w-5xl mx-auto">
            {toastMessage && (
              <div className="rounded-2xl bg-emerald-500/15 border border-emerald-500/30 px-4 py-3 mb-4 text-xs font-medium text-emerald-300 flex items-center gap-2">
                <NotoEmoji code="2705" fallback="✅" size={18} />
                <span>{toastMessage}</span>
              </div>
            )}
            {diagnostic && (
              <DiagnosticBanner report={diagnostic} onDismiss={() => setDiagnostic(null)} />
            )}

            {activeSection === 'dashboard' && (
              <>
                {showWizard || !telemetry?.connected ? (
                  <OnboardingWizard
                    deviceProfile={deviceProfile}
                    onConnected={(target) => loadWatchData(target, true)}
                    onError={(report) => setDiagnostic(report)}
                  />
                ) : (
                  <div className="space-y-5">
                    <div className="rounded-[22px] bg-[#151922] border border-[#252c3b] p-6 flex flex-wrap items-center justify-between gap-6">
                      <div className="flex flex-wrap items-center gap-6">
                        {/* Live Device Mockup (Circular Watch OR Widescreen XR / Neckband) */}
                        {deviceProfile === 'watch' ? (
                          <div className="relative w-52 h-52 shrink-0 select-none drop-shadow-[0_14px_30px_rgba(0,0,0,0.65)]">
                            <div className="absolute inset-0 flex items-center justify-center">
                              <div className="w-[54%] h-[54%] rounded-full bg-[#080a0f] overflow-hidden flex flex-col items-center justify-center text-center">
                                {liveScreenUrl ? (
                                  <img
                                    src={liveScreenUrl}
                                    alt="Live watch screen"
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <div className="px-2.5">
                                    <span className="text-[9px] font-semibold uppercase tracking-wider text-emerald-400">
                                      Connected
                                    </span>
                                    <div className="text-2xl font-bold text-white leading-tight mt-1">
                                      {telemetry.batteryLevel}%
                                    </div>
                                    <span className="text-[9px] text-slate-400 mt-0.5 truncate block max-w-full">
                                      {telemetry.isCharging ? 'Charging on puck' : 'On battery'}
                                    </span>
                                  </div>
                                )}
                              </div>
                            </div>
                            <img
                              src={watchMockupImg}
                              alt={telemetry.model}
                              className="relative z-10 w-full h-full object-contain pointer-events-none"
                            />
                          </div>
                        ) : (
                          <div className="w-72 h-40 shrink-0 rounded-[22px] bg-[#080a0f] border-2 border-[#2b3446] shadow-[0_14px_30px_rgba(0,0,0,0.65)] overflow-hidden relative flex items-center justify-center">
                            {liveScreenUrl ? (
                              <img
                                src={liveScreenUrl}
                                alt="Live XR viewport"
                                className="w-full h-full object-contain"
                              />
                            ) : (
                              <div className="text-center px-4">
                                <Glasses className="w-7 h-7 text-[#0381fe] mx-auto mb-1.5" />
                                <div className="text-xs font-semibold text-white">XR / Neckband Viewport</div>
                                <div className="text-[11px] text-slate-400 mt-0.5">
                                  Battery {telemetry.batteryLevel}%
                                </div>
                              </div>
                            )}
                            <span className="absolute top-2 left-2.5 text-[9px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-black/70 text-[#0381fe] border border-[#0381fe]/30">
                              XR View
                            </span>
                          </div>
                        )}

                        <div>
                          {/* Device Profile Switcher + Display Selector */}
                          <div className="flex flex-wrap items-center gap-2 mb-2.5">
                            <div className="inline-flex items-center p-0.5 rounded-xl bg-[#0e1118] border border-[#252c3b]">
                              <button
                                onClick={() => setDeviceProfile('watch')}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                                  deviceProfile === 'watch'
                                    ? 'bg-[#0381fe] text-white'
                                    : 'text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                <Watch className="w-3 h-3" />
                                Galaxy Watch
                              </button>
                              <button
                                onClick={() => setDeviceProfile('xr')}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                                  deviceProfile === 'xr'
                                    ? 'bg-[#0381fe] text-white'
                                    : 'text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                <Glasses className="w-3 h-3" />
                                XR / Neckband
                              </button>
                            </div>

                            {displays.length > 1 && (
                              <select
                                value={selectedDisplayId ?? displays[0].id}
                                onChange={(e) => {
                                  const id = e.target.value;
                                  setSelectedDisplayId(id);
                                  syncWatchScreen(telemetry.target, false, id);
                                }}
                                className="px-2.5 py-1 rounded-xl bg-[#0e1118] border border-[#252c3b] text-[11px] font-medium text-slate-200 focus:outline-none focus:border-[#0381fe]"
                              >
                                {displays.map((d) => (
                                  <option key={d.id} value={d.id}>
                                    {d.label}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>

                          <h2 className="text-2xl font-bold text-white">{telemetry.model}</h2>
                          <p className="text-xs text-slate-400 mt-1">
                            {telemetry.androidVersion} • <code className="text-slate-300">{telemetry.target}</code>
                          </p>
                          <div className="mt-3 flex flex-wrap items-center gap-2">
                            <button
                              onClick={() => syncWatchScreen(telemetry.target, true)}
                              disabled={syncingScreen}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#1c222e] hover:bg-[#252c3b] text-[11px] font-medium text-slate-200 disabled:opacity-50"
                            >
                              <RefreshCw className={`w-3 h-3 ${syncingScreen ? 'animate-spin text-[#0381fe]' : ''}`} />
                              {syncingScreen ? 'Syncing...' : 'Sync Screen'}
                            </button>
                            <button
                              onClick={() => setAutoSyncScreen((v) => !v)}
                              className={`px-3 py-1.5 rounded-xl text-[11px] font-medium transition-colors ${
                                autoSyncScreen
                                  ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                                  : 'bg-[#1c222e] text-slate-400'
                              }`}
                            >
                              Auto-Sync: {autoSyncScreen ? 'ON (5s)' : 'OFF'}
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5">
                        <button
                          onClick={handleBrowseApk}
                          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[#0381fe] hover:bg-[#1a8eff] text-xs font-semibold text-white"
                        >
                          <UploadCloud className="w-4 h-4" />
                          Sideload APK
                        </button>
                        <button
                          onClick={() => setActiveSection('apps')}
                          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[#1c222e] hover:bg-[#252c3b] text-xs font-medium text-slate-200"
                        >
                          <Package className="w-4 h-4" />
                          Manage Apps
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div className="rounded-[22px] bg-[#151922] border border-[#252c3b] p-5">
                        <div className="flex items-center justify-between text-xs text-slate-400">
                          <span>Battery</span>
                          <NotoEmoji
                            code={telemetry.isCharging ? '26a1' : '1f50b'}
                            fallback={telemetry.isCharging ? '⚡' : '🔋'}
                            size={22}
                          />
                        </div>
                        <div className="text-3xl font-bold text-white mt-2">
                          {telemetry.batteryLevel}%
                        </div>
                        <p className="text-xs text-slate-400 mt-1">
                          {!telemetry.isCharging
                            ? 'On battery'
                            : deviceProfile === 'xr'
                            ? 'Charging'
                            : 'Charging on puck'}
                        </p>
                      </div>

                      <div className="rounded-[22px] bg-[#151922] border border-[#252c3b] p-5">
                        <div className="flex items-center justify-between text-xs text-slate-400">
                          <span>Internal Storage</span>
                          <HardDrive className="w-4 h-4 text-[#0381fe]" />
                        </div>
                        <div className="text-3xl font-bold text-white mt-2">
                          {(telemetry.storageFreeMb / 1024).toFixed(1)} GB{' '}
                          <span className="text-sm font-normal text-slate-400">free</span>
                        </div>
                        <div className="mt-3 h-2 rounded-full bg-[#0e1118] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#0381fe]"
                            style={{ width: `${storagePercent}%` }}
                          />
                        </div>
                      </div>

                      <div className="rounded-[22px] bg-[#151922] border border-[#252c3b] p-5">
                        <div className="flex items-center justify-between text-xs text-slate-400">
                          <span>3rd-Party Apps</span>
                          <Package className="w-4 h-4 text-sky-400" />
                        </div>
                        <div className="text-3xl font-bold text-white mt-2">
                          {telemetry.userAppCount}
                        </div>
                        <p className="text-xs text-slate-400 mt-1">
                          Play Store & sideloaded APKs
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}

            {activeSection === 'apps' && (
              <AppManager
                target={telemetry?.target}
                apps={apps}
                loading={appsLoading}
                onRefresh={() => loadWatchData(telemetry?.target)}
                onError={(report) => setDiagnostic(report)}
              />
            )}

            {activeSection === 'watchfaces' && (
              <OemWatchfaces
                key={telemetry?.target ?? 'disconnected'}
                target={telemetry?.target}
                installedApps={apps}
                isConnected={Boolean(telemetry?.connected)}
                onSelectFileForInstall={handleFileCandidate}
                onBrowseLocalFile={handleBrowseApk}
                onError={(report) => setDiagnostic(report)}
              />
            )}

            {activeSection === 'install' && (
              <div className="rounded-[22px] bg-[#151922] border border-[#252c3b] p-10 text-center">
                <div className="w-16 h-16 rounded-3xl bg-[#0381fe]/15 text-[#0381fe] flex items-center justify-center mx-auto mb-4">
                  <UploadCloud className="w-8 h-8" />
                </div>
                <h2 className="text-xl font-bold text-white">Install APK or Split Bundle</h2>
                <p className="text-sm text-slate-400 max-w-md mx-auto mt-2">
                  Drag and drop any <code className="text-slate-200">.apk</code>,{' '}
                  <code className="text-slate-200">.apkm</code>,{' '}
                  <code className="text-slate-200">.xapk</code>, or{' '}
                  <code className="text-slate-200">.apks</code> anywhere in the window, or browse
                  from disk.
                </p>
                <button
                  onClick={handleBrowseApk}
                  className="mt-6 inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-[#0381fe] hover:bg-[#1a8eff] text-sm font-semibold text-white"
                >
                  Choose Package File
                </button>
              </div>
            )}

            {/* Stays loaded in other sections so a running recording is not lost. */}
            <div hidden={activeSection !== 'controls'}>
              <WatchControls
                target={telemetry?.target}
                model={telemetry?.model}
                isConnected={Boolean(telemetry?.connected)}
                deviceProfile={deviceProfile}
                onChangeProfile={setDeviceProfile}
                displays={displays}
                onDisplaysChange={setDisplays}
                selectedDisplayId={selectedDisplayId}
                onSelectDisplayId={setSelectedDisplayId}
                onPushMedia={handleBrowseMedia}
                onError={(report) => setDiagnostic(report)}
              />
            </div>
          </div>
        </main>
      </div>

      <GlobalDropOverlay
        isDraggingOver={isDraggingOver}
        stage={installStage}
        metadata={apkMetadata}
        onConfirmInstall={handleConfirmInstall}
        onClose={() => {
          setInstallStage('idle');
          setApkMetadata(null);
        }}
      />
    </div>
  );
}
