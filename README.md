<p align="center">
  <img src="src-tauri/icons/icon.png" alt="WearSuite Icon" width="96" height="96" />
</p>

# WearSuite — Wi-Fi Companion for Galaxy Watch & Wear OS

**WearSuite** is a lightweight, One UI–inspired desktop companion for Samsung Galaxy Watch (Wear OS 3/4/5+) built with **Tauri v2**, **React 18 + TypeScript**, **Tailwind CSS**, and **Rust**. It replaces manual IP/port typing and command-line ADB with zero-config Wi-Fi discovery, a guided circular-watch onboarding wizard, drag-and-drop APK/bundle sideloading, live watch screen mirroring, and safe system app management.

- **Download Windows Installers (`.exe` / `.msi`):** [GitHub Releases](https://github.com/xrvnsp/WearSuite/releases/latest) *(bundled with `adb.exe` & `scrcpy` — no separate Platform Tools install required)*
- **License:** [MIT](LICENSE)

---

## Supported Devices

### Samsung Galaxy Watch Series (Wear OS 3 / 4 / 5+)
- Galaxy Watch4 / Watch4 Classic
- Galaxy Watch5 / Watch5 Pro
- Galaxy Watch6 / Watch6 Classic
- Galaxy Watch FE
- Galaxy Watch7 / Watch Ultra
- Galaxy Watch8 / Watch8 Classic

### Supported XR Glasses & Android XR Neckbands
- **VITURE Luma Ultra XR Glasses** (paired with **VITURE Neckband / Neckband Pro**)
- **XREAL** / **Rokid** / **RayNeo** Android XR companions & multi-display XR devices
- Includes automatic **XR / Neckband** mode detection, multi-display selector (`scrcpy --list-displays`), **16:9 One-Eye SBS stereo cropping**, and **30–60 FPS hardware MP4 recording**

---

## Screenshots

| Onboarding & Watch Mockup | Dashboard & Live Watch Screen |
| :---: | :---: |
| ![Onboarding](docs/screenshots/onboarding.png) | ![Dashboard](docs/screenshots/dashboard.png) |

| OEM Watchfaces | Watch Controls & Screenshot Export |
| :---: | :---: |
| ![OEM Watchfaces](docs/screenshots/watchfaces.png) | ![Watch Controls](docs/screenshots/controls.png) |

---

## Features

- **Zero-Config Wi-Fi Discovery (`mdns-sd`):** Automatically discovers `_adb-tls-pairing._tcp.local.` and `_adb-tls-connect._tcp.local.` broadcasts, displays your PC's active Wi-Fi SSID, and includes a manual `IP:Port` fallback.
- **Guided 5-Step Onboarding Wizard:** Interactive Galaxy Watch bezel mockup highlights exact menu items to tap, with a 6-box auto-advancing pairing code input and **Auto-Reconnect** for saved watch profiles.
- **Watch Screen Sync:** Wakes the watch and captures its screen once when connected, without leaving temporary files on the watch. Manual refresh is available; automatic refresh is off by default and can be enabled from the Dashboard.
- **Global Drag-and-Drop Sideloading:** Drop `.apk`, `.apkm`, `.xapk`, or `.apks` anywhere on the window. Parses binary `AndroidManifest.xml` (AXML) metadata and installs split bundles atomically via `adb install-multiple -r`.
- **OEM Watchfaces Tab:** Curated catalog of official Samsung Galaxy Watch & Google Pixel Watch faces with an embedded APKMirror window and automatic `Downloads` watcher.
- **Categorized App Manager & Safe Debloating:** Separate tabs for *User Apps*, *Sideloaded*, and *System Apps*, batch uninstall, 1-click safe debloat presets (`pm uninstall -k --user 0`), and a *Removed System Apps* 1-click restore drawer (`cmd package install-existing`).
- **Watch Controls & Tweaks:** 1-click Screenshot & Framed Mockup PNG export, Display DPI scaling (`wm density`), UI Animation speed (`0.0x` / `0.5x` / `1.0x`), media/file drag-and-drop push, hardware keyevents, and reboot.
- **Human-Readable Diagnostics:** Translates raw ADB failures into plain-English recovery steps with collapsible technical logs.

---

## Tech Stack

| Layer | Choice | Purpose |
| :--- | :--- | :--- |
| Desktop Shell | **Tauri v2** | Compact native installer, drag-and-drop, bundled `adb` sidecar |
| Frontend UI | **React 18 + TypeScript** | Reactive state, onboarding wizard, categorized app manager |
| Styling | **Tailwind CSS** | Dark One UI–inspired surfaces (`#0b0d12`, `#151922`), `#0381fe` accent |
| Backend Service | **Rust** (`tokio`, `mdns-sd`, `zip`) | Async mDNS scanning, serialized ADB execution, AXML & split-APK parsing |
| Device Bridge | **Bundled `adb` Sidecar** | Android Platform Tools packaged in `src-tauri/binaries/` |

---

## Build & Run

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Preview UI in browser (mocked watch mode):**
   ```bash
   npm run dev
   ```
3. **Run full desktop app:**
   ```bash
   npm run tauri dev
   ```
4. **Build release installer:**
   ```bash
   npm run tauri build
   ```
   *(On Windows, run from Developer PowerShell for VS 2022 or initialize `vcvars64.bat` first.)*

---

## License

Licensed under the [MIT License](LICENSE).
