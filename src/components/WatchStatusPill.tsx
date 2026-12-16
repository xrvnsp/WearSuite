import { Battery, BatteryCharging, RefreshCw, Unplug, WifiOff } from 'lucide-react';
import type { DeviceProfile, WatchTelemetry } from '../types';

interface WatchStatusPillProps {
  deviceProfile: DeviceProfile;
  telemetry: WatchTelemetry | null;
  reconnecting: boolean;
  onReconnect: () => void;
  onDisconnect: () => void;
  onStartPairing: () => void;
}

export function WatchStatusPill({
  deviceProfile,
  telemetry,
  reconnecting,
  onReconnect,
  onDisconnect,
  onStartPairing,
}: WatchStatusPillProps) {
  if (!telemetry || !telemetry.connected) {
    const device = deviceProfile === 'xr' ? 'Neckband' : 'Watch';
    return (
      <div className="flex items-center gap-3 rounded-full bg-[#151922] border border-[#252c3b] px-4 py-2">
        <span className="flex items-center gap-2 text-xs font-medium text-slate-400">
          <WifiOff className="w-3.5 h-3.5 text-amber-400" />
          {device} Disconnected
        </span>
        {telemetry && (
          <button
            onClick={onReconnect}
            disabled={reconnecting}
            className="text-xs font-medium px-3 py-1 rounded-full bg-[#1c222e] hover:bg-[#252c3b] text-slate-200 transition-colors disabled:opacity-50"
          >
            {reconnecting ? 'Reconnecting...' : 'Reconnect'}
          </button>
        )}
        <button
          onClick={onStartPairing}
          className="text-xs font-medium px-3 py-1 rounded-full bg-[#0381fe] hover:bg-[#1a8eff] text-white transition-colors"
        >
          Connect {device}
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3 rounded-full bg-[#151922] border border-[#252c3b] pl-4 pr-2 py-1.5">
      <div className="flex items-center gap-2">
        <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
        <span className="text-xs font-semibold text-white">{telemetry.model}</span>
      </div>

      <span className="h-3.5 w-px bg-[#252c3b]" />

      <div className="flex items-center gap-1.5 text-xs text-slate-300">
        {telemetry.isCharging ? (
          <BatteryCharging className="w-3.5 h-3.5 text-emerald-400" />
        ) : (
          <Battery className="w-3.5 h-3.5 text-slate-400" />
        )}
        <span>{telemetry.batteryLevel}%</span>
      </div>

      <span className="h-3.5 w-px bg-[#252c3b]" />

      <code className="text-[11px] font-mono text-slate-400">{telemetry.target}</code>

      <button
        onClick={onReconnect}
        disabled={reconnecting}
        title="Re-discover rotated port and reconnect"
        className="flex items-center gap-1.5 text-xs font-medium px-3 py-1 rounded-full bg-[#1c222e] hover:bg-[#252c3b] text-slate-200 transition-colors disabled:opacity-50"
      >
        <RefreshCw className={`w-3 h-3 ${reconnecting ? 'animate-spin' : ''}`} />
        <span>{reconnecting ? 'Reconnecting...' : 'Reconnect'}</span>
      </button>

      <button
        onClick={onDisconnect}
        title="Disconnect"
        className="p-1.5 rounded-full text-slate-400 hover:text-rose-400 hover:bg-[#1c222e] transition-colors"
      >
        <Unplug className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
