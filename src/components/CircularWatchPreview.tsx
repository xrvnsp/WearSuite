import type { OnboardingStep } from '../types';
import watchMockupImg from '../assets/watch-mockup.png';

interface CircularWatchPreviewProps {
  step: OnboardingStep;
}

const STEP_SCREEN: Record<
  OnboardingStep,
  {
    header: string;
    items: { label: string; highlight?: boolean; badge?: string }[];
    caption: string;
  }
> = {
  1: {
    header: 'Software information',
    items: [
      { label: 'One UI Watch version' },
      { label: 'Software version', highlight: true, badge: 'Tap 7×' },
      { label: 'Security patch level' },
    ],
    caption: 'Tap "Software version" 7 times until Developer mode turns on.',
  },
  2: {
    header: 'Developer options',
    items: [
      { label: 'Stay awake' },
      { label: 'Wireless debugging', highlight: true, badge: 'ON' },
      { label: 'Bug report' },
    ],
    caption: 'Set Wi-Fi to Always On, then enable Wireless debugging.',
  },
  3: {
    header: 'Wireless debugging',
    items: [
      { label: 'Use wireless debugging', badge: 'ON' },
      { label: '192.168.1.xx : port', highlight: true, badge: 'mDNS' },
      { label: 'Pair new device' },
    ],
    caption: 'Watch is broadcasting on local Wi-Fi for WearBridge.',
  },
  4: {
    header: 'Pair with device',
    items: [
      { label: 'Wi-Fi pairing code', highlight: true, badge: '6-digit' },
      { label: 'IP address & Port', badge: 'Auto' },
    ],
    caption: 'Tap "Pair new device" and enter the 6-digit code shown.',
  },
  5: {
    header: 'Connected',
    items: [
      { label: 'WearBridge Session', highlight: true, badge: 'Active' },
      { label: 'Ready for sideloading' },
    ],
    caption: 'Your Galaxy Watch is paired and ready.',
  },
};

export function CircularWatchPreview({ step }: CircularWatchPreviewProps) {
  const screen = STEP_SCREEN[step];

  return (
    <div className="flex flex-col items-center">
      <div
        className="relative w-64 h-64 select-none drop-shadow-[0_14px_30px_rgba(0,0,0,0.65)]"
        role="img"
        aria-label={`Watch screen preview for step ${step}`}
      >
        {/* Circular One UI Watch screen positioned behind the transparent display cutout */}
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="w-[54%] h-[54%] rounded-full bg-[#080a0f] flex flex-col items-center justify-center px-3 overflow-hidden">
            <span className="text-[8px] font-semibold text-slate-400 leading-none">12:45</span>
            <span className="text-[9.5px] font-bold text-[#0381fe] mt-1 mb-1.5 text-center leading-tight">
              {screen.header}
            </span>

            <div className="w-full space-y-1">
              {screen.items.map((item) => {
                const isHighlighted = Boolean(item.highlight);
                return (
                  <div
                    key={item.label}
                    className={`w-full rounded-full px-2 py-1 flex items-center justify-between gap-1 border text-[7.5px] ${
                      isHighlighted
                        ? 'bg-[#0381fe]/25 border-[#0381fe] text-white font-semibold'
                        : 'bg-[#151922] border-[#252c3b] text-slate-300 font-medium'
                    }`}
                  >
                    <span className="truncate">{item.label}</span>
                    {item.badge && (
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[6.5px] font-bold shrink-0 ${
                          isHighlighted ? 'bg-[#0381fe] text-white' : 'bg-[#1c222e] text-slate-200'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Transparent-display, transparent-background watch bezel frame */}
        <img
          src={watchMockupImg}
          alt="Galaxy Watch Mockup Frame"
          className="relative z-10 w-full h-full object-contain pointer-events-none"
        />
      </div>

      <p className="text-xs text-slate-400 text-center max-w-[230px] mt-3 leading-relaxed">
        {screen.caption}
      </p>
    </div>
  );
}
