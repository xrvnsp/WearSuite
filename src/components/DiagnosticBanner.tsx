import { useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import type { DiagnosticReport } from '../types';
import { NotoEmoji } from './NotoEmoji';

interface DiagnosticBannerProps {
  report: DiagnosticReport;
  onDismiss: () => void;
}

export function DiagnosticBanner({ report, onDismiss }: DiagnosticBannerProps) {
  const [showLog, setShowLog] = useState(false);

  return (
    <div className="rounded-[22px] bg-amber-500/10 border border-amber-500/30 p-4 mb-5">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
            <NotoEmoji code="26a0_fe0f" fallback="⚠️" size={22} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-amber-200">{report.title}</h3>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300">
                {report.code}
              </span>
            </div>
            <p className="text-xs text-slate-300 mt-1">{report.summary}</p>

            {report.steps.length > 0 && (
              <ul className="mt-2.5 space-y-1">
                {report.steps.map((step, idx) => (
                  <li key={idx} className="text-xs text-slate-200 flex items-start gap-2">
                    <span className="text-amber-400 font-semibold">{idx + 1}.</span>
                    <span>{step}</span>
                  </li>
                ))}
              </ul>
            )}

            <button
              onClick={() => setShowLog((prev) => !prev)}
              className="mt-3 inline-flex items-center gap-1.5 text-[11px] font-medium text-amber-300 hover:text-amber-200"
            >
              {showLog ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              {showLog ? 'Hide technical log' : 'Show technical log'}
            </button>

            {showLog && (
              <pre className="mt-2 p-3 rounded-xl bg-[#0b0d12] border border-[#252c3b] text-[11px] font-mono text-slate-300 overflow-x-auto whitespace-pre-wrap">
                {report.technicalLog}
              </pre>
            )}
          </div>
        </div>

        <button
          onClick={onDismiss}
          className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
          aria-label="Dismiss diagnostic"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
