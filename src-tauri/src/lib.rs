mod adb;
mod detear;
mod diagnostics;
mod mdns;
mod oem_updates;

use adb::{
    AdbManager, ApkMetadata, DeviceConnection, DisplayInfo, RecordingResult, RecordingStartResult, RemovedSystemApp,
    SavedWatchProfile, WatchApp, WatchTelemetry, WatchTweaks,
};
use diagnostics::DiagnosticReport;
use mdns::DiscoveredWatch;
use std::fs;
use std::time::UNIX_EPOCH;
use tauri::{Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_shell::ShellExt;

#[tauri::command]
async fn scan_watches(timeout_ms: Option<u64>) -> Result<Vec<DiscoveredWatch>, DiagnosticReport> {
    mdns::scan_wifi_watches(timeout_ms.unwrap_or(3500))
        .await
        .map_err(|e| DiagnosticReport::from_adb_error("Wi-Fi mDNS scan", &e))
}

#[tauri::command]
async fn pair_watch(
    state: State<'_, AdbManager>,
    ip: String,
    port: u16,
    code: String,
) -> Result<String, DiagnosticReport> {
    state.pair_watch(&ip, port, &code).await
}

#[tauri::command]
async fn connect_watch(
    state: State<'_, AdbManager>,
    ip: String,
    port: u16,
) -> Result<String, DiagnosticReport> {
    state.connect_watch(&ip, port).await
}

#[tauri::command]
async fn disconnect_watch(
    state: State<'_, AdbManager>,
    target: Option<String>,
) -> Result<String, DiagnosticReport> {
    state.disconnect_watch(target.as_deref()).await
}

#[tauri::command]
async fn get_watch_telemetry(
    state: State<'_, AdbManager>,
    target: Option<String>,
) -> Result<WatchTelemetry, DiagnosticReport> {
    state.get_telemetry(target.as_deref()).await
}

#[tauri::command]
async fn list_watch_apps(
    state: State<'_, AdbManager>,
    target: Option<String>,
) -> Result<Vec<WatchApp>, DiagnosticReport> {
    state.list_packages(target.as_deref()).await
}

#[tauri::command]
async fn check_oem_update(
    state: State<'_, AdbManager>,
    package_name: String,
) -> Result<oem_updates::OemVersion, String> {
    let installed = state.get_package_version(&package_name, None).await
        .map_err(|report| report.summary)?;
    oem_updates::check_version(&package_name, &installed).await
}

#[tauri::command]
async fn inspect_apk_file(file_path: String) -> Result<ApkMetadata, DiagnosticReport> {
    AdbManager::inspect_apk(&file_path)
}

#[tauri::command]
async fn install_apk_file(
    state: State<'_, AdbManager>,
    file_path: String,
    target: Option<String>,
) -> Result<String, DiagnosticReport> {
    state.install_apk(&file_path, target.as_deref()).await
}

#[tauri::command]
async fn uninstall_user_app(
    state: State<'_, AdbManager>,
    package_name: String,
    target: Option<String>,
) -> Result<String, DiagnosticReport> {
    state
        .uninstall_user_app(&package_name, target.as_deref())
        .await
}

#[tauri::command]
async fn disable_system_app(
    state: State<'_, AdbManager>,
    package_name: String,
    label: String,
    target: Option<String>,
) -> Result<String, DiagnosticReport> {
    state
        .disable_system_app(&package_name, &label, target.as_deref())
        .await
}

#[tauri::command]
async fn restore_system_app(
    state: State<'_, AdbManager>,
    package_name: String,
    target: Option<String>,
) -> Result<String, DiagnosticReport> {
    state
        .restore_system_app(&package_name, target.as_deref())
        .await
}

#[tauri::command]
async fn get_removed_system_apps() -> Result<Vec<RemovedSystemApp>, DiagnosticReport> {
    AdbManager::get_removed_system_apps()
}

#[tauri::command]
async fn reboot_watch(
    state: State<'_, AdbManager>,
    target: Option<String>,
) -> Result<String, DiagnosticReport> {
    state.reboot_watch(target.as_deref()).await
}

#[tauri::command]
async fn send_watch_keyevent(
    state: State<'_, AdbManager>,
    keycode: u16,
    target: Option<String>,
) -> Result<String, DiagnosticReport> {
    state.send_keyevent(keycode, target.as_deref()).await
}

#[tauri::command]
async fn send_watch_swipe(
    state: State<'_, AdbManager>,
    x1: u16,
    y1: u16,
    x2: u16,
    y2: u16,
    duration_ms: Option<u16>,
    target: Option<String>,
) -> Result<String, DiagnosticReport> {
    state
        .send_swipe(x1, y1, x2, y2, duration_ms.unwrap_or(220), target.as_deref())
        .await
}

#[tauri::command]
async fn open_external_url(app: tauri::AppHandle, url: String) -> Result<(), DiagnosticReport> {
    if !url.starts_with("https://") {
        return Err(DiagnosticReport::from_adb_error(
            "Open URL",
            "Only HTTPS URLs are permitted.",
        ));
    }
    #[allow(deprecated)]
    app.shell().open(&url, None).map_err(|e| {
        DiagnosticReport::from_adb_error("Open browser", &format!("Failed to open URL: {e}"))
    })
}

#[tauri::command]
async fn open_apkmirror_webview(app: tauri::AppHandle, url: String) -> Result<(), DiagnosticReport> {
    if !url.starts_with("https://www.apkmirror.com/") {
        return Err(DiagnosticReport::from_adb_error(
            "Open APKMirror",
            "Only APKMirror HTTPS URLs are permitted.",
        ));
    }
    let parsed: tauri::Url = url.parse().map_err(|e| {
        DiagnosticReport::from_adb_error("Open APKMirror", &format!("Invalid URL: {e}"))
    })?;

    if let Some(existing) = app.get_webview_window("apkmirror") {
        let _ = existing.navigate(parsed);
        let _ = existing.set_focus();
        return Ok(());
    }

    WebviewWindowBuilder::new(&app, "apkmirror", WebviewUrl::External(parsed))
        .title("APKMirror — Download Watch Face")
        .inner_size(1024.0, 720.0)
        .resizable(true)
        .build()
        .map_err(|e| {
            DiagnosticReport::from_adb_error("Open APKMirror", &format!("Window error: {e}"))
        })?;

    Ok(())
}

#[tauri::command]
async fn close_apkmirror_webview(app: tauri::AppHandle) -> Result<(), DiagnosticReport> {
    if let Some(existing) = app.get_webview_window("apkmirror") {
        let _ = existing.close();
    }
    Ok(())
}

#[tauri::command]
async fn get_device_displays(
    state: State<'_, AdbManager>,
    target: Option<String>,
) -> Result<Vec<DisplayInfo>, DiagnosticReport> {
    state.get_displays(target.as_deref()).await
}

#[tauri::command]
async fn capture_watch_screenshot(
    state: State<'_, AdbManager>,
    target: Option<String>,
    display_id: Option<String>,
) -> Result<String, DiagnosticReport> {
    state
        .capture_screenshot(target.as_deref(), display_id.as_deref())
        .await
}

#[tauri::command]
async fn get_watch_tweaks(
    state: State<'_, AdbManager>,
    target: Option<String>,
) -> Result<WatchTweaks, DiagnosticReport> {
    state.get_tweaks(target.as_deref()).await
}

#[tauri::command]
async fn set_watch_density(
    state: State<'_, AdbManager>,
    density: Option<u32>,
    target: Option<String>,
) -> Result<String, DiagnosticReport> {
    state.set_density(density, target.as_deref()).await
}

#[tauri::command]
async fn set_watch_animation_scale(
    state: State<'_, AdbManager>,
    scale: f32,
    target: Option<String>,
) -> Result<String, DiagnosticReport> {
    state.set_animation_scale(scale, target.as_deref()).await
}

#[tauri::command]
async fn push_file_to_watch(
    state: State<'_, AdbManager>,
    file_path: String,
    target: Option<String>,
) -> Result<String, DiagnosticReport> {
    state.push_file(&file_path, target.as_deref()).await
}

#[tauri::command]
async fn get_saved_watches() -> Result<Vec<SavedWatchProfile>, DiagnosticReport> {
    AdbManager::get_saved_watches()
}

#[tauri::command]
async fn save_watch_profile(profile: SavedWatchProfile) -> Result<(), DiagnosticReport> {
    AdbManager::save_watch_profile(profile)
}

#[tauri::command]
async fn get_installed_versions(
    state: State<'_, AdbManager>,
    packages: Vec<String>,
    target: Option<String>,
) -> Result<std::collections::HashMap<String, String>, DiagnosticReport> {
    state
        .get_installed_versions(&packages, target.as_deref())
        .await
}

#[tauri::command]
async fn start_watch_recording(
    state: State<'_, AdbManager>,
    target: Option<String>,
    display_id: Option<String>,
    scrcpy_display_id: Option<String>,
    crop_one_eye: Option<bool>,
) -> Result<RecordingStartResult, DiagnosticReport> {
    state
        .start_recording(
            target.as_deref(),
            display_id.as_deref(),
            scrcpy_display_id.as_deref(),
            crop_one_eye.unwrap_or(true),
        )
        .await
}

#[tauri::command]
async fn stop_watch_recording(
    state: State<'_, AdbManager>,
) -> Result<RecordingResult, DiagnosticReport> {
    state.stop_recording().await
}

/// Saves a tear-free copy of a glasses recording at about 30 fps next to it. The original is kept.
#[tauri::command]
async fn remove_recording_tearing(
    app: tauri::AppHandle,
    path: String,
) -> Result<RecordingResult, DiagnosticReport> {
    let input = std::path::PathBuf::from(path);
    let stem = input.file_stem().unwrap_or_default().to_string_lossy().to_string();
    let output = input.with_file_name(format!("{stem}-30fps.mp4"));
    let saved = output.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let last = std::cell::Cell::new(u32::MAX);
        detear::remove_tearing(&input, &output, &|percent| {
            if last.replace(percent) != percent {
                let _ = app.emit("tear-removal-progress", percent);
            }
        })
    })
    .await
    .map_err(|e| e.to_string())
    .and_then(|r| r)
    .map_err(|e| DiagnosticReport::from_adb_error("Remove tearing", &e))?;
    Ok(RecordingResult {
        file_size_bytes: fs::metadata(&saved).map(|m| m.len()).unwrap_or(0),
        local_path: saved.to_string_lossy().to_string(),
    })
}

#[tauri::command]
async fn check_device_connection(
    state: State<'_, AdbManager>,
    target: String,
) -> Result<DeviceConnection, ()> {
    Ok(state.check_connection(&target).await)
}

#[tauri::command]
async fn save_recording_file(
    data: Vec<u8>,
    ext: String,
) -> Result<RecordingResult, DiagnosticReport> {
    AdbManager::save_recording_bytes(data, &ext)
}

#[tauri::command]
async fn get_pc_wifi_ssid() -> Result<Option<String>, DiagnosticReport> {
    #[cfg(target_os = "windows")]
    {
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let output = tokio::process::Command::new("netsh")
            .args(["wlan", "show", "interfaces"])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .await;

        if let Ok(out) = output {
            let text = String::from_utf8_lossy(&out.stdout);
            for line in text.lines() {
                let trimmed = line.trim();
                if trimmed.starts_with("SSID") && !trimmed.starts_with("SSID BSSID") {
                    if let Some((_, val)) = trimmed.split_once(':') {
                        let ssid = val.trim().to_string();
                        if !ssid.is_empty() {
                            return Ok(Some(ssid));
                        }
                    }
                }
            }
        }
        return Ok(None);
    }

    #[cfg(target_os = "macos")]
    {
        let output = tokio::process::Command::new("networksetup")
            .args(["-getairportnetwork", "en0"])
            .output()
            .await;
        if let Ok(out) = output {
            let text = String::from_utf8_lossy(&out.stdout);
            if let Some((_, val)) = text.split_once(':') {
                let ssid = val.trim().to_string();
                if !ssid.is_empty() && !ssid.to_lowercase().contains("not associated") {
                    return Ok(Some(ssid));
                }
            }
        }
        return Ok(None);
    }

    #[cfg(target_os = "linux")]
    {
        let output = tokio::process::Command::new("iwgetid")
            .args(["-r"])
            .output()
            .await;
        if let Ok(out) = output {
            let ssid = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if !ssid.is_empty() {
                return Ok(Some(ssid));
            }
        }
        return Ok(None);
    }
}

#[tauri::command]
async fn find_recent_downloaded_apk(since_epoch_ms: u64) -> Result<Option<String>, DiagnosticReport> {
    let Some(downloads_dir) = dirs::download_dir() else {
        return Ok(None);
    };
    let Ok(entries) = fs::read_dir(&downloads_dir) else {
        return Ok(None);
    };

    let mut newest: Option<(u64, String)> = None;

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_lowercase())
            .unwrap_or_default();

        if !matches!(ext.as_str(), "apk" | "apkm" | "xapk" | "apks") {
            continue;
        }

        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if meta.len() == 0 {
            continue;
        }

        let modified_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);

        if modified_ms >= since_epoch_ms {
            let path_str = path.to_string_lossy().to_string();
            if newest
                .as_ref()
                .map(|(ts, _)| modified_ms > *ts)
                .unwrap_or(true)
            {
                newest = Some((modified_ms, path_str));
            }
        }
    }

    Ok(newest.map(|(_, p)| p))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_notification::init())
        .manage(AdbManager::new())
        .invoke_handler(tauri::generate_handler![
            scan_watches,
            pair_watch,
            connect_watch,
            disconnect_watch,
            get_watch_telemetry,
            list_watch_apps,
            check_oem_update,
            inspect_apk_file,
            install_apk_file,
            uninstall_user_app,
            disable_system_app,
            restore_system_app,
            get_removed_system_apps,
            reboot_watch,
            send_watch_keyevent,
            send_watch_swipe,
            open_external_url,
            open_apkmirror_webview,
            close_apkmirror_webview,
            find_recent_downloaded_apk,
            get_device_displays,
            capture_watch_screenshot,
            get_watch_tweaks,
            set_watch_density,
            set_watch_animation_scale,
            push_file_to_watch,
            get_saved_watches,
            save_watch_profile,
            get_installed_versions,
            start_watch_recording,
            stop_watch_recording,
            save_recording_file,
            remove_recording_tearing,
            check_device_connection,
            get_pc_wifi_ssid,
        ])
        .build(tauri::generate_context!())
        .expect("error while building WearSuite")
        .run(|_app, event| {
            if let tauri::RunEvent::Exit = event {
                AdbManager::shutdown_adb();
            }
        });
}
