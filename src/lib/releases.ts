export function newerRelease(current: string, release: {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
}): string | null {
  const stable = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
  const installed = stable.exec(current);
  const latest = stable.exec(release.tag_name);
  if (!installed || !latest || release.draft !== false || release.prerelease !== false) {
    throw new Error('Expected a stable WearSuite release');
  }
  for (let i = 1; i <= 3; i++) {
    const difference = Number(latest[i]) - Number(installed[i]);
    if (difference !== 0) return difference > 0 ? release.tag_name : null;
  }
  return null;
}

export async function checkRelease(current: string, signal: AbortSignal) {
  const response = await fetch('https://api.github.com/repos/xrvnsp/WearSuite/releases/latest', {
    signal, credentials: 'omit', cache: 'no-store',
  });
  if (!response.ok) throw new Error('Release check failed');
  return newerRelease(current, await response.json());
}
