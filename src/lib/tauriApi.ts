import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from '@tauri-apps/plugin-notification';
import type {
  DeviceConnection,
  ApkMetadata,
  DiagnosticReport,
  DiscoveredWatch,
  DisplayInfo,
  RecordingResult,
  RecordingStartResult,
  RemovedSystemApp,
  SavedWatchProfile,
  WatchApp,
  WatchTelemetry,
  WatchTweaks,
} from '../types';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function normalizeDiagnosticError(err: unknown, fallbackAction = 'Operation'): DiagnosticReport {
  if (err && typeof err === 'object' && 'title' in err && 'steps' in err) {
    return err as DiagnosticReport;
  }
  const msg = typeof err === 'string' ? err : err instanceof Error ? err.message : JSON.stringify(err);
  return {
    code: 'UNKNOWN_ERROR',
    title: `${fallbackAction} failed`,
    summary: 'An unexpected error occurred while communicating with the watch.',
    steps: ['Check that the watch is awake and connected to the same Wi-Fi network.'],
    technicalLog: msg,
  };
}

let mockApps: WatchApp[] = [
  { packageName: 'com.spotify.music', label: 'Spotify', category: 'user', installer: 'com.android.vending' },
  { packageName: 'com.strava', label: 'Strava', category: 'user', installer: 'com.android.vending' },
  { packageName: 'com.google.android.apps.walletnfcrel', label: 'Google Wallet', category: 'user', installer: 'com.android.vending' },
  { packageName: 'com.whatsapp', label: 'WhatsApp', category: 'sideloaded', installer: null },
  { packageName: 'org.telegram.messenger', label: 'Telegram Wear', category: 'sideloaded', installer: null },
  { packageName: 'com.samsung.android.bixby.agent', label: 'Bixby Voice', category: 'system', installer: null },
  { packageName: 'com.samsung.android.watch.findmyphone', label: 'Find My Phone', category: 'system', installer: null },
  { packageName: 'com.samsung.android.samsungpay.gear', label: 'Samsung Pay', category: 'system', installer: null },
  { packageName: 'com.google.android.marvin.talkback', label: 'TalkBack', category: 'system', installer: null },
];

let mockRemovedSystemApps: RemovedSystemApp[] = [
  { packageName: 'com.samsung.android.watch.compass', label: 'Compass', removedAt: Math.floor(Date.now() / 1000) - 3600 },
];

let mockTarget = '192.168.1.42:37429';
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const tauriApi = {
  async checkOemUpdate(packageName: string): Promise<{ installed: string; latest: string; newer: boolean }> {
    if (!isTauriRuntime()) {
      throw new Error('Connect a watch in the desktop app to check versions.');
    }
    return invoke('check_oem_update', { packageName });
  },

  async scanWatches(timeoutMs = 3500): Promise<DiscoveredWatch[]> {
    if (!isTauriRuntime()) {
      await delay(1100);
      return [
        {
          id: 'pairing:192.168.1.42:41289',
          name: 'Galaxy Watch6 (Pairing)',
          ip: '192.168.1.42',
          port: 41289,
          serviceType: 'pairing',
        },
        {
          id: 'connect:192.168.1.42:37429',
          name: 'Galaxy Watch6',
          ip: '192.168.1.42',
          port: 37429,
          serviceType: 'connect',
        },
      ];
    }
    return invoke<DiscoveredWatch[]>('scan_watches', { timeoutMs });
  },

  async pairWatch(ip: string, port: number, code: string): Promise<string> {
    if (!isTauriRuntime()) {
      await delay(700);
      if (code === '000000') {
        throw {
          code: 'PAIRING_CODE_INVALID',
          title: '6-digit pairing code expired or mismatched',
          summary: 'Wear OS generates a fresh 6-digit code and port each time you open Pair new device.',
          steps: [
            'Reopen Developer options → Wireless debugging → Pair new device on your watch.',
            'Enter the newly displayed 6-digit code.',
          ],
          technicalLog: '[Pair watch] Failed: wrong password/pairing code (mocked)',
        } satisfies DiagnosticReport;
      }
      return `Successfully paired to ${ip}:${port}`;
    }
    return invoke<string>('pair_watch', { ip, port, code });
  },

  async connectWatch(ip: string, port: number): Promise<string> {
    if (!isTauriRuntime()) {
      await delay(500);
      mockTarget = `${ip}:${port}`;
      return `connected to ${mockTarget}`;
    }
    return invoke<string>('connect_watch', { ip, port });
  },

  async disconnectWatch(target?: string): Promise<string> {
    if (!isTauriRuntime()) {
      await delay(250);
      return `disconnected ${target ?? mockTarget}`;
    }
    return invoke<string>('disconnect_watch', { target });
  },

  async getTelemetry(target?: string): Promise<WatchTelemetry> {
    if (!isTauriRuntime()) {
      await delay(300);
      return {
        connected: true,
        target: target ?? mockTarget,
        model: 'Galaxy Watch6 (SM-R940)',
        androidVersion: 'Wear OS 5 (Android 14)',
        batteryLevel: 84,
        isCharging: false,
        storageUsedMb: 6820,
        storageTotalMb: 16384,
        storageFreeMb: 9564,
        userAppCount: mockApps.filter((a) => a.category !== 'system').length,
      };
    }
    return invoke<WatchTelemetry>('get_watch_telemetry', { target });
  },

  async listApps(target?: string): Promise<WatchApp[]> {
    if (!isTauriRuntime()) {
      await delay(350);
      return [...mockApps];
    }
    return invoke<WatchApp[]>('list_watch_apps', { target });
  },

  async inspectApk(filePath: string): Promise<ApkMetadata> {
    if (!isTauriRuntime()) {
      await delay(200);
      const fileName = filePath.split(/[/\\]/).pop() || 'app.apk';
      const isBundle = /\.(apkm|xapk|apks)$/i.test(fileName);
      return {
        filePath,
        fileName,
        appName: fileName.replace(/\.(apk|apkm|xapk|apks)$/i, '').replace(/[_-]+/g, ' '),
        packageHint: 'com.wearos.sideloaded',
        versionName: '1.0.0',
        fileSizeBytes: 24_680_412,
        isSplitBundle: isBundle,
        splitCount: isBundle ? 4 : 1,
      };
    }
    return invoke<ApkMetadata>('inspect_apk_file', { filePath });
  },

  async installApk(filePath: string, target?: string): Promise<string> {
    if (!isTauriRuntime()) {
      await delay(1400);
      const fileName = filePath.split(/[/\\]/).pop() || 'app.apk';
      const clean = fileName.replace(/\.(apk|apkm|xapk|apks)$/i, '');
      const pkg = `com.sideloaded.${clean.toLowerCase().replace(/[^a-z0-9]/g, '') || 'app'}`;
      if (!mockApps.some((a) => a.packageName === pkg)) {
        mockApps.unshift({
          packageName: pkg,
          label: clean,
          category: 'sideloaded',
          installer: null,
        });
      }
      return 'Success';
    }
    return invoke<string>('install_apk_file', { filePath, target });
  },

  async uninstallUserApp(packageName: string, target?: string): Promise<string> {
    if (!isTauriRuntime()) {
      await delay(350);
      mockApps = mockApps.filter((a) => a.packageName !== packageName);
      return 'Success';
    }
    return invoke<string>('uninstall_user_app', { packageName, target });
  },

  async disableSystemApp(packageName: string, label: string, target?: string): Promise<string> {
    if (!isTauriRuntime()) {
      await delay(350);
      mockApps = mockApps.filter((a) => a.packageName !== packageName);
      mockRemovedSystemApps = [
        { packageName, label, removedAt: Math.floor(Date.now() / 1000) },
        ...mockRemovedSystemApps.filter((r) => r.packageName !== packageName),
      ];
      return 'Success';
    }
    return invoke<string>('disable_system_app', { packageName, label, target });
  },

  async restoreSystemApp(packageName: string, target?: string): Promise<string> {
    if (!isTauriRuntime()) {
      await delay(350);
      const found = mockRemovedSystemApps.find((r) => r.packageName === packageName);
      mockRemovedSystemApps = mockRemovedSystemApps.filter((r) => r.packageName !== packageName);
      if (found) {
        mockApps.push({
          packageName: found.packageName,
          label: found.label,
          category: 'system',
          installer: null,
        });
      }
      return 'Package installed for user 0';
    }
    return invoke<string>('restore_system_app', { packageName, target });
  },

  async getRemovedSystemApps(): Promise<RemovedSystemApp[]> {
    if (!isTauriRuntime()) {
      return [...mockRemovedSystemApps];
    }
    return invoke<RemovedSystemApp[]>('get_removed_system_apps');
  },

  async rebootWatch(target?: string): Promise<string> {
    if (!isTauriRuntime()) {
      await delay(400);
      return 'Rebooting watch...';
    }
    return invoke<string>('reboot_watch', { target });
  },

  async sendKeyevent(keycode: number, target?: string): Promise<string> {
    if (!isTauriRuntime()) {
      await delay(150);
      return `Sent keyevent ${keycode}`;
    }
    return invoke<string>('send_watch_keyevent', { keycode, target });
  },

  async sendSwipe(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    durationMs = 220,
    target?: string
  ): Promise<string> {
    if (!isTauriRuntime()) {
      await delay(150);
      return `Sent swipe (${x1},${y1}) -> (${x2},${y2})`;
    }
    return invoke<string>('send_watch_swipe', { x1, y1, x2, y2, durationMs, target });
  },

  async openExternalUrl(url: string): Promise<void> {
    if (!isTauriRuntime()) {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
    return invoke<void>('open_external_url', { url });
  },

  async findRecentDownloadedApk(sinceEpochMs: number): Promise<string | null> {
    if (!isTauriRuntime()) {
      return null;
    }
    return invoke<string | null>('find_recent_downloaded_apk', { sinceEpochMs });
  },

  async openApkMirrorWebview(url: string): Promise<void> {
    if (!isTauriRuntime()) {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
    return invoke<void>('open_apkmirror_webview', { url });
  },

  async closeApkMirrorWebview(): Promise<void> {
    if (!isTauriRuntime()) {
      return;
    }
    return invoke<void>('close_apkmirror_webview');
  },

  async getDisplays(target?: string): Promise<DisplayInfo[]> {
    if (!isTauriRuntime()) {
      return [
        { id: '2', scrcpyId: '2', label: 'Glasses / external screen (3840x1080)', kind: 'external' },
        { id: '0', scrcpyId: '0', label: 'Built-in screen (1920x1080)', kind: 'builtIn' },
      ];
    }
    return invoke<DisplayInfo[]>('get_device_displays', { target });
  },

  async captureScreenshot(target?: string, displayId?: string): Promise<string> {
    if (!isTauriRuntime()) {
      await delay(400);
      return (
        'data:image/svg+xml;utf8,' +
        encodeURIComponent(
          '<svg xmlns="http://www.w3.org/2000/svg" width="450" height="450"><rect width="450" height="450" fill="#080a0f"/><text x="225" y="210" text-anchor="middle" fill="#0381fe" font-family="sans-serif" font-size="28" font-weight="bold">12:45</text><text x="225" y="255" text-anchor="middle" fill="#cbd5e1" font-family="sans-serif" font-size="18">Device Screen</text></svg>'
        )
      );
    }
    return invoke<string>('capture_watch_screenshot', { target, displayId });
  },

  async getWatchTweaks(target?: string): Promise<WatchTweaks> {
    if (!isTauriRuntime()) {
      return { density: 320, animationScale: 1.0 };
    }
    return invoke<WatchTweaks>('get_watch_tweaks', { target });
  },

  async setWatchDensity(density: number | null, target?: string): Promise<string> {
    if (!isTauriRuntime()) {
      await delay(250);
      return density ? `Physical density: ${density}` : 'Density reset';
    }
    return invoke<string>('set_watch_density', { density, target });
  },

  async setAnimationScale(scale: number, target?: string): Promise<string> {
    if (!isTauriRuntime()) {
      await delay(250);
      return `Animation scale set to ${scale}x`;
    }
    return invoke<string>('set_animation_scale', { scale, target });
  },

  async pushFileToWatch(filePath: string, target?: string): Promise<string> {
    if (!isTauriRuntime()) {
      await delay(600);
      const name = filePath.split(/[/\\]/).pop() || 'file';
      return `/sdcard/Download/${name}`;
    }
    return invoke<string>('push_file_to_watch', { filePath, target });
  },

  async getSavedWatches(): Promise<SavedWatchProfile[]> {
    if (!isTauriRuntime()) {
      return [];
    }
    return invoke<SavedWatchProfile[]>('get_saved_watches');
  },

  async saveWatchProfile(profile: SavedWatchProfile): Promise<void> {
    if (!isTauriRuntime()) {
      return;
    }
    return invoke<void>('save_watch_profile', { profile });
  },

  async getPcWifiSsid(): Promise<string | null> {
    if (!isTauriRuntime()) {
      return 'Home_WiFi_5G';
    }
    return invoke<string | null>('get_pc_wifi_ssid');
  },

  async getInstalledVersions(
    packages: string[],
    target?: string
  ): Promise<Record<string, string>> {
    if (!isTauriRuntime()) {
      await delay(250);
      return {
        'com.samsung.android.watch.watchface.simpleultra': '1.0.01.4045',
      };
    }
    return invoke<Record<string, string>>('get_installed_versions', { packages, target });
  },

  async startRecording(
    target?: string,
    displayId?: string,
    scrcpyDisplayId?: string,
    cropOneEye = true
  ): Promise<RecordingStartResult> {
    if (!isTauriRuntime()) {
      await delay(250);
      return { useNative: false, engine: 'webm', note: 'Browser mock mode' };
    }
    return invoke<RecordingStartResult>('start_watch_recording', {
      target,
      displayId,
      scrcpyDisplayId,
      cropOneEye,
    });
  },

  /** Saves a tear-free copy at about 30 fps next to the recording, which is kept. */
  async removeRecordingTearing(
    path: string,
    onProgress: (percent: number) => void
  ): Promise<RecordingResult> {
    if (!isTauriRuntime()) {
      for (const percent of [20, 60, 100]) {
        await delay(400);
        onProgress(percent);
      }
      return { localPath: path.replace(/\.mp4$/, '-30fps.mp4'), fileSizeBytes: 3_100_000 };
    }
    const stopListening = await listen<number>('tear-removal-progress', (e) => onProgress(e.payload));
    try {
      return await invoke<RecordingResult>('remove_recording_tearing', { path });
    } finally {
      stopListening();
    }
  },

  async checkConnection(target: string): Promise<DeviceConnection> {
    if (!isTauriRuntime()) return 'online';
    return invoke<DeviceConnection>('check_device_connection', { target });
  },

  /** Shows a Windows notification, for when WearSuite is not in front. */
  async notify(title: string, body: string): Promise<void> {
    if (!isTauriRuntime()) return;
    try {
      if ((await isPermissionGranted()) || (await requestPermission()) === 'granted') {
        sendNotification({ title, body });
      }
    } catch {
      // The message is also shown inside the app.
    }
  },

  async stopRecording(): Promise<RecordingResult> {
    if (!isTauriRuntime()) {
      await delay(500);
      return {
        localPath: 'C:\\Users\\skill\\Videos\\wearsuite-recording-mock.mp4',
        fileSizeBytes: 3_420_000,
      };
    }
    return invoke<RecordingResult>('stop_watch_recording');
  },

  async saveRecordingFile(data: Uint8Array, ext = 'webm'): Promise<RecordingResult> {
    if (!isTauriRuntime()) {
      return {
        localPath: `C:\\Users\\skill\\Videos\\wearsuite-recording-mock.${ext}`,
        fileSizeBytes: data.length,
      };
    }
    return invoke<RecordingResult>('save_recording_file', {
      data: Array.from(data),
      ext,
    });
  },
};
