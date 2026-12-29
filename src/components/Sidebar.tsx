import { ReleaseCheck } from './ReleaseCheck';
import { LayoutDashboard, Package, UploadCloud, Sliders, Sparkles, Wifi } from 'lucide-react';
import type { DeviceProfile, NavSection } from '../types';
import appIcon from '../../src-tauri/icons/icon.png';

interface SidebarProps {
  activeSection: NavSection;
  onSelect: (section: NavSection) => void;
  deviceProfile: DeviceProfile;
  isConnected: boolean;
}

const NAV_ITEMS: { id: NavSection; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'apps', label: 'Installed Apps', icon: Package },
  { id: 'watchfaces', label: 'OEM Watchfaces', icon: Sparkles },
  { id: 'install', label: 'Install APK', icon: UploadCloud },
  { id: 'controls', label: 'Watch Controls', icon: Sliders },
];

export function Sidebar({ activeSection, onSelect, deviceProfile, isConnected }: SidebarProps) {
  const isXr = deviceProfile === 'xr';
  return (
    <aside className="w-60 shrink-0 border-r border-[#252c3b] bg-[#0e1118] flex flex-col justify-between p-4 select-none">
      <div>
        <div className="flex items-center gap-3 px-2 py-3 mb-6">
          <img src={appIcon} alt="" className="w-12 h-12 object-contain shrink-0" />
          <div>
            <h1 className="text-base font-semibold tracking-tight text-white">WearSuite</h1>
            <p className="text-[11px] text-slate-400">{isXr ? 'XR Glasses Companion' : 'Galaxy Watch Companion'}</p>
          </div>
        </div>

        <nav className="space-y-1.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onSelect(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium transition-all ${
                  active
                    ? 'bg-[#0381fe] text-white shadow-lg shadow-[#0381fe]/20'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-[#151922]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{isXr && item.id === 'controls' ? 'Neckband Controls' : item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="rounded-[22px] bg-[#151922] border border-[#252c3b] p-3.5">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-200 mb-1">
          <Wifi className={`w-3.5 h-3.5 ${isConnected ? 'text-emerald-400' : 'text-slate-400'}`} />
          <span>{isConnected ? 'Wi-Fi ADB Active' : isXr ? 'No Neckband Linked' : 'No Watch Linked'}</span>
        </div>
        <p className="text-[11px] text-slate-400 leading-relaxed">
          {isConnected
            ? 'Drop any .apk or .apkm anywhere to sideload.'
            : `Pair your ${isXr ? 'neckband' : 'watch'} wirelessly without typing ADB commands.`}
        </p>
        <ReleaseCheck />
      </div>
    </aside>
  );
}
