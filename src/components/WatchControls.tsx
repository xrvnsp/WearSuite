import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Camera,
  Circle,
  Dot,
  Download,
  FolderUp,
  Gauge,
  Glasses,
  Home,
  Monitor,
  Power,
  RotateCcw,
  Square,
  Sun,
  Video,
  Volume2,
  VolumeX,
  Watch,
} from 'lucide-react';
import type {
  DeviceProfile,
  DiagnosticReport,
  DisplayInfo,
  RecordingFps,
  RecordingResult,
  WatchTweaks,
} from '../types';
import { displayToRecord } from '../lib/displays';
import { normalizeDiagnosticError, tauriApi } from '../lib/tauriApi';
import { NotoEmoji } from './NotoEmoji';
import watchMockupImg from '../assets/watch-mockup.png';

interface WatchControlsProps {
  target?: string;
  model?: string;
  isConnected: boolean;
  deviceProfile: DeviceProfile;
  onChangeProfile: (profile: DeviceProfile) => void;
  displays: DisplayInfo[];
  onDisplaysChange: (displays: DisplayInfo[]) => void;
  selectedDisplayId?: string;
  onSelectDisplayId: (id: string) => void;
  onPushMedia: () => void;
  onError: (report: DiagnosticReport) => void;
}

const FPS_KEY = 'wearsuite.recordingFps';

const GLASSES_ASLEEP: DiagnosticReport = {
  code: 'GLASSES_ASLEEP',
  title: 'The glasses are asleep',
  summary: 'The glasses screen is off, so there is nothing to record yet.',
  steps: [
    'Put the glasses on and wait until you can see the picture in them.',
    'Check that the cable to the neckband is plugged in.',
    'Press Start Recording again.',
  ],
  technicalLog: 'The glasses are asleep. Put them on, then press Start Recording again.',
};

export function WatchControls({
  target,
  model,
  isConnected,
  deviceProfile,
  onChangeProfile,
  displays,
  onDisplaysChange,
  selectedDisplayId,
  onSelectDisplayId,
  onPushMedia,
  onError,
}: WatchControlsProps) {
  const [screenshotUrl, setScreenshotUrl] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [tweaks, setTweaks] = useState<WatchTweaks>({ density: null, animationScale: 1.0 });
  const [tweakBusy, setTweakBusy] = useState(false);

  const [isRecording, setIsRecording] = useState(false);
  const [recordingBusy, setRecordingBusy] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [lastRecording, setLastRecording] = useState<RecordingResult | null>(null);
  const [tearFreeCopy, setTearFreeCopy] = useState<RecordingResult | null>(null);
  const [tearProgress, setTearProgress] = useState<number | null>(null);
  const [recordingFps, setRecordingFps] = useState<RecordingFps>(() =>
    localStorage.getItem(FPS_KEY) === '30' ? 30 : 60
  );
  const [cropOneEye, setCropOneEye] = useState(true);
  const [recordingEngine, setRecordingEngine] = useState<string | null>(null);
  const [recordingNote, setRecordingNote] = useState<string | null>(null);
  const [recordingError, setRecordingError] = useState<string | null>(null);

  const recordingModeRef = useRef<'native' | 'fallback'>('native');
  const fallbackActiveRef = useRef(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const drawTickerRef = useRef<number | null>(null);
  const latestImgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    if (!isRecording) return;
    const timer = setInterval(() => {
      setRecordingSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isRecording]);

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
      const dataUrl = await tauriApi.captureScreenshot(target, selectedDisplayId);
      setScreenshotUrl(dataUrl);
    } catch (err) {
      onError(normalizeDiagnosticError(err, 'Capture device screenshot'));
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
      a.download = `wearsuite-mockup-${Date.now()}.png`;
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

  const startFallbackRecorder = async (displayId?: string) => {
    const canvas = document.createElement('canvas');
    canvas.width = 450;
    canvas.height = 450;
    canvas.style.position = 'fixed';
    canvas.style.left = '-9999px';
    canvas.style.top = '-9999px';
    canvas.style.pointerEvents = 'none';
    document.body.appendChild(canvas);

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      canvas.remove();
      throw new Error('Canvas 2D context unavailable');
    }

    const loadImg = (src: string) =>
      new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = src;
      });

    // Grab first real frame to lock the exact device aspect ratio (Watch 1:1 or XR One-Eye 16:9)
    let useLeftEyeCrop = false;
    try {
      const firstUrl = await tauriApi.captureScreenshot(target, displayId);
      setScreenshotUrl(firstUrl);
      const firstImg = await loadImg(firstUrl);
      const isSbs = firstImg.naturalWidth / Math.max(1, firstImg.naturalHeight) >= 2.4;
      useLeftEyeCrop = deviceProfile === 'xr' && cropOneEye && isSbs;
      const srcW = useLeftEyeCrop ? Math.floor(firstImg.naturalWidth / 2) : firstImg.naturalWidth;
      const srcH = firstImg.naturalHeight;
      const maxDim = 1280;
      const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
      canvas.width = Math.max(2, Math.round((srcW * scale) / 2) * 2);
      canvas.height = Math.max(2, Math.round((srcH * scale) / 2) * 2);
      latestImgRef.current = firstImg;
      ctx.drawImage(firstImg, 0, 0, srcW, srcH, 0, 0, canvas.width, canvas.height);
    } catch {
      ctx.fillStyle = '#080a0f';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    const stream = canvas.captureStream(0);
    const videoTrack = stream.getVideoTracks()[0] as MediaStreamTrack & {
      requestFrame?: () => void;
    };
    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
      ? 'video/webm;codecs=vp8'
      : 'video/webm';
    const recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: 3_000_000,
    });
    recordedChunksRef.current = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) recordedChunksRef.current.push(e.data);
    };
    recorder.start(250);
    mediaRecorderRef.current = recorder;
    fallbackActiveRef.current = true;

    const pushFrame = () => {
      const img = latestImgRef.current;
      if (img) {
        const srcW = useLeftEyeCrop ? Math.floor(img.naturalWidth / 2) : img.naturalWidth;
        const srcH = img.naturalHeight;
        ctx.drawImage(img, 0, 0, srcW, srcH, 0, 0, canvas.width, canvas.height);
      }
      videoTrack?.requestFrame?.();
    };

    pushFrame();

    // Capture fresh frames continuously (only requesting MediaRecorder frames when drawn)
    (async () => {
      while (fallbackActiveRef.current) {
        try {
          const dataUrl = await tauriApi.captureScreenshot(target, displayId);
          if (!fallbackActiveRef.current) break;
          setScreenshotUrl(dataUrl);
          const img = await loadImg(dataUrl);
          latestImgRef.current = img;
          pushFrame();
        } catch {
          await new Promise((r) => setTimeout(r, 100));
        }
      }
      canvas.remove();
    })();
  };

  const stopFallbackRecorder = async (): Promise<RecordingResult> => {
    fallbackActiveRef.current = false;
    if (drawTickerRef.current !== null) {
      clearInterval(drawTickerRef.current);
      drawTickerRef.current = null;
    }
    const recorder = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    if (!recorder) {
      throw new Error('No active fallback recorder');
    }

    await new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
      recorder.stop();
    });

    const blob = new Blob(recordedChunksRef.current, { type: 'video/webm' });
    recordedChunksRef.current = [];
    const buffer = await blob.arrayBuffer();
    return tauriApi.saveRecordingFile(new Uint8Array(buffer), 'webm');
  };

  const handleToggleRecording = async () => {
    setRecordingBusy(true);
    try {
      if (!isRecording) {
        setLastRecording(null);
        setTearFreeCopy(null);
        setRecordingNote(null);
        setRecordingError(null);
        setRecordingEngine(null);
        setRecordingSeconds(0);
        let activeDisp = displays.find((d) => d.id === selectedDisplayId) ?? displays[0];
        if (deviceProfile === 'xr') {
          // The glasses come and go as they sleep and wake, so the list read on connect may be out of date.
          const current = await tauriApi.getDisplays(target);
          const chosen = displayToRecord(current, displays, selectedDisplayId, model);
          onDisplaysChange(current);
          if (!chosen) throw GLASSES_ASLEEP;
          activeDisp = chosen;
          onSelectDisplayId(chosen.id);
        }
        const startInfo = await tauriApi.startRecording(
          target,
          activeDisp?.id,
          activeDisp?.scrcpyId,
          deviceProfile === 'xr' && cropOneEye
        );
        setRecordingEngine(startInfo.engine);
        if (startInfo.note) {
          setRecordingNote(startInfo.note);
        }
        if (startInfo.useNative) {
          recordingModeRef.current = 'native';
        } else {
          recordingModeRef.current = 'fallback';
          await startFallbackRecorder(activeDisp?.id);
        }
        setIsRecording(true);
      } else {
        const res =
          recordingModeRef.current === 'native'
            ? await tauriApi.stopRecording()
            : await stopFallbackRecorder();
        setIsRecording(false);
        setLastRecording(res);
        if (deviceProfile === 'xr' && recordingFps === 30 && res.localPath.endsWith('.mp4')) {
          setTearProgress(0);
          try {
            setTearFreeCopy(await tauriApi.removeRecordingTearing(res.localPath, setTearProgress));
          } catch (err) {
            const { technicalLog } = normalizeDiagnosticError(err);
            setRecordingError(`The 60 fps video is saved, but the 30 fps copy failed.\n${technicalLog}`);
          } finally {
            setTearProgress(null);
          }
        }
      }
    } catch (err) {
      fallbackActiveRef.current = false;
      setIsRecording(false);
      const report = normalizeDiagnosticError(err, isRecording ? 'Stop recording' : 'Start recording');
      setRecordingError(report.technicalLog || report.summary);
      onError(report);
    } finally {
      setRecordingBusy(false);
    }
  };

  // If the device drops out mid-recording, save what was recorded so far.
  useEffect(() => {
    if (!isConnected && isRecording && !recordingBusy) void handleToggleRecording();
  }, [isConnected, isRecording, recordingBusy]);

  const formatDuration = (secs: number) => {
    const mins = Math.floor(secs / 60)
      .toString()
      .padStart(2, '0');
    const rem = (secs % 60).toString().padStart(2, '0');
    return `${mins}:${rem}`;
  };

  return (
    <div className="space-y-5">
      {/* Screenshot & Mockup Export */}
      <div className="rounded-[22px] bg-[#151922] border border-[#252c3b] p-6 flex flex-wrap items-center justify-between gap-6">
        <div className="flex flex-wrap items-center gap-5">
          {deviceProfile === 'watch' ? (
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
          ) : (
            <div className="w-60 h-32 shrink-0 rounded-[18px] bg-[#080a0f] border-2 border-[#2b3446] overflow-hidden flex items-center justify-center">
              {screenshotUrl ? (
                <img
                  src={screenshotUrl}
                  alt="XR viewport screenshot"
                  className="w-full h-full object-contain"
                />
              ) : (
                <NotoEmoji code="1f4f8" fallback="📸" size={28} />
              )}
            </div>
          )}

          <div>
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <div className="inline-flex items-center p-0.5 rounded-xl bg-[#0e1118] border border-[#252c3b]">
                <button
                  onClick={() => onChangeProfile('watch')}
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
                  onClick={() => onChangeProfile('xr')}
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

              {displays.length > 0 && (
                <select
                  value={selectedDisplayId ?? displays[0].id}
                  onChange={(e) => onSelectDisplayId(e.target.value)}
                  className="px-2.5 py-1 rounded-xl bg-[#0e1118] border border-[#252c3b] text-[11px] font-medium text-slate-200 focus:outline-none focus:border-[#0381fe]"
                  title="Select which Android display to capture & record"
                >
                  {displays.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.label}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Camera className="w-4 h-4 text-[#0381fe]" />
              {deviceProfile === 'watch'
                ? 'Watch Screenshot & Mockup Export'
                : 'XR Viewport Capture & Export'}
            </h3>
            <p className="text-xs text-slate-400 mt-1 max-w-md">
              {deviceProfile === 'watch'
                ? 'Capture your watch screen over Wi-Fi and export either the raw PNG or framed inside the Galaxy Watch mockup.'
                : 'Put the glasses on, then capture or record. Recording finds the glasses by itself.'}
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
                  {deviceProfile === 'watch' && (
                    <button
                      onClick={handleDownloadFramedMockup}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1c222e] hover:bg-[#252c3b] text-xs font-medium text-slate-200"
                    >
                      <Download className="w-3.5 h-3.5 text-emerald-400" />
                      Save Mockup PNG
                    </button>
                  )}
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

      {/* Watch Screen Recording */}
      <div className="rounded-[22px] bg-[#151922] border border-[#252c3b] p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-4">
          <div
            className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
              isRecording ? 'bg-rose-500/20 text-rose-400' : 'bg-[#0381fe]/15 text-[#0381fe]'
            }`}
          >
            <Video className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <h3 className="text-base font-bold text-white">
                {deviceProfile === 'xr' ? 'Glasses Recording' : 'Watch Screen Recording'}
              </h3>
              {isRecording && (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-rose-500/20 text-rose-400">
                  <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" />
                  REC {formatDuration(recordingSeconds)}
                  {recordingEngine ? ` · ${recordingEngine.toUpperCase()}` : ''}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-1 max-w-xl">
              Records smooth 30–60 FPS hardware MP4 video via bundled{' '}
              <code className="text-slate-300">scrcpy</code> directly to your PC Videos folder with
              no time limit and zero temp files on the device.
            </p>
            {recordingNote && (
              <p className="text-[11px] text-amber-300 mt-1.5 font-mono break-all">
                Fallback note: {recordingNote}
              </p>
            )}
            {recordingError && (
              <p className="text-[11px] text-rose-400 mt-1.5 font-mono break-all whitespace-pre-wrap">
                {recordingError}
              </p>
            )}
            {deviceProfile === 'xr' && (
              <label className="mt-2.5 inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={cropOneEye}
                  disabled={isRecording}
                  onChange={(e) => setCropOneEye(e.target.checked)}
                  className="rounded border-[#252c3b] bg-[#0e1118] text-[#0381fe] focus:ring-[#0381fe]"
                />
                <span>Crop One Eye (16:9 single-eye video for SBS stereo XR displays)</span>
              </label>
            )}
            {deviceProfile === 'xr' && (
              <div className="mt-2.5 flex flex-wrap items-center gap-2.5 text-xs text-slate-300">
                <div className="inline-flex items-center p-0.5 rounded-xl bg-[#0e1118] border border-[#252c3b]">
                  {([60, 30] as const).map((fps) => (
                    <button
                      key={fps}
                      disabled={isRecording || recordingBusy}
                      onClick={() => {
                        setRecordingFps(fps);
                        localStorage.setItem(FPS_KEY, String(fps));
                      }}
                      aria-pressed={recordingFps === fps}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors disabled:opacity-60 ${
                        recordingFps === fps
                          ? 'bg-[#0381fe] text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {fps} fps
                    </button>
                  ))}
                </div>
                <span className="text-slate-400">
                  {recordingFps === 60
                    ? 'Smoothest, but fast head turns can show tearing.'
                    : 'No tearing. Takes about half the video’s length to finish after you stop.'}
                </span>
              </div>
            )}
            {lastRecording && (
              <p className="text-xs text-emerald-400 mt-2 font-mono break-all">
                Saved ({(lastRecording.fileSizeBytes / (1000 * 1000)).toFixed(1)} MB):{' '}
                {lastRecording.localPath}
              </p>
            )}
            {tearFreeCopy && (
              <p className="text-xs text-emerald-400 mt-1 font-mono break-all">
                Saved without tearing ({(tearFreeCopy.fileSizeBytes / (1000 * 1000)).toFixed(1)} MB):{' '}
                {tearFreeCopy.localPath}
              </p>
            )}
          </div>
        </div>

        <button
          disabled={(!isConnected && !isRecording) || recordingBusy}
          onClick={handleToggleRecording}
          className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl text-xs font-semibold transition-colors disabled:opacity-40 ${
            isRecording
              ? 'bg-rose-500 hover:bg-rose-400 text-white'
              : 'bg-[#0381fe] hover:bg-[#1a8eff] text-white'
          }`}
        >
          {isRecording ? (
            <>
              <Square className="w-3.5 h-3.5 fill-current" />
              {recordingBusy ? 'Saving...' : 'Stop & Save'}
            </>
          ) : (
            <>
              <Circle className="w-3.5 h-3.5 fill-rose-400 text-rose-400" />
              {tearProgress !== null
                ? `Removing tearing… ${tearProgress}%`
                : recordingBusy
                ? 'Starting...'
                : 'Start Recording'}
            </>
          )}
        </button>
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

      {/* Virtual Touch & Swipe Pad */}
      <div className="rounded-[22px] bg-[#151922] border border-[#252c3b] p-5 flex flex-wrap items-center justify-between gap-6">
        <div>
          <h3 className="text-sm font-bold text-white">Virtual Touch &amp; Swipe Pad</h3>
          <p className="text-xs text-slate-400 mt-1 max-w-md">
            Navigate tiles, notifications, and app drawers directly from your PC while recording or
            taking screenshots.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2 w-36 shrink-0">
          <div />
          <button
            disabled={!isConnected}
            onClick={() =>
              sendControl('Swipe Up', () =>
                deviceProfile === 'watch'
                  ? tauriApi.sendSwipe(225, 360, 225, 100, 200, target)
                  : tauriApi.sendSwipe(960, 820, 960, 240, 220, target)
              )
            }
            className="h-10 rounded-xl bg-[#1c222e] hover:bg-[#0381fe] text-slate-200 hover:text-white flex items-center justify-center transition-colors disabled:opacity-40"
            title="Swipe Up"
          >
            <ArrowUp className="w-4 h-4" />
          </button>
          <div />

          <button
            disabled={!isConnected}
            onClick={() =>
              sendControl('Swipe Left', () =>
                deviceProfile === 'watch'
                  ? tauriApi.sendSwipe(360, 225, 100, 225, 200, target)
                  : tauriApi.sendSwipe(1440, 540, 480, 540, 220, target)
              )
            }
            className="h-10 rounded-xl bg-[#1c222e] hover:bg-[#0381fe] text-slate-200 hover:text-white flex items-center justify-center transition-colors disabled:opacity-40"
            title="Swipe Left"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <button
            disabled={!isConnected}
            onClick={() =>
              sendControl('Tap Center', () =>
                deviceProfile === 'watch'
                  ? tauriApi.sendSwipe(225, 225, 225, 225, 50, target)
                  : tauriApi.sendSwipe(960, 540, 960, 540, 50, target)
              )
            }
            className="h-10 rounded-xl bg-[#0381fe]/20 hover:bg-[#0381fe] text-[#0381fe] hover:text-white flex items-center justify-center transition-colors disabled:opacity-40"
            title="Tap Center"
          >
            <Dot className="w-6 h-6" />
          </button>
          <button
            disabled={!isConnected}
            onClick={() =>
              sendControl('Swipe Right', () =>
                deviceProfile === 'watch'
                  ? tauriApi.sendSwipe(100, 225, 360, 225, 200, target)
                  : tauriApi.sendSwipe(480, 540, 1440, 540, 220, target)
              )
            }
            className="h-10 rounded-xl bg-[#1c222e] hover:bg-[#0381fe] text-slate-200 hover:text-white flex items-center justify-center transition-colors disabled:opacity-40"
            title="Swipe Right"
          >
            <ArrowRight className="w-4 h-4" />
          </button>

          <div />
          <button
            disabled={!isConnected}
            onClick={() =>
              sendControl('Swipe Down', () =>
                deviceProfile === 'watch'
                  ? tauriApi.sendSwipe(225, 100, 225, 360, 200, target)
                  : tauriApi.sendSwipe(960, 240, 960, 820, 220, target)
              )
            }
            className="h-10 rounded-xl bg-[#1c222e] hover:bg-[#0381fe] text-slate-200 hover:text-white flex items-center justify-center transition-colors disabled:opacity-40"
            title="Swipe Down"
          >
            <ArrowDown className="w-4 h-4" />
          </button>
          <div />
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
