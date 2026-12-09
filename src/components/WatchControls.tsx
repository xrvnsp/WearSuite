import { useEffect, useState } from 'react';
import {
  Camera,
  Download,
  FolderUp,
  Gauge,
  Home,
  Monitor,
  Power,
  RotateCcw,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { DiagnosticReport, WatchTweaks } from '../types';
import { normalizeDiagnosticError, tauriApi } from '../lib/tauriApi';
import { NotoEmoji } from './NotoEmoji';
import watchMockupImg from '../assets/watch-mockup.png';

interface WatchControlsProps {
  target?: string;
  isConnected: boolean;
  onPushMedia: () => void;
  onError: (report: DiagnosticReport) => void;
}

export function WatchControls({
  target,
  isConnected,
  onPushMedia,
  onError,
}: WatchControlsProps) {
  const [screenshotUrl, setScreenshotUrl] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [tweaks, setTweaks] = useState<WatchTweaks>({ density: null, animationScale: 1.0 });
  const [tweakBusy, setTweakBusy] = useState(false);

  useEffect(() => {
    if (!isConnected) return;
    tauriApi
      .getWatchTweaks(target)
      .then(setTweaks)
      .catch(() => {});
  }, [isConnected, target]);

  const sendControl = async (label: string, fn: () => Promise<string>) => {
    try {
      await fn();
    } catch (err) {
      onError(normalizeDiagnosticError(err, label));
    }
  };

  const handleCapture = async () => {
    setCapturing(true);
    try {
      const dataUrl = await tauriApi.captureScreenshot(target);
      setScreenshotUrl(dataUrl);
    } catch (err) {
      onError(normalizeDiagnosticError(err, 'Capture watch screenshot'));
    } finally {
      setCapturing(false);
    }
  };

  const handleDownloadRaw = () => {
    if (!screenshotUrl) return;
    const a = document.createElement('a');
    a.href = screenshotUrl;
    a.download = `watch-screenshot-${Date.now()}.png`;
    a.click();
  };

  const handleDownloadFramedMockup = async () => {
    if (!screenshotUrl) return;
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 1024;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const loadImg = (src: string) =>
      new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = src;
      });

    try {
      const [screenImg, frameImg] = await Promise.all([
        loadImg(screenshotUrl),
        loadImg(watchMockupImg),
      ]);

      ctx.save();
      ctx.beginPath();
      ctx.arc(512, 512, 280, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(screenImg, 232, 232, 560, 560);
      ctx.restore();

      ctx.drawImage(frameImg, 0, 0, 1024, 1024);

      const a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = `wearbridge-mockup-${Date.now()}.png`;
      a.click();
    } catch {
      handleDownloadRaw();
    }
  };

  const handleSetDensity = async (density: number | null) => {
    setTweakBusy(true);
    try {
      await tauriApi.setWatchDensity(density, target);
      const updated = await tauriApi.getWatchTweaks(target);
      setTweaks(updated);
    } catch (err) {
      onError(normalizeDiagnosticError(err, 'Set display DPI'));
    } finally {
      setTweakBusy(false);
    }
  };

  const handleSetAnim = async (scale: number) => {
    setTweakBusy(true);
    try {
      await tauriApi.setAnimationScale(scale, target);
      setTweaks((prev) => ({ ...prev, animationScale: scale }));
    } catch (err) {
      onError(normalizeDiagnosticError(err, 'Set animation speed'));
    } finally {
      setTweakBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Screenshot & Mockup Export */}
      <div className="rounded-[22px] bg-[#151922] border border-[#252c3b] p-6 flex flex-wrap items-center justify-between gap-6">
        <div className="flex items-center gap-5">
          <div className="relative w-36 h-36 shrink-0 select-none">
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="w-[54%] h-[54%] rounded-full bg-[#080a0f] overflow-hidden flex items-center justify-center">
                {screenshotUrl ? (
                  <img
                    src={screenshotUrl}
                    alt="Watch screenshot"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <NotoEmoji code="1f4f8" fallback="📸" size={28} />
                )}
              </div>
            </div>
            <img
              src={watchMockupImg}
              alt="Watch frame"
              className="relative z-10 w-full h-full object-contain pointer-events-none"
            />
          </div>

          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Camera className="w-4 h-4 text-[#0381fe]" />
              Watch Screenshot &amp; Mockup Export
            </h3>
            <p className="text-xs text-slate-400 mt-1 max-w-md">
              Capture your watch screen over Wi-Fi and export either the raw PNG or framed inside
              the Galaxy Watch mockup.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <button
                disabled={!isConnected || capturing}
                onClick={handleCapture}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0381fe] hover:bg-[#1a8eff] text-xs font-semibold text-white disabled:opacity-40"
              >
                <Camera className="w-3.5 h-3.5" />
                {capturing ? 'Capturing...' : 'Capture Screen'}
              </button>

              {screenshotUrl && (
                <>
                  <button
                    onClick={handleDownloadFramedMockup}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1c222e] hover:bg-[#252c3b] text-xs font-medium text-slate-200"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-400" />
                    Save Mockup PNG
                  </button>
                  <button
                    onClick={handleDownloadRaw}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1c222e] hover:bg-[#252c3b] text-xs font-medium text-slate-200"
                  >
                    Save Raw PNG
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* DPI & Animation Tweaks + Media Push */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-[22px] bg-[#151922] border border-[#252c3b] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Monitor className="w-4 h-4 text-[#0381fe]" />
              Display DPI Scaling
            </div>
            <span className="text-xs font-mono text-slate-400">
              {tweaks.density ? `${tweaks.density} dpi` : 'Default'}
            </span>
          </div>
          <p className="text-xs text-slate-400">
            Lower DPI makes sideloaded phone apps fit circular watch screens without clipped buttons.
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            {[
              { label: 'Reset Default', val: null },
              { label: '240 dpi (Phone Apps)', val: 240 },
              { label: '280 dpi', val: 280 },
              { label: '320 dpi', val: 320 },
            ].map((opt) => (
              <button
                key={opt.label}
                disabled={!isConnected || tweakBusy}
                onClick={() => handleSetDensity(opt.val)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-colors disabled:opacity-40 ${
                  opt.val !== null && tweaks.density === opt.val
                    ? 'bg-[#0381fe] text-white'
                    : 'bg-[#1c222e] hover:bg-[#252c3b] text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-[22px] bg-[#151922] border border-[#252c3b] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Gauge className="w-4 h-4 text-[#0381fe]" />
              UI Animation Speed
            </div>
            <span className="text-xs font-mono text-slate-400">{tweaks.animationScale}x</span>
          </div>
          <p className="text-xs text-slate-400">
            Set One UI Watch transitions to 0.5x for snappier scrolling and app launches.
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            {[
              { label: '0.0x (Off)', val: 0.0 },
              { label: '0.5x (Snappy)', val: 0.5 },
              { label: '1.0x (Default)', val: 1.0 },
            ].map((opt) => (
              <button
                key={opt.label}
                disabled={!isConnected || tweakBusy}
                onClick={() => handleSetAnim(opt.val)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-colors disabled:opacity-40 ${
                  Math.abs(tweaks.animationScale - opt.val) < 0.05
                    ? 'bg-[#0381fe] text-white'
                    : 'bg-[#1c222e] hover:bg-[#252c3b] text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Hardware Keys & Media Push */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {[
          {
            label: 'Send Music / Media File',
            desc: 'Push MP3s, photos, or files to watch storage',
            icon: FolderUp,
            action: async () => {
              onPushMedia();
              return '';
            },
          },
          {
            label: 'Wake / Sleep Screen',
            desc: 'Toggle watch display (KEYCODE_POWER)',
            icon: Sun,
            action: () => tauriApi.sendKeyevent(26, target),
          },
          {
            label: 'Home Button',
            desc: 'Return to watch face (KEYCODE_HOME)',
            icon: Home,
            action: () => tauriApi.sendKeyevent(3, target),
          },
          {
            label: 'Back Button',
            desc: 'Navigate back one screen (KEYCODE_BACK)',
            icon: RotateCcw,
            action: () => tauriApi.sendKeyevent(4, target),
          },
          {
            label: 'Volume Up',
            desc: 'Increase media/ring volume',
            icon: Volume2,
            action: () => tauriApi.sendKeyevent(24, target),
          },
          {
            label: 'Volume Down',
            desc: 'Decrease media/ring volume',
            icon: VolumeX,
            action: () => tauriApi.sendKeyevent(25, target),
          },
          {
            label: 'Reboot Watch',
            desc: 'Restart Wear OS cleanly',
            icon: Power,
            danger: true,
            action: () => tauriApi.rebootWatch(target),
          },
        ].map((ctrl) => {
          const Icon = ctrl.icon;
          return (
            <button
              key={ctrl.label}
              disabled={!isConnected}
              onClick={() => sendControl(ctrl.label, ctrl.action)}
              className="text-left rounded-[22px] bg-[#151922] border border-[#252c3b] hover:border-[#0381fe]/60 p-5 transition-all disabled:opacity-40"
            >
              <div
                className={`w-10 h-10 rounded-2xl flex items-center justify-center mb-3 ${
                  ctrl.danger
                    ? 'bg-rose-500/15 text-rose-400'
                    : 'bg-[#0381fe]/15 text-[#0381fe]'
                }`}
              >
                <Icon className="w-5 h-5" />
              </div>
              <div className="text-sm font-semibold text-white">{ctrl.label}</div>
              <div className="text-xs text-slate-400 mt-1">{ctrl.desc}</div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
