import { LayoutDashboard, Package, UploadCloud, Sliders, Sparkles, Watch, Wifi } from 'lucide-react';
import type { NavSection } from '../types';

interface SidebarProps {
  activeSection: NavSection;
  onSelect: (section: NavSection) => void;
  isConnected: boolean;
  onOpenWizard: () => void;
}

const NAV_ITEMS: { id: NavSection; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'apps', label: 'Installed Apps', icon: Package },
  { id: 'watchfaces', label: 'OEM Watchfaces', icon: Sparkles },
  { id: 'install', label: 'Install APK', icon: UploadCloud },
  { id: 'controls', label: 'Watch Controls', icon: Sliders },
];

export function Sidebar({ activeSection, onSelect, isConnected, onOpenWizard }: SidebarProps) {
  return (
    <aside className="w-60 shrink-0 border-r border-[#252c3b] bg-[#0e1118] flex flex-col justify-between p-4 select-none">
      <div>
        <div className="flex items-center gap-3 px-2 py-3 mb-6">
          <div className="w-10 h-10 rounded-2xl bg-[#0381fe]/15 border border-[#0381fe]/30 flex items-center justify-center text-[#0381fe]">
            <Watch className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-semibold tracking-tight text-white">WearBridge</h1>
            <p className="text-[11px] text-slate-400">Galaxy Watch Companion</p>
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
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="rounded-[22px] bg-[#151922] border border-[#252c3b] p-3.5">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-200 mb-1">
          <Wifi className={`w-3.5 h-3.5 ${isConnected ? 'text-emerald-400' : 'text-slate-400'}`} />
          <span>{isConnected ? 'Wi-Fi ADB Active' : 'No Watch Linked'}</span>
        </div>
        <p className="text-[11px] text-slate-400 leading-relaxed mb-3">
          {isConnected
            ? 'Drop any .apk or .apkm anywhere to sideload.'
            : 'Pair your watch wirelessly without typing ADB commands.'}
        </p>
        <button
          onClick={onOpenWizard}
          className="w-full py-2 px-3 rounded-xl bg-[#1c222e] hover:bg-[#252c3b] text-xs font-medium text-slate-200 transition-colors"
        >
          {isConnected ? 'Pair Another Watch' : 'Start Pairing Wizard'}
        </button>
      </div>
    </aside>
  );
}
