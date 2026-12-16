import type { DisplayInfo } from '../types';

/** The glasses if they are awake, otherwise the built-in screen. Never a hidden app window. */
export function defaultDisplay(displays: DisplayInfo[]): DisplayInfo | undefined {
  return (
    displays.find((d) => d.kind === 'external' && d.scrcpyId !== '') ??
    displays.find((d) => d.kind === 'external') ??
    displays.find((d) => d.kind === 'builtIn') ??
    displays[0]
  );
}

/** A neckband has no screen of its own, so without the glasses there is nothing useful to record. */
export function needsGlasses(model: string | undefined): boolean {
  return /neckband|v1231|viture/i.test(model ?? '');
}

/**
 * Chooses what to record from a display list read just now.
 *
 * `shown` is the list the user picked `selectedId` from. Their pick only counts as a choice against the
 * glasses if the glasses were in it; if they were asleep then and are awake now, the glasses win.
 * Returns undefined when the device needs its glasses and they are asleep or unplugged.
 */
export function displayToRecord(
  current: DisplayInfo[],
  shown: DisplayInfo[],
  selectedId: string | undefined,
  model: string | undefined
): DisplayInfo | undefined {
  const glassesAwake = current.some((d) => d.kind === 'external');
  if (!glassesAwake && needsGlasses(model)) return undefined;
  const selected = current.find((d) => d.id === selectedId);
  const glassesWereOffered = shown.some((d) => d.kind === 'external');
  return selected && (glassesWereOffered || !glassesAwake) ? selected : defaultDisplay(current);
}
