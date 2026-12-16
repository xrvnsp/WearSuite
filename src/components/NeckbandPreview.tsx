import type { OnboardingStep } from '../types';

const STEP_SCREEN: Record<
  OnboardingStep,
  { header: string; items: { label: string; badge?: string }[]; highlight: number; caption: string }
> = {
  1: {
    header: 'About',
    items: [{ label: 'Model' }, { label: 'Android version' }, { label: 'Build number', badge: 'Tap 7×' }],
    highlight: 2,
    caption: 'Tap "Build number" 7 times until Developer mode turns on.',
  },
  2: {
    header: 'Developer options',
    items: [
      { label: 'Stay awake' },
      { label: 'USB debugging' },
      { label: 'Wireless debugging', badge: 'ON' },
    ],
    highlight: 2,
    caption: 'Connect the neckband to Wi-Fi, then turn on Wireless debugging.',
  },
  3: {
    header: 'Wireless debugging',
    items: [
      { label: 'Use wireless debugging', badge: 'ON' },
      { label: 'IP address & port', badge: '192.168.1.xx' },
      { label: 'Pair device with pairing code' },
    ],
    highlight: 1,
    caption: 'Keep this screen open while WearSuite looks for the neckband.',
  },
  4: {
    header: 'Pair with device',
    items: [{ label: 'Wi-Fi pairing code', badge: '6 digits' }, { label: 'IP address & port' }],
    highlight: 0,
    caption: 'Tap "Pair device with pairing code" and enter the 6-digit code shown.',
  },
  5: {
    header: 'Connected',
    items: [{ label: 'WearSuite', badge: 'Active' }],
    highlight: 0,
    caption: 'Your neckband is paired and ready.',
  },
};

/** The neckband's Settings as seen in the glasses, for each step of connecting. */
export function NeckbandPreview({ step }: { step: OnboardingStep }) {
  const screen = STEP_SCREEN[step];
  return (
    <div className="flex flex-col items-center w-full">
      <div
        role="img"
        aria-label={`Neckband screen preview for step ${step}`}
        className="w-full max-w-[320px] aspect-video rounded-[22px] bg-[#080a0f] border-2 border-[#2b3446] shadow-[0_14px_30px_rgba(0,0,0,0.65)] px-5 py-4 flex flex-col"
      >
        <span className="text-xs font-bold text-[#0381fe] mb-2.5">{screen.header}</span>
        <div className="space-y-1.5">
          {screen.items.map((item, i) => (
            <div
              key={item.label}
              className={`rounded-xl px-3 py-1.5 flex items-center justify-between gap-2 border text-[11px] ${
                i === screen.highlight
                  ? 'bg-[#0381fe]/25 border-[#0381fe] text-white font-semibold'
                  : 'bg-[#151922] border-[#252c3b] text-slate-300'
              }`}
            >
              <span className="truncate">{item.label}</span>
              {item.badge && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[9px] font-bold shrink-0 ${
                    i === screen.highlight ? 'bg-[#0381fe] text-white' : 'bg-[#1c222e] text-slate-200'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
      <p className="text-xs text-slate-400 text-center max-w-[260px] mt-4 leading-relaxed">
        {screen.caption}
      </p>
    </div>
  );
}
