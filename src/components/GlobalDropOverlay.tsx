import { PackageCheck, UploadCloud, X } from 'lucide-react';
import type { ApkMetadata, InstallStage } from '../types';
import { NotoEmoji } from './NotoEmoji';

interface GlobalDropOverlayProps {
  isDraggingOver: boolean;
  stage: InstallStage;
  metadata: ApkMetadata | null;
  onConfirmInstall: () => void;
  onClose: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1000 * 1000) return `${(bytes / 1000).toFixed(1)} KB`;
  return `${(bytes / (1000 * 1000)).toFixed(1)} MB`;
}

export function GlobalDropOverlay({
  isDraggingOver,
  stage,
  metadata,
  onConfirmInstall,
  onClose,
}: GlobalDropOverlayProps) {
  if (isDraggingOver) {
    return (
      <div className="fixed inset-0 z-50 bg-[#0b0d12]/85 backdrop-blur-md flex items-center justify-center p-6 pointer-events-none">
        <div className="w-full max-w-lg rounded-[26px] border-2 border-dashed border-[#0381fe] bg-[#151922] p-10 text-center shadow-2xl">
          <div className="w-16 h-16 rounded-3xl bg-[#0381fe]/20 text-[#0381fe] flex items-center justify-center mx-auto mb-4">
            <UploadCloud className="w-8 h-8" />
          </div>
          <h3 className="text-xl font-bold text-white">Drop to Sideload to Watch</h3>
          <p className="text-sm text-slate-400 mt-2">
            Supports <code className="text-slate-200">.apk</code>,{' '}
            <code className="text-slate-200">.apkm</code>,{' '}
            <code className="text-slate-200">.xapk</code>, and{' '}
            <code className="text-slate-200">.apks</code> split bundles.
          </p>
        </div>
      </div>
    );
  }

  if (stage === 'idle' || !metadata) return null;

  const progressSteps = [
    { key: 'transferring', label: 'Transferring' },
    { key: 'installing', label: 'Installing' },
    { key: 'ready', label: 'Ready on watch' },
  ] as const;

  const activeIndex =
    stage === 'transferring' ? 0 : stage === 'installing' ? 1 : stage === 'ready' ? 2 : -1;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-[22px] bg-[#151922] border border-[#252c3b] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <div className="w-11 h-11 rounded-2xl bg-[#0381fe]/15 flex items-center justify-center shrink-0">
              <NotoEmoji code="1f4e6" fallback="📦" size={26} />
            </div>
            <div className="min-w-0 flex-1">
              <h3
                className="text-base font-bold text-white break-all line-clamp-2 leading-snug"
                title={metadata.appName}
              >
                {metadata.appName}
              </h3>
              <p className="text-xs text-slate-400 truncate mt-0.5" title={metadata.packageHint}>
                {metadata.packageHint}
                {metadata.versionName ? ` • v${metadata.versionName}` : ''}
              </p>
            </div>
          </div>

          {stage !== 'transferring' && stage !== 'installing' && (
            <button
              onClick={onClose}
              className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-[#1c222e]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2.5 mt-5">
          <div className="rounded-2xl bg-[#0e1118] border border-[#252c3b] p-3">
            <div className="text-[11px] text-slate-400">Size</div>
            <div className="text-sm font-semibold text-white mt-0.5">
              {formatBytes(metadata.fileSizeBytes)}
            </div>
          </div>
          <div className="rounded-2xl bg-[#0e1118] border border-[#252c3b] p-3">
            <div className="text-[11px] text-slate-400">Format</div>
            <div className="text-sm font-semibold text-white mt-0.5">
              {metadata.isSplitBundle ? 'Split Bundle' : 'Single APK'}
            </div>
          </div>
          <div className="rounded-2xl bg-[#0e1118] border border-[#252c3b] p-3">
            <div className="text-[11px] text-slate-400">Modules</div>
            <div className="text-sm font-semibold text-white mt-0.5">
              {metadata.splitCount} {metadata.splitCount === 1 ? 'APK' : 'APKs'}
            </div>
          </div>
        </div>

        {stage !== 'confirm' && (
          <div className="mt-6 space-y-3">
            <div className="grid grid-cols-3 gap-2">
              {progressSteps.map((s, idx) => {
                const done = activeIndex > idx || stage === 'ready';
                const current = activeIndex === idx && stage !== 'ready';
                return (
                  <div key={s.key} className="space-y-1.5">
                    <div
                      className={`h-1.5 rounded-full transition-all ${
                        done
                          ? 'bg-emerald-400'
                          : current
                          ? 'bg-[#0381fe] animate-pulse'
                          : 'bg-[#252c3b]'
                      }`}
                    />
                    <div
                      className={`text-[11px] font-medium ${
                        done ? 'text-emerald-400' : current ? 'text-white' : 'text-slate-500'
                      }`}
                    >
                      {s.label}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="mt-6 flex justify-end gap-2.5">
          {stage === 'confirm' && (
            <>
              <button
                onClick={onClose}
                className="px-4 py-2 rounded-2xl bg-[#1c222e] hover:bg-[#252c3b] text-xs font-medium text-slate-200"
              >
                Cancel
              </button>
              <button
                onClick={onConfirmInstall}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-2xl bg-[#0381fe] hover:bg-[#1a8eff] text-xs font-semibold text-white"
              >
                <PackageCheck className="w-4 h-4" />
                Install on Watch
              </button>
            </>
          )}

          {stage === 'ready' && (
            <button
              onClick={onClose}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-xs font-semibold text-slate-950"
            >
              <NotoEmoji code="2705" fallback="✅" size={18} />
              Done
            </button>
          )}

          {stage === 'error' && (
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-2xl bg-[#1c222e] hover:bg-[#252c3b] text-xs font-medium text-slate-200"
            >
              Close
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
