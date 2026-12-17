<p align="center">
  <img src="src-tauri/icons/icon.png" alt="WearSuite Icon" width="96" height="96" />
</p>

# WearSuite — Wi-Fi Companion for Galaxy Watch & XR Glasses

> A lightweight, One UI–inspired desktop companion for Samsung Galaxy Watch (Wear OS 3/4/5+) and Android XR glasses, built with **Tauri v2**, **React 18**, **TypeScript**, **Tailwind CSS**, and **Rust**.

**Repository:** [github.com/xrvnsp/WearSuite](https://github.com/xrvnsp/WearSuite)  
**Platform:** Windows (x64 MSI & NSIS Installer)  
**Stack:** Tauri v2 · Rust (`tokio`, `mdns-sd`, `zip`) · React 18 · TypeScript · Tailwind CSS

---

## Overview

Managing apps, sideloading APKs, or safely disabling bloatware on a Wear OS smartwatch typically requires installing Android Platform Tools, finding the watch's dynamic IP and rotating Wireless Debugging port, and typing raw `adb` commands in a terminal.

**WearSuite** replaces that entire command-line workflow with a native desktop app featuring zero-config mDNS discovery, a guided setup for watches and neckbands, drag-and-drop APK/split-bundle sideloading, live screen sync, XR glasses recording, and reversible system app management.

---

## Key Features & Engineering Highlights

### 1. Zero-Config Wi-Fi Discovery & Guided Onboarding
- **Async mDNS/DNS-SD Scanner (`mdns.rs`):** Browses `_adb-tls-pairing._tcp.local.` and `_adb-tls-connect._tcp.local.` broadcasts on the local network to resolve IPv4 addresses and dynamic ports automatically, with a manual `IP:Port` fallback.
- **PC Wi-Fi SSID Detection:** Queries the host's active wireless network (`netsh wlan show interfaces` on Windows) so users immediately know which Wi-Fi network their watch needs to match.
- **Auto-Reconnect:** Persists paired watch profiles locally and scans mDNS on startup to reconnect silently when Wear OS rotates its debugging port.

### 2. Native APK & Split-Bundle Sideloading (`adb.rs`)
- **Binary `AndroidManifest.xml` (AXML) Parser:** Reads the compiled AXML string pool directly from `.apk` archives in Rust to surface package identifiers and version names before installation.
- **Atomic Split-Bundle Installer:** Inspects and extracts `.apkm`, `.xapk`, and `.apks` archives to a temporary directory and installs all splits atomically via `adb install-multiple -r`.
- **Media & File Push:** Drag-and-drop non-APK files (audio, images, documents) directly onto the window to push them to `/sdcard/Music/`, `/sdcard/Pictures/`, or `/sdcard/Download/`.

### 3. Live Watch Screen Sync & Mockup Export
- **Zero-Footprint Screen Streaming:** Streams the watch framebuffer over Wi-Fi via `adb exec-out screencap -p` directly into memory—leaving no temporary screenshot files on the watch.
- **Interactive Watch Mockup:** Composites the live watch screen behind a custom transparent-cutout Galaxy Watch bezel PNG on the Dashboard, with 1-click **Raw PNG** and **Framed Mockup PNG** export via HTML5 Canvas.

### 4. Safe System App Management & Diagnostics
- **Reversible Debloating:** Disables system packages per-user (`pm uninstall -k --user 0`) and logs every action to `removed_system_apps.json` for 1-click restoration (`cmd package install-existing`).
- **Plain-English Diagnostics (`diagnostics.rs`):** Translates raw ADB errors (watch Wi-Fi sleep, expired 6-digit pairing codes, ABI mismatches, insufficient storage) into actionable recovery checklists with collapsible technical logs.
- **OEM Watchfaces & Watch Tweaks:** Includes a curated catalog of Samsung and Google Pixel Watch faces with an embedded APKMirror webview + `Downloads` auto-installer, plus Display DPI (`wm density`) and UI animation scale controls.

### 5. XR Glasses Recording
- **Steady 60 fps (`framepump/`):** VITURE draws straight into the on-screen buffer, so Android does not see new frames and an ordinary recording drops below 10 fps. A tiny on-device helper keeps the screen refreshing, which raised it to about 59 fps.
- **Tear Removal (`detear.rs`):** The glasses draw each frame in two halves at 90 Hz while Android records at 60 Hz, so many frames are caught half-updated. The 30 fps option scores every frame for tearing and keeps the best evenly spaced ones, using Windows Media Foundation.
- **Disconnect Alerts:** Detects when a device drops off the Wi-Fi, notifies the user, and saves a running recording.

---

## Architecture

```text
wearbridge/
├── src/                        # React 18 + TypeScript + Tailwind CSS UI
│   ├── App.tsx                 # Two-pane shell, Dashboard, live screen sync, drag-and-drop
│   ├── lib/tauriApi.ts         # Typed Tauri IPC bridge + browser mock mode
│   └── components/             # OnboardingWizard, AppManager, OemWatchfaces, WatchControls
└── src-tauri/                  # Rust Tauri v2 Backend
    ├── binaries/               # Bundled adb.exe sidecar & WinUSB DLLs
    ├── framepump/              # On-device helper for steady glasses recording
    └── src/
        ├── mdns.rs             # Async mDNS discovery for Wear OS Wireless Debugging
        ├── adb.rs              # Serialized ADB runner, AXML parser, split-APK & screenshot engine
        ├── detear.rs           # Removes torn frames from glasses recordings
        ├── diagnostics.rs      # Human-readable ADB error translator
        └── lib.rs              # Tauri command handlers & embedded webview controls
```

---

## Screenshots

### XR Glasses & Neckband

| Recording at 60 or 30 fps | Neckband Dashboard |
| :---: | :---: |
| ![Glasses recording](docs/screenshots/neckband-recording.png) | ![Neckband dashboard](docs/screenshots/neckband-dashboard.png) |

| Guided Neckband Setup | Disconnect Alert |
| :---: | :---: |
| ![Neckband setup](docs/screenshots/neckband-onboarding.png) | ![Disconnect alert](docs/screenshots/disconnected.png) |

### Galaxy Watch

| Guided Watch Setup | Dashboard & Live Watch Screen |
| :---: | :---: |
| ![Watch setup](docs/screenshots/onboarding.png) | ![Dashboard](docs/screenshots/dashboard.png) |

| Watch Controls & Screenshot Export | App Manager |
| :---: | :---: |
| ![Watch Controls](docs/screenshots/controls.png) | ![App Manager](docs/screenshots/apps.png) |

| OEM Watchfaces |
| :---: |
| ![OEM Watchfaces](docs/screenshots/watchfaces.png) |

*Screenshots use example devices and data.*
