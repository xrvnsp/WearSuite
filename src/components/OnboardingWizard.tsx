import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Glasses, Radar, RefreshCw, Watch, Wifi } from 'lucide-react';
import type { DeviceProfile, DiagnosticReport, DiscoveredWatch, OnboardingStep } from '../types';
import { normalizeDiagnosticError, tauriApi } from '../lib/tauriApi';
import { CircularWatchPreview } from './CircularWatchPreview';
import { NeckbandPreview } from './NeckbandPreview';
import { NotoEmoji } from './NotoEmoji';

interface OnboardingWizardProps {
  deviceProfile: DeviceProfile;
  onConnected: (target: string) => void;
  onError: (report: DiagnosticReport) => void;
}

const STEP_LABELS: { step: OnboardingStep; title: string }[] = [
  { step: 1, title: 'Developer Options' },
  { step: 2, title: 'Wireless Debugging' },
  { step: 3, title: 'Auto-Scan Wi-Fi' },
  { step: 4, title: '6-Digit Pairing' },
  { step: 5, title: 'Ready' },
];

export function OnboardingWizard({ deviceProfile, onConnected, onError }: OnboardingWizardProps) {
  const isXr = deviceProfile === 'xr';
  const device = isXr ? 'neckband' : 'watch';
  const [step, setStep] = useState<OnboardingStep>(1);
  const [scanning, setScanning] = useState(false);
  const [watches, setWatches] = useState<DiscoveredWatch[]>([]);
  const [paired, setPaired] = useState(false);

  const [manualMode, setManualMode] = useState(false);
  const [manualIp, setManualIp] = useState('');
  const [manualPort, setManualPort] = useState('');
  const [connectPort, setConnectPort] = useState('');

  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const [pairingBusy, setPairingBusy] = useState(false);
  const [pcWifiSsid, setPcWifiSsid] = useState<string | null>(null);
  const [loadingWifi, setLoadingWifi] = useState(false);
  const pairPort = Number(manualPort);
  const validPort = (port: number) => Number.isInteger(port) && port > 0 && port <= 65535;
  const canSubmit = manualIp.trim() && validPort(pairPort) &&
    (paired || digits.join('').length === 6) &&
    (!connectPort || (validPort(Number(connectPort)) && Number(connectPort) !== pairPort));

  const refreshPcWifi = async () => {
    setLoadingWifi(true);
    try {
      const ssid = await tauriApi.getPcWifiSsid();
      setPcWifiSsid(ssid);
    } catch {
      setPcWifiSsid(null);
    } finally {
      setLoadingWifi(false);
    }
  };

  useEffect(() => {
    refreshPcWifi();
  }, []);

  const runScan = async () => {
    setScanning(true);
    try {
      const found = await tauriApi.scanWatches(3500);
      setWatches(found);
      const connectCandidate = found.find((w) => w.serviceType === 'connect');
      if (connectCandidate) {
        setConnectPort(String(connectCandidate.port));
      }
    } catch (err) {
      onError(normalizeDiagnosticError(err, 'Wi-Fi mDNS scan'));
    } finally {
      setScanning(false);
    }
  };

  useEffect(() => {
    if (step === 3 && watches.length === 0 && !scanning) {
      runScan();
    }
  }, [step]);

  const handleDigitChange = (index: number, value: string) => {
    const clean = value.replace(/\D/g, '');
    if (!clean) {
      const next = [...digits];
      next[index] = '';
      setDigits(next);
      return;
    }

    if (clean.length > 1) {
      const next = [...digits];
      for (let i = 0; i < 6; i++) {
        next[i] = clean[i] ?? next[i];
      }
      setDigits(next);
      const focusIdx = Math.min(clean.length, 5);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    const next = [...digits];
    next[index] = clean;
    setDigits(next);
    if (index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleDigitKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  const handlePairAndConnect = async () => {
    const code = digits.join('');
    const ip = manualIp.trim();
    if (!canSubmit || pairingBusy) return;

    setPairingBusy(true);
    let connectedStage = paired;
    try {
      if (!paired) {
        await tauriApi.pairWatch(ip, pairPort, code);
        setPaired(true);
        connectedStage = true;
        setDigits(Array(6).fill(''));
      }

      let targetPort = Number(connectPort);
      if (!targetPort) {
        const refreshed = await tauriApi.scanWatches(2500);
        const conn = refreshed.find((w) => w.ip === ip && w.serviceType === 'connect' && w.port !== pairPort);
        if (!conn) return;
        targetPort = conn.port;
      }
      await tauriApi.connectWatch(ip, targetPort);
      setStep(5);
      setTimeout(() => onConnected(`${ip}:${targetPort}`), 900);
    } catch (err) {
      onError(normalizeDiagnosticError(err, connectedStage ? 'Connect watch' : 'Pair watch'));
    } finally {
      setPairingBusy(false);
    }
  };

  const handleDirectConnect = async (watch: DiscoveredWatch) => {
    setPairingBusy(true);
    try {
      await tauriApi.connectWatch(watch.ip, watch.port);
      setStep(5);
      setTimeout(() => onConnected(`${watch.ip}:${watch.port}`), 800);
    } catch (err) {
      onError(normalizeDiagnosticError(err, 'Connect watch'));
    } finally {
      setPairingBusy(false);
    }
  };

  const handleManualDirectConnect = async () => {
    const ip = manualIp.trim();
    const port = Number(manualPort);
    if (!ip || !port) return;
    setPairingBusy(true);
    try {
      await tauriApi.connectWatch(ip, port);
      setStep(5);
      setTimeout(() => onConnected(`${ip}:${port}`), 800);
    } catch (err) {
      onError(normalizeDiagnosticError(err, 'Manual connect'));
    } finally {
      setPairingBusy(false);
    }
  };

  return (
    <div className="rounded-[22px] bg-[#151922] border border-[#252c3b] p-6 lg:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-6 border-b border-[#252c3b]">
        {STEP_LABELS.map((item) => {
          const isCurrent = step === item.step;
          const isDone = step > item.step;
          return (
            <button
              key={item.step}
              onClick={() => !pairingBusy && item.step < 5 && (item.step !== 4 || step === 4) && setStep(item.step)}
              className="flex items-center gap-2 text-left group"
            >
              <span
                className={`w-7 h-7 rounded-full text-xs font-bold flex items-center justify-center transition-colors ${
                  isCurrent
                    ? 'bg-[#0381fe] text-white'
                    : isDone
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                    : 'bg-[#1c222e] text-slate-400 border border-[#252c3b]'
                }`}
              >
                {isDone ? '✓' : item.step}
              </span>
              <span
                className={`text-xs font-medium ${
                  isCurrent ? 'text-white' : isDone ? 'text-slate-300' : 'text-slate-500'
                }`}
              >
                {item.title}
              </span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 pt-7 items-center">
        <div className="lg:col-span-5 flex justify-center py-2">
          {isXr ? <NeckbandPreview step={step} /> : <CircularWatchPreview step={step} />}
        </div>

        <div className="lg:col-span-7 space-y-5">
          {step === 1 && (
            <>
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-[#0381fe]">
                  Step 1 of 5
                </span>
                <h2 className="text-2xl font-bold text-white mt-1">Enable Developer Options</h2>
                <p className="text-sm text-slate-300 mt-2 leading-relaxed">
                  On your {isXr ? 'neckband' : 'Galaxy Watch'}, open{' '}
                  <span className="text-white font-medium">
                    {isXr ? 'Settings → About' : 'Settings → About watch → Software information'}
                  </span>{' '}
                  and tap{' '}
                  <span className="text-white font-medium">
                    {isXr ? 'Build number' : 'Software version'}
                  </span>{' '}
                  7 times
                  in a row until you see &ldquo;Developer mode turned on&rdquo;.
                </p>
              </div>
              <div className="flex justify-end pt-2">
                <button
                  onClick={() => setStep(2)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-[#0381fe] hover:bg-[#1a8eff] text-sm font-semibold text-white transition-colors"
                >
                  Next: Wireless Debugging
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-[#0381fe]">
                  Step 2 of 5
                </span>
                <h2 className="text-2xl font-bold text-white mt-1">Enable Wireless Debugging</h2>
                <ul className="mt-3 space-y-2.5 text-sm text-slate-300">
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-[#1c222e] text-[#0381fe] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <span>
                      Keep your {device} and PC on the <strong className="text-white">same Wi-Fi network</strong>.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-[#1c222e] text-[#0381fe] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <span>
                      {isXr ? (
                        <>
                          Keep the glasses <strong className="text-white">on and awake</strong> while connecting.
                        </>
                      ) : (
                        <>
                          Set watch Wi-Fi to <strong className="text-white">Always On</strong> so it doesn&apos;t sleep mid-transfer.
                        </>
                      )}
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-[#1c222e] text-[#0381fe] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <span>
                      Open <strong className="text-white">Settings → Developer options</strong> and toggle{' '}
                      <strong className="text-white">Wireless debugging</strong> ON.
                    </span>
                  </li>
                </ul>

                <div className="mt-4 rounded-2xl bg-[#0e1118] border border-[#252c3b] px-4 py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Wifi className={`w-4 h-4 shrink-0 ${pcWifiSsid ? 'text-emerald-400' : 'text-amber-400'}`} />
                    <div className="text-xs min-w-0">
                      {pcWifiSsid ? (
                        <span className="text-slate-300">
                          PC is connected to Wi-Fi:{' '}
                          <strong className="text-white font-semibold">{pcWifiSsid}</strong>
                          <span className="block text-[11px] text-slate-400 mt-0.5">
                            Make sure your {device} is on this exact Wi-Fi network.
                          </span>
                        </span>
                      ) : (
                        <span className="text-slate-300">
                          PC is not on Wi-Fi (likely Ethernet).{' '}
                          <span className="block text-[11px] text-slate-400 mt-0.5">
                            Ensure your {device} is connected to the same local router.
                          </span>
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    onClick={refreshPcWifi}
                    disabled={loadingWifi}
                    className="p-1.5 rounded-xl bg-[#151922] hover:bg-[#1c222e] text-slate-400 hover:text-white shrink-0"
                    title="Refresh PC Wi-Fi name"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingWifi ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>
              <div className="flex items-center justify-between pt-2">
                <button
                  onClick={() => setStep(1)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-[#1c222e] hover:bg-[#252c3b] text-sm font-medium text-slate-200"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Back
                </button>
                <button
                  disabled={pairingBusy} onClick={() => setStep(3)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-[#0381fe] hover:bg-[#1a8eff] text-sm font-semibold text-white"
                >
                  Scan Wi-Fi Network
                  <Radar className="w-4 h-4" />
                </button>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#0381fe]">
                    Step 3 of 5
                  </span>
                  <h2 className="text-2xl font-bold text-white mt-1">Auto-Scan Wi-Fi</h2>
                  <p className="text-xs text-slate-400 mt-1">
                    {pcWifiSsid ? (
                      <>
                        Scanning on <strong className="text-slate-200">{pcWifiSsid}</strong>. Click a
                        discovered {device} below, or enter IP:Port manually.
                      </>
                    ) : (
                      `Click a discovered ${device} below, or switch to manual IP:Port if multicast is blocked.`
                    )}
                  </p>
                </div>
                <button
                  onClick={runScan}
                  disabled={scanning}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1c222e] hover:bg-[#252c3b] text-xs font-medium text-slate-200 disabled:opacity-50"
                >
                  <Radar className={`w-3.5 h-3.5 ${scanning ? 'animate-spin text-[#0381fe]' : ''}`} />
                  {scanning ? 'Scanning...' : 'Rescan'}
                </button>
              </div>

              <div className="space-y-2.5">
                {scanning && watches.length === 0 && (
                  <div className="p-6 rounded-2xl bg-[#0e1118] border border-[#252c3b] flex items-center justify-center gap-3 text-sm text-slate-400">
                    <Radar className="w-5 h-5 text-[#0381fe] animate-spin" />
                    Listening for {isXr ? 'neckband' : 'Wear OS'} Wireless Debugging broadcasts...
                  </div>
                )}

                {!scanning && watches.length === 0 && (
                  <div className="p-5 rounded-2xl bg-[#0e1118] border border-[#252c3b] text-sm text-slate-400">
                    No {isXr ? 'neckbands' : 'watches'} detected via mDNS yet. Open <strong className="text-slate-200">Wireless debugging</strong> on your {device} and click Rescan, or use Manual IP:Port below.
                  </div>
                )}

                {watches.map((w) => (
                  <div
                    key={w.id}
                    className="flex items-center justify-between gap-3 p-4 rounded-2xl bg-[#0e1118] border border-[#252c3b] hover:border-[#0381fe]/60 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-10 h-10 rounded-2xl bg-[#0381fe]/15 text-[#0381fe] flex items-center justify-center shrink-0">
                        {isXr ? <Glasses className="w-5 h-5" /> : <Watch className="w-5 h-5" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-white truncate max-w-[180px]" title={w.name}>
                            {w.name}
                          </span>
                          <span
                            className={`text-[10px] font-semibold uppercase px-2.5 py-0.5 rounded-full whitespace-nowrap shrink-0 ${
                              w.serviceType === 'pairing'
                                ? 'bg-[#0381fe]/20 text-[#0381fe]'
                                : 'bg-emerald-500/20 text-emerald-400'
                            }`}
                          >
                            {w.serviceType === 'pairing' ? 'Needs Pairing' : 'Ready to Connect'}
                          </span>
                        </div>
                        <p className="text-xs font-mono text-slate-400 mt-0.5 truncate">
                          {w.ip}:{w.port}
                        </p>
                      </div>
                    </div>

                    {w.serviceType === 'pairing' ? (
                      <button
                        onClick={() => {
                          setManualIp(w.ip);
                          setManualPort(String(w.port));
                          setManualMode(false);
                          setPaired(false);
                          setConnectPort('');
                          setDigits(Array(6).fill(''));
                          setStep(4);
                        }}
                        className="px-4 py-2 rounded-xl bg-[#0381fe] hover:bg-[#1a8eff] text-xs font-semibold text-white whitespace-nowrap shrink-0"
                      >
                        Enter 6-Digit Code
                      </button>
                    ) : (
                      <button
                        onClick={() => handleDirectConnect(w)}
                        disabled={pairingBusy}
                        className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-xs font-semibold text-slate-950 whitespace-nowrap shrink-0 disabled:opacity-50"
                      >
                        {pairingBusy ? 'Connecting...' : 'Connect'}
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="pt-1">
                <button
                  onClick={() => setManualMode((v) => !v)}
                  className="text-xs font-medium text-slate-400 hover:text-slate-200 underline underline-offset-4"
                >
                  {manualMode ? 'Hide manual IP:Port entry' : `Can’t see your ${device}? Enter IP:Port manually`}
                </button>

                {manualMode && (
                  <div className="mt-3 p-4 rounded-2xl bg-[#0e1118] border border-[#252c3b] space-y-3">
                    <div className="grid grid-cols-3 gap-3">
                      <input
                        type="text"
                        placeholder={`${isXr ? 'Neckband' : 'Watch'} IP (e.g. 192.168.1.42)`}
                        value={manualIp}
                        onChange={(e) => setManualIp(e.target.value)}
                        className="col-span-2 px-3 py-2 rounded-xl bg-[#151922] border border-[#252c3b] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#0381fe]"
                      />
                      <input
                        type="number"
                        placeholder="Port"
                        value={manualPort}
                        onChange={(e) => setManualPort(e.target.value)}
                        className="px-3 py-2 rounded-xl bg-[#151922] border border-[#252c3b] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#0381fe]"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => {

                          setPaired(false);
                          setConnectPort('');
                          setDigits(Array(6).fill(''));
                          setStep(4);
                        }}
                        disabled={!manualIp || !manualPort}
                        className="px-3.5 py-2 rounded-xl bg-[#0381fe] hover:bg-[#1a8eff] text-xs font-semibold text-white disabled:opacity-40"
                      >
                        Pair with 6-Digit Code
                      </button>
                      <button
                        onClick={handleManualDirectConnect}
                        disabled={!manualIp || !manualPort || pairingBusy}
                        className="px-3.5 py-2 rounded-xl bg-[#1c222e] hover:bg-[#252c3b] text-xs font-medium text-slate-200 disabled:opacity-40"
                      >
                        Direct Connect (Already Paired)
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  onClick={() => setStep(2)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-[#1c222e] hover:bg-[#252c3b] text-sm font-medium text-slate-200"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Back
                </button>
              </div>
            </>
          )}

          {step === 4 && (
            <>
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-[#0381fe]">
                  Step 4 of 5
                </span>
                <h2 className="text-2xl font-bold text-white mt-1">{paired ? 'Paired — connect to device' : 'Enter 6-Digit Pairing Code'}</h2>
                <p className="text-sm text-slate-300 mt-1">Target: {manualIp}</p>
              </div>

              {!paired && <>
                <label className="block text-sm text-slate-300">
                  Pairing port from “Pair new device” — update it with each new code
                  <input type="number" min={1} max={65535} value={manualPort} disabled={pairingBusy}
                    onChange={(e) => setManualPort(e.target.value)}
                    className="block mt-2 w-48 px-3 py-2 rounded-xl bg-[#0e1118] text-white" />
                </label>
              <div className="flex items-center gap-2.5 py-2">
                {digits.map((digit, idx) => (
                  <input
                    key={idx}
                    ref={(el) => {
                      inputRefs.current[idx] = el;
                    }}
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={digit}
                    onChange={(e) => handleDigitChange(idx, e.target.value)}
                    onKeyDown={(e) => handleDigitKeyDown(idx, e)}
                    className="w-12 h-14 text-center text-xl font-bold font-mono rounded-2xl bg-[#0e1118] border border-[#252c3b] text-white focus:outline-none focus:border-[#0381fe] focus:ring-2 focus:ring-[#0381fe]/30"
                  />
                ))}
              </div></>}

              <div>
                <label className="block text-xs text-slate-400 mb-1.5">
                  {paired ? 'Enter the port on the main Wireless debugging screen or leave blank to scan again.'
                    : 'Optional: Main Wireless debugging port (auto-detected if blank)'}
                  {connectPort && Number(connectPort) === pairPort && ' Use a different port from the pairing port.'}
                </label>
                <input
                  type="number"
                  placeholder="e.g. 37429"
                  disabled={pairingBusy} value={connectPort}
                  onChange={(e) => setConnectPort(e.target.value)}
                  className="w-48 px-3 py-2 rounded-xl bg-[#0e1118] border border-[#252c3b] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#0381fe]"
                />
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  disabled={pairingBusy} onClick={() => setStep(3)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-[#1c222e] hover:bg-[#252c3b] text-sm font-medium text-slate-200"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Back
                </button>
                <button
                  onClick={handlePairAndConnect}
                  disabled={!canSubmit || pairingBusy}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-[#0381fe] hover:bg-[#1a8eff] text-sm font-semibold text-white disabled:opacity-40"
                >
                  <Wifi className="w-4 h-4" />
                  {pairingBusy ? 'Working...' : paired ? 'Connect' : 'Pair & Connect'}
                </button>
              </div>
            </>
          )}

          {step === 5 && (
            <div className="py-6 space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 flex items-center justify-center">
                <NotoEmoji code="1f389" fallback="🎉" size={30} />
              </div>
              <h2 className="text-2xl font-bold text-white">{isXr ? 'Neckband' : 'Watch'} Connected!</h2>
              <p className="text-sm text-slate-300">
                Wireless debugging session is active. Loading your {device} dashboard...
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
