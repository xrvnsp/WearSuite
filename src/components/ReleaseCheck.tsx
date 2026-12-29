import { useEffect, useState } from 'react';
import { getVersion } from '@tauri-apps/api/app';
import { isTauriRuntime, tauriApi } from '../lib/tauriApi';
import { checkRelease } from '../lib/releases';

export function ReleaseCheck() {
  const [attempt, setAttempt] = useState(0);
  const [version, setVersion] = useState('');
  const [tag, setTag] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    const controller = new AbortController();
    let active = true;
    const timeout = window.setTimeout(() => controller.abort(), 10000);
    setBusy(true);
    setMessage('');
    getVersion().then(async current => {
      if (!active) return;
      setVersion(current);
      const next = await checkRelease(current, controller.signal);
      if (!active) return;
      setTag(next);
      if (!next && attempt) setMessage('You’re up to date.');
    }).catch(() => {
      if (active && attempt) setMessage('Couldn’t check GitHub. Try again later.');
    }).finally(() => {
      window.clearTimeout(timeout);
      if (active) setBusy(false);
    });
    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [attempt]);

  if (!isTauriRuntime()) return null;
  return (
    <div className="mt-3 border-t border-[#303848] pt-3 text-xs" aria-live="polite">
      {version && <p className="text-slate-400">WearSuite {version}</p>}
      {tag && (
        <button className="mt-2 rounded-lg bg-blue-600 px-3 py-2 text-white hover:bg-blue-500"
          onClick={() => tauriApi.openExternalUrl('https://github.com/xrvnsp/WearSuite/releases/tag/' + tag)
            .catch(() => setMessage('Couldn’t open GitHub Releases.'))}>
          View update {tag} ↗
        </button>
      )}
      {message && <p className="mt-1 text-slate-300">{message}</p>}
      <button className="mt-1 py-1 text-blue-400 hover:underline disabled:text-slate-400"
        disabled={busy} onClick={() => setAttempt(n => n + 1)}>
        {busy ? 'Checking for updates…' : 'Check for updates'}
      </button>
    </div>
  );
}
