export type NavSection = 'dashboard' | 'apps' | 'watchfaces' | 'install' | 'controls';

export type DeviceProfile = 'watch' | 'xr';

/** `external` is the XR glasses; it only exists while they are awake. `appWindow` is a hidden virtual display. */
export type DisplayKind = 'external' | 'builtIn' | 'appWindow';

export interface DisplayInfo {
  id: string;
  scrcpyId: string;
  label: string;
  kind: DisplayKind;
}

/** `gone`: adb lost it. `noAnswer`: still listed but silent (out of range, asleep or busy). */
export type DeviceConnection = 'online' | 'gone' | 'noAnswer';

/** 30 also removes tearing, which takes a while after the recording stops. */
export type RecordingFps = 60 | 30;

export interface RecordingStartResult {
  useNative: boolean;
  engine: string;
  note?: string | null;
}

export type OnboardingStep = 1 | 2 | 3 | 4 | 5;

export interface DiscoveredWatch {
  id: string;
  name: string;
  ip: string;
  port: number;
  serviceType: 'pairing' | 'connect';
}

export interface WatchTelemetry {
  connected: boolean;
  target: string;
  model: string;
  androidVersion: string;
  batteryLevel: number;
  isCharging: boolean;
  storageUsedMb: number;
  storageTotalMb: number;
  storageFreeMb: number;
  userAppCount: number;
}

export type AppCategory = 'user' | 'sideloaded' | 'system';

export interface WatchApp {
  packageName: string;
  label: string;
  category: AppCategory;
  installer?: string | null;
}

export interface ApkMetadata {
  filePath: string;
  fileName: string;
  appName: string;
  packageHint: string;
  versionName?: string | null;
  fileSizeBytes: number;
  isSplitBundle: boolean;
  splitCount: number;
}

export interface WatchTweaks {
  density: number | null;
  animationScale: number;
}

export interface SavedWatchProfile {
  model: string;
  ip: string;
  port: number;
  lastConnectedAt: number;
}

export interface RecordingResult {
  localPath: string;
  fileSizeBytes: number;
}

export interface RemovedSystemApp {
  packageName: string;
  label: string;
  removedAt: number;
}

export interface DiagnosticReport {
  code: string;
  title: string;
  summary: string;
  steps: string[];
  technicalLog: string;
}

export type InstallStage = 'idle' | 'confirm' | 'transferring' | 'installing' | 'ready' | 'error';
