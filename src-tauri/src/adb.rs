use crate::diagnostics::DiagnosticReport;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tokio::process::Command;
use tokio::sync::Mutex;
use zip::ZipArchive;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchTelemetry {
    pub connected: bool,
    pub target: String,
    pub model: String,
    pub android_version: String,
    pub battery_level: u8,
    pub is_charging: bool,
    pub storage_used_mb: u64,
    pub storage_total_mb: u64,
    pub storage_free_mb: u64,
    pub user_app_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchApp {
    pub package_name: String,
    pub label: String,
    pub category: String,
    pub installer: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApkMetadata {
    pub file_path: String,
    pub file_name: String,
    pub app_name: String,
    pub package_hint: String,
    pub version_name: Option<String>,
    pub file_size_bytes: u64,
    pub is_split_bundle: bool,
    pub split_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchTweaks {
    pub density: Option<u32>,
    pub animation_scale: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedWatchProfile {
    pub model: String,
    pub ip: String,
    pub port: u16,
    pub last_connected_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemovedSystemApp {
    pub package_name: String,
    pub label: String,
    pub removed_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordingResult {
    pub local_path: String,
    pub file_size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayInfo {
    pub id: String,
    pub scrcpy_id: String,
    pub label: String,
    pub kind: DisplayKind,
}

/// What a display is, in the order the app lists them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DisplayKind {
    /// A physical external screen: the XR glasses. Only exists while the glasses are awake.
    External,
    BuiltIn,
    /// A hidden virtual display. VITURE's launcher runs every open app in one of these.
    AppWindow,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DeviceConnection {
    Online,
    /// adb has lost it.
    Gone,
    /// Still listed by adb but silent: out of Wi-Fi range, asleep, or just very busy.
    NoAnswer,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordingStartResult {
    pub use_native: bool,
    pub engine: String,
    pub note: Option<String>,
}

/// On-device helper for smooth XR recordings. Source and build steps: `src-tauri/framepump`.
const FRAME_PUMP_JAR: &[u8] = include_bytes!("../framepump/framepump.jar");
const FRAME_PUMP_REMOTE_PATH: &str = "/data/local/tmp/wearsuite_framepump.jar";

struct RecordingSession {
    child: tokio::process::Child,
    /// Keeps an XR display compositing while it is recorded (see `start_frame_pump`).
    frame_pump: Option<tokio::process::Child>,
    target: Option<String>,
    remote_path: String,
    local_path: Option<PathBuf>,
    log_path: Option<PathBuf>,
    is_scrcpy: bool,
}

pub struct AdbManager {
    lock: Mutex<()>,
    active_target: Mutex<Option<String>>,
    recording: Mutex<Option<RecordingSession>>,
}

impl AdbManager {
    pub fn new() -> Self {
        Self {
            lock: Mutex::new(()),
            active_target: Mutex::new(None),
            recording: Mutex::new(None),
        }
    }

    fn resolve_adb_binary() -> String {
        if let Ok(exe_path) = std::env::current_exe() {
            if let Some(dir) = exe_path.parent() {
                let candidates = [
                    "adb.exe",
                    "adb",
                    "adb-x86_64-pc-windows-msvc.exe",
                    "adb-aarch64-apple-darwin",
                    "adb-x86_64-apple-darwin",
                    "adb-x86_64-unknown-linux-gnu",
                ];
                for candidate in candidates {
                    let path = dir.join(candidate);
                    if path.exists() {
                        return path.to_string_lossy().to_string();
                    }
                }
            }
        }
        "adb".to_string()
    }

    fn resolve_scrcpy_binary() -> Option<(String, Option<String>)> {
        if let Ok(exe_path) = std::env::current_exe() {
            if let Some(dir) = exe_path.parent() {
                let candidates = [
                    "scrcpy.exe",
                    "scrcpy",
                    "scrcpy-x86_64-pc-windows-msvc.exe",
                ];
                for candidate in candidates {
                    let path = dir.join(candidate);
                    if path.exists() {
                        let server = dir.join("scrcpy-server");
                        let server_str = if server.exists() {
                            Some(server.to_string_lossy().to_string())
                        } else {
                            None
                        };
                        return Some((path.to_string_lossy().to_string(), server_str));
                    }
                }
            }
        }
        None
    }

    async fn run_adb(&self, action: &str, args: &[&str]) -> Result<String, DiagnosticReport> {
        let _guard = self.lock.lock().await;
        let adb_bin = Self::resolve_adb_binary();

        let mut cmd = Command::new(&adb_bin);
        cmd.args(args);
        cmd.kill_on_drop(true);

        #[cfg(target_os = "windows")]
        {
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let output = cmd.output().await.map_err(|e| {
            DiagnosticReport::from_adb_error(action, &format!("adb_not_found: {e}"))
        })?;

        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let combined = if stderr.is_empty() {
            stdout.clone()
        } else if stdout.is_empty() {
            stderr.clone()
        } else {
            format!("{stdout}\n{stderr}")
        };

        if !output.status.success() {
            return Err(DiagnosticReport::from_adb_error(action, &combined));
        }

        let lower = combined.to_lowercase();
        if lower.contains("failed to connect")
            || lower.contains("unable to connect")
            || lower.contains("failed:")
            || lower.contains("failure [")
        {
            return Err(DiagnosticReport::from_adb_error(action, &combined));
        }

        Ok(combined)
    }

    async fn run_for_target(
        &self,
        action: &str,
        target: Option<&str>,
        args: &[&str],
    ) -> Result<String, DiagnosticReport> {
        let resolved = match target {
            Some(t) if !t.trim().is_empty() => Some(t.to_string()),
            _ => self.active_target.lock().await.clone(),
        };

        if let Some(t) = resolved {
            let mut full_args = vec!["-s", t.as_str()];
            full_args.extend_from_slice(args);
            self.run_adb(action, &full_args).await
        } else {
            self.run_adb(action, args).await
        }
    }

    pub async fn pair_watch(
        &self,
        ip: &str,
        port: u16,
        code: &str,
    ) -> Result<String, DiagnosticReport> {
        let addr = format!("{ip}:{port}");
        let output = self.run_adb("Pair watch", &["pair", &addr, code]).await?;
        if !output.contains("Successfully paired to") {
            return Err(DiagnosticReport::from_adb_error("Pair watch", &output));
        }
        Ok(output)
    }

    pub async fn connect_watch(&self, ip: &str, port: u16) -> Result<String, DiagnosticReport> {
        let addr = format!("{ip}:{port}");
        let res = self.run_adb("Connect watch", &["connect", &addr]).await?;
        if !res.lines().any(|line| line.starts_with("connected to ") || line.starts_with("already connected to ")) {
            return Err(DiagnosticReport::from_adb_error("Connect watch", &res));
        }
        let mut active = self.active_target.lock().await;
        *active = Some(addr);
        Ok(res)
    }

    pub async fn disconnect_watch(&self, target: Option<&str>) -> Result<String, DiagnosticReport> {
        let resolved = match target {
            Some(t) if !t.trim().is_empty() => Some(t.to_string()),
            _ => self.active_target.lock().await.clone(),
        };
        let res = if let Some(addr) = resolved {
            self.run_adb("Disconnect watch", &["disconnect", &addr]).await
        } else {
            self.run_adb("Disconnect watch", &["disconnect"]).await
        };
        let mut active = self.active_target.lock().await;
        *active = None;
        res
    }

    /// Runs adb for at most five seconds without waiting for other adb work, which hangs when a device
    /// vanishes. None means it did not finish in time.
    async fn run_adb_now(args: &[&str]) -> Option<std::io::Result<std::process::Output>> {
        let mut cmd = Command::new(Self::resolve_adb_binary());
        cmd.args(args);
        cmd.kill_on_drop(true);
        #[cfg(target_os = "windows")]
        {
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        tokio::time::timeout(std::time::Duration::from_secs(5), cmd.output())
            .await
            .ok()
    }

    /// Whether the device still answers. A device that left the Wi-Fi can stay "connected" in adb for
    /// minutes, so this asks it something.
    pub async fn check_connection(&self, target: &str) -> DeviceConnection {
        match Self::run_adb_now(&["-s", target, "shell", "echo", "ok"]).await {
            Some(Ok(out)) if out.status.success() && out.stdout.starts_with(b"ok") => {
                DeviceConnection::Online
            }
            Some(_) => DeviceConnection::Gone,
            None => DeviceConnection::NoAnswer,
        }
    }

    pub async fn get_telemetry(
        &self,
        target: Option<&str>,
    ) -> Result<WatchTelemetry, DiagnosticReport> {
        let resolved_target = match target {
            Some(t) if !t.trim().is_empty() => t.to_string(),
            _ => self
                .active_target
                .lock()
                .await
                .clone()
                .unwrap_or_else(|| "connected-watch".to_string()),
        };

        let model = self
            .run_for_target(
                "Read watch model",
                Some(&resolved_target),
                &["shell", "getprop", "ro.product.model"],
            )
            .await
            .unwrap_or_else(|_| "Galaxy Watch".to_string());

        let android_version = self
            .run_for_target(
                "Read Wear OS version",
                Some(&resolved_target),
                &["shell", "getprop", "ro.build.version.release"],
            )
            .await
            .unwrap_or_else(|_| "14".to_string());

        let battery_dump = self
            .run_for_target(
                "Read battery status",
                Some(&resolved_target),
                &["shell", "dumpsys", "battery"],
            )
            .await?;

        let (battery_level, is_charging) = parse_battery(&battery_dump);

        let df_out = self
            .run_for_target(
                "Read storage usage",
                Some(&resolved_target),
                &["shell", "df", "-m", "/data"],
            )
            .await
            .unwrap_or_default();

        let (storage_total_mb, storage_used_mb, storage_free_mb) = parse_df_megabytes(&df_out);

        let user_pkgs = self
            .run_for_target(
                "Count user apps",
                Some(&resolved_target),
                &["shell", "pm", "list", "packages", "-3"],
            )
            .await
            .unwrap_or_default();

        let user_app_count = user_pkgs
            .lines()
            .filter(|l| l.trim().starts_with("package:"))
            .count();

        Ok(WatchTelemetry {
            connected: true,
            target: resolved_target,
            model: if model.is_empty() {
                "Galaxy Watch".to_string()
            } else {
                model
            },
            android_version: if android_version.is_empty() {
                "Wear OS".to_string()
            } else {
                format!("Wear OS (Android {android_version})")
            },
            battery_level,
            is_charging,
            storage_used_mb,
            storage_total_mb,
            storage_free_mb,
            user_app_count,
        })
    }

    pub async fn list_packages(
        &self,
        target: Option<&str>,
    ) -> Result<Vec<WatchApp>, DiagnosticReport> {
        let third_party = self
            .run_for_target(
                "List installed user apps",
                target,
                &["shell", "pm", "list", "packages", "-3", "-i"],
            )
            .await?;

        let system_out = self
            .run_for_target(
                "List system apps",
                target,
                &["shell", "pm", "list", "packages", "-s"],
            )
            .await?;

        let mut apps = Vec::new();

        for line in third_party.lines() {
            let trimmed = line.trim();
            if !trimmed.starts_with("package:") {
                continue;
            }
            let rest = trimmed.trim_start_matches("package:");
            let mut parts = rest.split("installer=");
            let pkg = parts.next().unwrap_or("").trim().to_string();
            if pkg.is_empty() {
                continue;
            }
            let installer = parts
                .next()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty() && s != "null");

            let category = match installer.as_deref() {
                Some("com.android.vending") | Some("com.sec.android.app.samsungapps") => "user",
                _ => "sideloaded",
            };

            apps.push(WatchApp {
                label: humanize_package_name(&pkg),
                package_name: pkg,
                category: category.to_string(),
                installer,
            });
        }

        for line in system_out.lines() {
            let trimmed = line.trim();
            if !trimmed.starts_with("package:") {
                continue;
            }
            let pkg = trimmed.trim_start_matches("package:").trim().to_string();
            if pkg.is_empty() {
                continue;
            }
            apps.push(WatchApp {
                label: humanize_package_name(&pkg),
                package_name: pkg,
                category: "system".to_string(),
                installer: None,
            });
        }

        apps.sort_by(|a, b| a.label.to_lowercase().cmp(&b.label.to_lowercase()));
        Ok(apps)
    }

    pub async fn get_package_version(
        &self,
        package_name: &str,
        target: Option<&str>,
    ) -> Result<String, DiagnosticReport> {
        if package_name.is_empty()
            || !package_name.chars().all(|character| character.is_ascii_alphanumeric() || character == '.' || character == '_')
        {
            return Err(DiagnosticReport::from_adb_error("Read package version", "Invalid package name"));
        }
        let output = self.run_for_target(
            "Read package version",
            target,
            &["shell", "dumpsys", "package", package_name],
        ).await?;
        output.lines()
            .find_map(|line| line.trim().strip_prefix("versionName=").map(str::trim))
            .filter(|version| !version.is_empty())
            .map(str::to_string)
            .ok_or_else(|| DiagnosticReport::from_adb_error("Read package version", "The watch did not report a version for this package."))
    }

    pub fn inspect_apk(file_path: &str) -> Result<ApkMetadata, DiagnosticReport> {
        let path = Path::new(file_path);
        if !path.exists() {
            return Err(DiagnosticReport::from_adb_error(
                "Inspect APK",
                "Selected file does not exist on disk.",
            ));
        }

        let meta = fs::metadata(path).map_err(|e| {
            DiagnosticReport::from_adb_error("Inspect APK", &format!("Failed to read file: {e}"))
        })?;

        let file_name = path
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "package.apk".to_string());

        let ext = path
            .extension()
            .map(|e| e.to_string_lossy().to_lowercase())
            .unwrap_or_default();

        let is_split_bundle = matches!(ext.as_str(), "apkm" | "xapk" | "apks");
        let mut split_count = 1usize;
        let mut app_name = path
            .file_stem()
            .map(|s| s.to_string_lossy().replace(['_', '-'], " "))
            .unwrap_or_else(|| file_name.clone());
        let mut package_hint = "Wear OS Package".to_string();
        let mut version_name: Option<String> = None;

        if is_split_bundle {
            let file = fs::File::open(path).map_err(|e| {
                DiagnosticReport::from_adb_error(
                    "Inspect split bundle",
                    &format!("Cannot open archive: {e}"),
                )
            })?;
            let mut archive = ZipArchive::new(file).map_err(|e| {
                DiagnosticReport::from_adb_error(
                    "Inspect split bundle",
                    &format!("Invalid zip/bundle archive: {e}"),
                )
            })?;

            let mut apk_entries = 0usize;
            for i in 0..archive.len() {
                if let Ok(mut entry) = archive.by_index(i) {
                    let name = entry.name().to_lowercase();
                    if name.ends_with(".apk") {
                        apk_entries += 1;
                    } else if name == "manifest.json" || name == "info.json" {
                        let mut buf = String::new();
                        if entry.read_to_string(&mut buf).is_ok() {
                            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&buf) {
                                if let Some(n) = val
                                    .get("name")
                                    .or_else(|| val.get("app_name"))
                                    .and_then(|v| v.as_str())
                                {
                                    app_name = n.to_string();
                                }
                                if let Some(p) = val
                                    .get("package_name")
                                    .or_else(|| val.get("pname"))
                                    .and_then(|v| v.as_str())
                                {
                                    package_hint = p.to_string();
                                }
                                if let Some(v) = val
                                    .get("version_name")
                                    .or_else(|| val.get("vname"))
                                    .and_then(|v| v.as_str())
                                {
                                    version_name = Some(v.to_string());
                                }
                            }
                        }
                    }
                }
            }
            split_count = apk_entries.max(1);
        } else if let Ok(file) = fs::File::open(path) {
            if let Ok(mut archive) = ZipArchive::new(file) {
                if let Ok(mut manifest) = archive.by_name("AndroidManifest.xml") {
                    let mut buf = Vec::new();
                    if manifest.read_to_end(&mut buf).is_ok() {
                        if let Some((pkg, ver)) = parse_axml_package_and_version(&buf) {
                            package_hint = pkg.clone();
                            app_name = humanize_package_name(&pkg);
                            version_name = ver;
                        }
                    }
                }
            }
        }

        Ok(ApkMetadata {
            file_path: file_path.to_string(),
            file_name,
            app_name,
            package_hint,
            version_name,
            file_size_bytes: meta.len(),
            is_split_bundle,
            split_count,
        })
    }

    pub async fn install_apk(
        &self,
        file_path: &str,
        target: Option<&str>,
    ) -> Result<String, DiagnosticReport> {
        let path = Path::new(file_path);
        let ext = path
            .extension()
            .map(|e| e.to_string_lossy().to_lowercase())
            .unwrap_or_default();

        if matches!(ext.as_str(), "apkm" | "xapk" | "apks") {
            let temp_dir = create_temp_extract_dir()?;
            let extracted_apks = extract_bundle_apks(path, &temp_dir)?;

            if extracted_apks.is_empty() {
                let _ = fs::remove_dir_all(&temp_dir);
                return Err(DiagnosticReport::from_adb_error(
                    "Install split bundle",
                    "No .apk files were found inside the selected bundle.",
                ));
            }

            let mut args: Vec<&str> = vec!["install-multiple", "-r"];
            let path_strings: Vec<String> = extracted_apks
                .iter()
                .map(|p| p.to_string_lossy().to_string())
                .collect();
            for p in &path_strings {
                args.push(p.as_str());
            }

            let result = self.run_for_target("Install split APK", target, &args).await;
            let _ = fs::remove_dir_all(&temp_dir);
            result
        } else {
            self.run_for_target("Install APK", target, &["install", "-r", file_path])
                .await
        }
    }

    pub async fn uninstall_user_app(
        &self,
        package_name: &str,
        target: Option<&str>,
    ) -> Result<String, DiagnosticReport> {
        self.run_for_target("Uninstall app", target, &["uninstall", package_name])
            .await
    }

    pub async fn disable_system_app(
        &self,
        package_name: &str,
        label: &str,
        target: Option<&str>,
    ) -> Result<String, DiagnosticReport> {
        let out = self
            .run_for_target(
                "Disable system app",
                target,
                &["shell", "pm", "uninstall", "-k", "--user", "0", package_name],
            )
            .await?;

        let _ = append_removed_system_app(package_name, label);
        Ok(out)
    }

    pub async fn restore_system_app(
        &self,
        package_name: &str,
        target: Option<&str>,
    ) -> Result<String, DiagnosticReport> {
        let out = self
            .run_for_target(
                "Restore system app",
                target,
                &["shell", "cmd", "package", "install-existing", package_name],
            )
            .await?;

        let _ = remove_from_restore_log(package_name);
        Ok(out)
    }

    pub fn get_removed_system_apps() -> Result<Vec<RemovedSystemApp>, DiagnosticReport> {
        let log_path = restore_log_path();
        if !log_path.exists() {
            return Ok(Vec::new());
        }
        let raw = fs::read_to_string(&log_path).map_err(|e| {
            DiagnosticReport::from_adb_error("Read restore log", &format!("IO error: {e}"))
        })?;
        let parsed: Vec<RemovedSystemApp> = serde_json::from_str(&raw).unwrap_or_default();
        Ok(parsed)
    }

    pub async fn reboot_watch(&self, target: Option<&str>) -> Result<String, DiagnosticReport> {
        self.run_for_target("Reboot watch", target, &["reboot"]).await
    }

    pub async fn send_keyevent(
        &self,
        keycode: u16,
        target: Option<&str>,
    ) -> Result<String, DiagnosticReport> {
        let code_str = keycode.to_string();
        self.run_for_target(
            "Send watch keyevent",
            target,
            &["shell", "input", "keyevent", &code_str],
        )
        .await
    }

    pub async fn send_swipe(
        &self,
        x1: u16,
        y1: u16,
        x2: u16,
        y2: u16,
        duration_ms: u16,
        target: Option<&str>,
    ) -> Result<String, DiagnosticReport> {
        let xs1 = x1.to_string();
        let ys1 = y1.to_string();
        let xs2 = x2.to_string();
        let ys2 = y2.to_string();
        let dur = duration_ms.to_string();
        self.run_for_target(
            "Send watch swipe",
            target,
            &["shell", "input", "swipe", &xs1, &ys1, &xs2, &ys2, &dur],
        )
        .await
    }

    pub fn shutdown_adb() {
        let adb_bin = Self::resolve_adb_binary();
        let mut cmd = std::process::Command::new(&adb_bin);
        cmd.arg("kill-server");
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        let _ = cmd.output();
    }

    async fn list_scrcpy_displays(&self, target: Option<&str>) -> Vec<(String, String)> {
        let mut scrcpy_entries: Vec<(String, String)> = Vec::new();
        let Some((scrcpy_bin, server_opt)) = Self::resolve_scrcpy_binary() else {
            return scrcpy_entries;
        };

        let mut args = vec!["--list-displays".to_string()];
        if let Some(t) = target.filter(|s| !s.trim().is_empty()) {
            args.insert(0, format!("--serial={t}"));
        } else if let Some(t) = self.active_target.lock().await.clone() {
            args.insert(0, format!("--serial={t}"));
        }

        let mut cmd = Command::new(&scrcpy_bin);
        cmd.args(&args);
        cmd.env("ADB", Self::resolve_adb_binary());
        if let Some(srv) = server_opt {
            cmd.env("SCRCPY_SERVER_PATH", srv);
        }
        #[cfg(target_os = "windows")]
        {
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        if let Ok(out) = cmd.output().await {
            let combined = format!(
                "{}\n{}",
                String::from_utf8_lossy(&out.stdout),
                String::from_utf8_lossy(&out.stderr)
            );
            for line in combined.lines() {
                let trimmed = line.trim();
                if let Some(rest) = trimmed.strip_prefix("--display-id=") {
                    let mut parts = rest.split_whitespace();
                    let id_part = parts.next().unwrap_or("").trim();
                    if !id_part.is_empty() && id_part.chars().all(|c| c.is_ascii_digit()) {
                        let res_hint = parts.collect::<Vec<_>>().join(" ");
                        if !scrcpy_entries.iter().any(|(id, _)| id == id_part) {
                            scrcpy_entries.push((id_part.to_string(), res_hint));
                        }
                    }
                }
            }
        }
        scrcpy_entries
    }

    pub async fn get_displays(
        &self,
        target: Option<&str>,
    ) -> Result<Vec<DisplayInfo>, DiagnosticReport> {
        let mut sf_entries: Vec<(String, String)> = Vec::new();
        if let Ok(sf_out) = self
            .run_for_target(
                "List displays",
                target,
                &["shell", "dumpsys", "SurfaceFlinger", "--display-id"],
            )
            .await
        {
            let name_re = Regex::new(r#"displayName="([^"]*)""#).ok();
            for line in sf_out.lines() {
                let trimmed = line.trim();
                if let Some(rest) = trimmed.strip_prefix("Display ") {
                    let id_part = rest.split_whitespace().next().unwrap_or("");
                    if !id_part.is_empty()
                        && id_part.chars().all(|c| c.is_ascii_digit())
                        && !sf_entries.iter().any(|(id, _)| id == id_part)
                    {
                        let sf_name = name_re
                            .as_ref()
                            .and_then(|re| re.captures(trimmed))
                            .and_then(|c| c.get(1))
                            .map(|m| m.as_str().trim().to_string())
                            .unwrap_or_default();
                        sf_entries.push((id_part.to_string(), sf_name));
                    }
                }
            }
        }

        // Parse DisplayManager logical -> physical `local:<sf_id>` mapping so virtual displays
        // never steal physical SurfaceFlinger IDs via array-index mismatch.
        let dumpsys_disp_out = self
            .run_for_target("Inspect display map", target, &["shell", "dumpsys", "display"])
            .await
            .unwrap_or_default();
        let logical_meta = parse_dumpsys_display(&dumpsys_disp_out);

        // Query logical DisplayManager IDs via `scrcpy --list-displays` (required by `scrcpy --display-id=`)
        let mut scrcpy_entries = self.list_scrcpy_displays(target).await;

        // Fallback logical IDs via `cmd display get-displays`
        if scrcpy_entries.is_empty() {
            if let Ok(cmd_out) = self
                .run_for_target("List displays", target, &["shell", "cmd", "display", "get-displays"])
                .await
            {
                for line in cmd_out.lines() {
                    let trimmed = line.trim();
                    if let Some(rest) = trimmed.strip_prefix("Display id ") {
                        let id_part = rest.split(':').next().unwrap_or("").trim();
                        if !id_part.is_empty()
                            && id_part.chars().all(|c| c.is_ascii_digit())
                            && !scrcpy_entries.iter().any(|(id, _)| id == id_part)
                        {
                            scrcpy_entries.push((id_part.to_string(), String::new()));
                        }
                    }
                }
            }
        }

        let sf_ids: Vec<String> = sf_entries.iter().map(|(id, _)| id.clone()).collect();
        let mut used_sf: HashSet<String> = HashSet::new();
        let mut used_ids: HashSet<String> = HashSet::new();
        let has_any_local_meta = logical_meta.values().any(|m| m.sf_id.is_some());

        let mut displays: Vec<DisplayInfo> = Vec::new();
        for (logical, res_hint) in &scrcpy_entries {
            let meta = logical_meta.get(logical);
            let is_virtual = res_hint.to_ascii_lowercase().contains("virtual")
                || meta.map(|m| m.is_virtual).unwrap_or(false);

            let mut physical = meta.and_then(|m| m.sf_id.clone());
            if physical.is_none() && !is_virtual {
                if logical == "0" {
                    if let Some(sf0) = sf_ids.first() {
                        physical = Some(sf0.clone());
                    }
                } else if !has_any_local_meta {
                    // Legacy fallback only when dumpsys display did not provide local:<sf_id>
                    if let Some(next_sf) = sf_ids.iter().find(|sf| !used_sf.contains(*sf)) {
                        physical = Some(next_sf.clone());
                    }
                }
            }

            if let Some(ref sf) = physical {
                used_sf.insert(sf.clone());
            }

            let mut screencap_id = physical.unwrap_or_else(|| logical.clone());
            if used_ids.contains(&screencap_id) {
                screencap_id = format!("display:{logical}");
            }
            used_ids.insert(screencap_id.clone());

            let kind = if is_virtual {
                DisplayKind::AppWindow
            } else if logical == "0" {
                DisplayKind::BuiltIn
            } else {
                DisplayKind::External
            };
            let size = meta
                .and_then(|m| m.size)
                .or_else(|| parse_scrcpy_res_hint(res_hint));
            let name = meta.and_then(|m| m.name.as_deref());
            displays.push(DisplayInfo {
                id: screencap_id,
                scrcpy_id: logical.clone(),
                label: display_label(kind, logical, name, size),
                kind,
            });
        }

        // Preserve any physical SurfaceFlinger display that was not in `scrcpy --list-displays`
        // (for instance private/presentation XR outputs) so `Capture Screen` can still target it.
        for (idx, (sf_id, sf_name)) in sf_entries.iter().enumerate() {
            if used_sf.contains(sf_id) {
                continue;
            }
            let matched_meta = logical_meta
                .values()
                .find(|m| m.sf_id.as_deref() == Some(sf_id.as_str()));
            let scrcpy_id = matched_meta
                .map(|m| m.logical_id.clone())
                .unwrap_or_default();
            let size_desc = matched_meta
                .and_then(|m| m.size)
                .map(|(w, h)| format!("{w}x{h}"))
                .unwrap_or_default();
            let name_desc = if !sf_name.is_empty() {
                sf_name.clone()
            } else {
                matched_meta.and_then(|m| m.name.clone()).unwrap_or_default()
            };
            let mut details = Vec::new();
            if !size_desc.is_empty() {
                details.push(size_desc);
            }
            if !name_desc.is_empty() {
                details.push(name_desc);
            }
            details.push(if idx == 0 {
                "Primary Physical".to_string()
            } else {
                "XR / External Physical".to_string()
            });
            let id = if used_ids.contains(sf_id) {
                format!("sf:{sf_id}")
            } else {
                sf_id.clone()
            };
            used_ids.insert(id.clone());
            let disp_tag = if !scrcpy_id.is_empty() {
                format!("Display {scrcpy_id}")
            } else {
                format!("Physical Display {idx}")
            };
            displays.push(DisplayInfo {
                id,
                scrcpy_id,
                label: format!("{disp_tag} ({})", details.join(", ")),
                kind: if idx == 0 {
                    DisplayKind::BuiltIn
                } else {
                    DisplayKind::External
                },
            });
        }

        if displays.is_empty() {
            displays.push(DisplayInfo {
                id: "0".to_string(),
                scrcpy_id: "0".to_string(),
                label: "Display 0 (Default)".to_string(),
                kind: DisplayKind::BuiltIn,
            });
        }
        // Glasses first, hidden app windows last.
        displays.sort_by_key(|d| d.kind);

        Ok(displays)
    }

    pub async fn capture_screenshot(
        &self,
        target: Option<&str>,
        display_id: Option<&str>,
    ) -> Result<String, DiagnosticReport> {
        let _guard = self.lock.lock().await;
        let adb_bin = Self::resolve_adb_binary();
        let resolved = match target {
            Some(t) if !t.trim().is_empty() => Some(t.to_string()),
            _ => self.active_target.lock().await.clone(),
        };

        let mut args: Vec<String> = Vec::new();
        if let Some(t) = resolved {
            args.push("-s".into());
            args.push(t);
        }
        args.push("exec-out".into());
        args.push("screencap".into());
        if let Some(d) = display_id.filter(|s| !s.trim().is_empty()) {
            args.push("-d".into());
            args.push(d.to_string());
        }
        args.push("-p".into());

        let mut cmd = Command::new(&adb_bin);
        cmd.args(&args);

        #[cfg(target_os = "windows")]
        {
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let output = cmd.output().await.map_err(|e| {
            DiagnosticReport::from_adb_error("Capture screenshot", &format!("adb_not_found: {e}"))
        })?;

        if !output.status.success() || output.stdout.len() < 8 {
            let err_txt = String::from_utf8_lossy(&output.stderr).trim().to_string();
            let disp_tag = display_id.unwrap_or("0").trim();
            let is_logical_virtual =
                disp_tag != "0" && disp_tag.len() <= 4 && disp_tag.chars().all(|c| c.is_ascii_digit());
            let msg = if is_logical_virtual {
                format!(
                    "Android screencap cannot capture virtual/logical Display {disp_tag} directly ({}). Select the physical External XR display to capture a PNG screenshot, or use Start Recording (scrcpy) for Display {disp_tag}.",
                    if err_txt.is_empty() { "empty output" } else { &err_txt }
                )
            } else if err_txt.is_empty() {
                "Watch returned an empty screenshot.".to_string()
            } else {
                err_txt
            };
            return Err(DiagnosticReport::from_adb_error("Capture screenshot", &msg));
        }

        Ok(format!("data:image/png;base64,{}", BASE64.encode(&output.stdout)))
    }

    pub async fn get_tweaks(&self, target: Option<&str>) -> Result<WatchTweaks, DiagnosticReport> {
        let density_out = self
            .run_for_target("Read display density", target, &["shell", "wm", "density"])
            .await
            .unwrap_or_default();

        let mut density: Option<u32> = None;
        for line in density_out.lines() {
            if let Some(val) = line.split(':').nth(1) {
                if let Ok(parsed) = val.trim().parse::<u32>() {
                    density = Some(parsed);
                }
            }
        }

        let anim_out = self
            .run_for_target(
                "Read animation scale",
                target,
                &["shell", "settings", "get", "global", "window_animation_scale"],
            )
            .await
            .unwrap_or_else(|_| "1.0".to_string());

        let animation_scale = anim_out.trim().parse::<f32>().unwrap_or(1.0);
        Ok(WatchTweaks {
            density,
            animation_scale,
        })
    }

    pub async fn set_density(
        &self,
        density: Option<u32>,
        target: Option<&str>,
    ) -> Result<String, DiagnosticReport> {
        if let Some(d) = density {
            let d_str = d.to_string();
            self.run_for_target("Set display DPI", target, &["shell", "wm", "density", &d_str])
                .await
        } else {
            self.run_for_target("Reset display DPI", target, &["shell", "wm", "density", "reset"])
                .await
        }
    }

    pub async fn set_animation_scale(
        &self,
        scale: f32,
        target: Option<&str>,
    ) -> Result<String, DiagnosticReport> {
        let s = format!("{scale:.1}");
        for key in [
            "window_animation_scale",
            "transition_animation_scale",
            "animator_duration_scale",
        ] {
            self.run_for_target(
                "Set animation scale",
                target,
                &["shell", "settings", "put", "global", key, &s],
            )
            .await?;
        }
        Ok(format!("Animation scale set to {s}x"))
    }

    pub async fn push_file(
        &self,
        file_path: &str,
        target: Option<&str>,
    ) -> Result<String, DiagnosticReport> {
        let path = Path::new(file_path);
        let file_name = path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "file.bin".to_string());
        let ext = path
            .extension()
            .map(|e| e.to_string_lossy().to_lowercase())
            .unwrap_or_default();

        let remote_dir = if matches!(ext.as_str(), "mp3" | "flac" | "wav" | "m4a" | "ogg") {
            "/sdcard/Music"
        } else if matches!(ext.as_str(), "jpg" | "jpeg" | "png" | "webp" | "gif") {
            "/sdcard/Pictures"
        } else {
            "/sdcard/Download"
        };

        let remote_path = format!("{remote_dir}/{file_name}");
        self.run_for_target("Push file to watch", target, &["push", file_path, &remote_path])
            .await?;
        Ok(remote_path)
    }

    pub fn get_saved_watches() -> Result<Vec<SavedWatchProfile>, DiagnosticReport> {
        let path = saved_watches_path();
        if !path.exists() {
            return Ok(Vec::new());
        }
        let raw = fs::read_to_string(&path).unwrap_or_default();
        Ok(serde_json::from_str(&raw).unwrap_or_default())
    }

    pub fn save_watch_profile(profile: SavedWatchProfile) -> Result<(), DiagnosticReport> {
        let path = saved_watches_path();
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let mut list = Self::get_saved_watches().unwrap_or_default();
        list.retain(|p| p.ip != profile.ip);
        list.insert(0, profile);
        list.truncate(5);
        let json = serde_json::to_string_pretty(&list).map_err(|e| {
            DiagnosticReport::from_adb_error("Save watch profile", &format!("JSON error: {e}"))
        })?;
        fs::write(path, json).map_err(|e| {
            DiagnosticReport::from_adb_error("Save watch profile", &format!("IO error: {e}"))
        })
    }

    pub async fn get_installed_versions(
        &self,
        packages: &[String],
        target: Option<&str>,
    ) -> Result<std::collections::HashMap<String, String>, DiagnosticReport> {
        let mut versions = std::collections::HashMap::new();
        for pkg in packages {
            if let Ok(dump) = self
                .run_for_target(
                    "Read package version",
                    target,
                    &["shell", "dumpsys", "package", pkg],
                )
                .await
            {
                for line in dump.lines() {
                    let trimmed = line.trim();
                    if let Some(val) = trimmed.strip_prefix("versionName=") {
                        let clean = val.trim().to_string();
                        if !clean.is_empty() {
                            versions.insert(pkg.clone(), clean);
                            break;
                        }
                    }
                }
            }
        }
        Ok(versions)
    }

    async fn probe_display_size(
        &self,
        target: Option<&str>,
        display_id: Option<&str>,
    ) -> Option<(u32, u32)> {
        let _guard = self.lock.lock().await;
        let adb_bin = Self::resolve_adb_binary();
        let mut args: Vec<String> = Vec::new();
        if let Some(t) = target {
            args.push("-s".into());
            args.push(t.to_string());
        }
        args.push("exec-out".into());
        args.push("screencap".into());
        if let Some(d) = display_id.filter(|s| !s.trim().is_empty()) {
            args.push("-d".into());
            args.push(d.to_string());
        }
        args.push("-p".into());

        let mut cmd = Command::new(&adb_bin);
        cmd.args(&args);
        #[cfg(target_os = "windows")]
        {
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        let out = cmd.output().await.ok()?;
        let bytes = out.stdout;
        // PNG IHDR starts at byte 16 (width: u32 BE, height: u32 BE)
        if bytes.len() >= 24 && &bytes[0..8] == b"\x89PNG\r\n\x1a\n" {
            let w = u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
            let h = u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
            if w > 0 && h > 0 {
                return Some((w, h));
            }
        }
        None
    }

    async fn resolve_scrcpy_display_size(
        &self,
        target: Option<&str>,
        logical_id: Option<&str>,
        screencap_id: Option<&str>,
    ) -> Option<(u32, u32)> {
        let target_logical = logical_id.filter(|s| !s.trim().is_empty()).unwrap_or("0");

        if let Ok(dump) = self
            .run_for_target("Inspect display size", target, &["shell", "dumpsys", "display"])
            .await
        {
            let map = parse_dumpsys_display(&dump);
            if let Some(meta) = map.get(target_logical) {
                if let Some(sz) = meta.size {
                    return Some(sz);
                }
            }
        }

        for (id, hint) in self.list_scrcpy_displays(target).await {
            if id == target_logical {
                if let Some(sz) = parse_scrcpy_res_hint(&hint) {
                    return Some(sz);
                }
            }
        }

        // Only fall back to `screencap -d` when targeting the same display (never probe a different
        // physical SurfaceFlinger display to compute crop bounds for another DisplayManager ID).
        if logical_id.is_none() || screencap_id == logical_id {
            return self.probe_display_size(target, screencap_id).await;
        }
        None
    }

    /// Starts the on-device helper that makes Android redraw an XR display steadily during a recording.
    ///
    /// XR compositors draw straight into the on-screen buffer, so Android's screen mirror only gets a new
    /// frame when something else on that display changes, and recordings drop to a few FPS. The helper
    /// stops by itself when the returned `adb` process ends. Recording still works without it.
    async fn start_frame_pump(
        &self,
        target: Option<&str>,
        logical_id: &str,
    ) -> Option<tokio::process::Child> {
        let local_jar = std::env::temp_dir().join("wearsuite_framepump.jar");
        fs::write(&local_jar, FRAME_PUMP_JAR).ok()?;
        self.run_for_target(
            "Prepare smooth recording",
            target,
            &["push", &local_jar.to_string_lossy(), FRAME_PUMP_REMOTE_PATH],
        )
        .await
        .ok()?;

        let mut cmd = Command::new(Self::resolve_adb_binary());
        if let Some(t) = target {
            cmd.args(["-s", t]);
        }
        cmd.args(["shell", &frame_pump_command(logical_id)]);
        // The helper runs until its stdin closes, so the pipe has to stay open while recording.
        cmd.stdin(std::process::Stdio::piped());
        cmd.stdout(std::process::Stdio::null());
        cmd.stderr(std::process::Stdio::null());
        cmd.kill_on_drop(true);

        #[cfg(target_os = "windows")]
        {
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        cmd.spawn().ok()
    }

    pub async fn start_recording(
        &self,
        target: Option<&str>,
        display_id: Option<&str>,
        scrcpy_display_id: Option<&str>,
        crop_one_eye: bool,
    ) -> Result<RecordingStartResult, DiagnosticReport> {
        let mut rec_guard = self.recording.lock().await;
        if rec_guard.is_some() {
            return Err(DiagnosticReport::from_adb_error(
                "Start recording",
                "A screen recording is already in progress.",
            ));
        }

        let resolved = match target {
            Some(t) if !t.trim().is_empty() => Some(t.to_string()),
            _ => self.active_target.lock().await.clone(),
        };

        // Wake display so encoder receives active frames
        let _ = self
            .run_for_target(
                "Wake watch screen",
                resolved.as_deref(),
                &["shell", "input", "keyevent", "224"],
            )
            .await;

        let out_dir = dirs::video_dir()
            .or_else(dirs::download_dir)
            .unwrap_or_else(std::env::temp_dir);
        let _ = fs::create_dir_all(&out_dir);
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let local_mp4 = out_dir.join(format!("wearsuite-recording-{ts}.mp4"));
        let local_mp4_str = local_mp4.to_string_lossy().to_string();

        let mut scrcpy_err_note: Option<String> = None;

        // Glasses are an external display; a watch or phone screen is always Display 0 and needs no help.
        let mut frame_pump = match scrcpy_display_id.and_then(external_logical_display) {
            Some(id) => self.start_frame_pump(resolved.as_deref(), id).await,
            None => None,
        };
        // 60 moving frames per second need more than the 6M that suits a mostly still watch screen.
        let full_bitrate = if frame_pump.is_some() { "16M" } else { "6M" };

        // If user selected a physical SurfaceFlinger display that is not exposed via scrcpy,
        // skip scrcpy (instead of silently recording Display 0) and try native `screenrecord`.
        let scrcpy_explicitly_empty = matches!(scrcpy_display_id, Some(s) if s.trim().is_empty())
            && display_id.map(|d| d.trim().len() > 3).unwrap_or(false);

        // 1. Prefer bundled scrcpy for true 30-60 FPS hardware MP4 recording + native SBS crop
        if scrcpy_explicitly_empty {
            scrcpy_err_note = Some(
                "Selected physical display does not expose a scrcpy logical ID; falling back to device screenrecord."
                    .into(),
            );
        } else if let Some((scrcpy_bin, server_opt)) = Self::resolve_scrcpy_binary() {
            let logical_id = scrcpy_display_id
                .filter(|s| !s.trim().is_empty())
                .or_else(|| {
                    display_id.filter(|s| !s.trim().is_empty() && s.len() <= 3)
                });

            let mut crop_arg: Option<String> = None;
            if crop_one_eye {
                if let Some((w, h)) = self
                    .resolve_scrcpy_display_size(resolved.as_deref(), logical_id, display_id)
                    .await
                {
                    if (w as f32) / (h as f32) >= 2.2 && w >= 4 && h >= 2 {
                        let cw = (w / 2) & !1;
                        let ch = h & !1;
                        if cw > 0 && ch > 0 && cw <= w && ch <= h {
                            crop_arg = Some(format!("{cw}:{ch}:0:0"));
                        }
                    }
                }
            }

            let attempt_configs: Vec<(Option<String>, &str, Option<&str>)> = if crop_arg.is_some() {
                vec![
                    (crop_arg.clone(), full_bitrate, None),
                    (None, full_bitrate, None),
                    (None, "4M", Some("1280")),
                ]
            } else {
                vec![
                    (None, full_bitrate, None),
                    (None, "4M", Some("1280")),
                ]
            };

            let log_path = std::env::temp_dir().join(format!("wearsuite_scrcpy_{ts}.log"));

            for (attempt_crop, bitrate, max_size) in attempt_configs {
                let _ = fs::remove_file(&local_mp4);
                let _ = fs::remove_file(&log_path);

                let mut args: Vec<String> = Vec::new();
                if let Some(ref t) = resolved {
                    args.push(format!("--serial={t}"));
                }
                if let Some(d) = logical_id {
                    args.push(format!("--display-id={d}"));
                }
                if let Some(ref c) = attempt_crop {
                    args.push(format!("--crop={c}"));
                }
                if let Some(ms) = max_size {
                    args.push(format!("--max-size={ms}"));
                }
                args.extend([
                    format!("--video-bit-rate={bitrate}"),
                    "--no-window".into(),
                    "--no-audio".into(),
                    "--no-control".into(),
                    format!("--record={local_mp4_str}"),
                ]);

                let stdout_file = fs::File::create(&log_path).ok();
                let stderr_file = stdout_file.as_ref().and_then(|f| f.try_clone().ok());

                let mut cmd = Command::new(&scrcpy_bin);
                cmd.args(&args);
                if let Some(parent) = Path::new(&scrcpy_bin).parent() {
                    cmd.current_dir(parent);
                }
                cmd.env("ADB", Self::resolve_adb_binary());
                if let Some(srv) = server_opt.as_ref() {
                    cmd.env("SCRCPY_SERVER_PATH", srv);
                }
                if let (Some(out_f), Some(err_f)) = (stdout_file, stderr_file) {
                    cmd.stdout(std::process::Stdio::from(out_f));
                    cmd.stderr(std::process::Stdio::from(err_f));
                }

                #[cfg(target_os = "windows")]
                {
                    const CREATE_NO_WINDOW: u32 = 0x08000000;
                    cmd.creation_flags(CREATE_NO_WINDOW);
                }

                if let Ok(mut child) = cmd.spawn() {
                    let mut exited = false;
                    let mut started_ok = false;
                    let mut saw_recording_started = false;
                    // Poll up to 4.0s over Wi-Fi for scrcpy-server push + MediaCodec init
                    for _ in 0..20 {
                        tokio::time::sleep(std::time::Duration::from_millis(200)).await;
                        let log_txt = fs::read_to_string(&log_path).unwrap_or_default();
                        if scrcpy_log_has_fatal_error(&log_txt) {
                            exited = true;
                            break;
                        }
                        if let Ok(Some(_)) = child.try_wait() {
                            exited = true;
                            break;
                        }
                        if log_txt.contains("Recording started") {
                            saw_recording_started = true;
                            break;
                        }
                    }

                    // Stay alive check for 750ms after "Recording started" so delayed
                    // VideoFilter/MediaCodec exceptions trigger the next attempt cleanly.
                    if saw_recording_started && !exited {
                        started_ok = true;
                        for _ in 0..3 {
                            tokio::time::sleep(std::time::Duration::from_millis(250)).await;
                            let log_txt = fs::read_to_string(&log_path).unwrap_or_default();
                            if scrcpy_log_has_fatal_error(&log_txt)
                                || child.try_wait().ok().flatten().is_some()
                            {
                                started_ok = false;
                                exited = true;
                                break;
                            }
                        }
                    }

                    if !exited && started_ok {
                        *rec_guard = Some(RecordingSession {
                            child,
                            frame_pump: frame_pump.take(),
                            target: resolved,
                            remote_path: String::new(),
                            local_path: Some(local_mp4),
                            log_path: Some(log_path),
                            is_scrcpy: true,
                        });
                        return Ok(RecordingStartResult {
                            use_native: true,
                            engine: "scrcpy".into(),
                            note: None,
                        });
                    }

                    kill_process_tree(&mut child).await;
                    let log_txt = fs::read_to_string(&log_path).unwrap_or_default().trim().to_string();
                    if !log_txt.is_empty() {
                        scrcpy_err_note = Some(log_txt);
                    }
                }
            }
            let _ = fs::remove_file(&local_mp4);
        } else {
            scrcpy_err_note = Some("scrcpy binary not found".into());
        }

        // 2. Fallback to Android screenrecord when scrcpy is unavailable
        let remote_path = "/data/local/tmp/wearsuite_rec.mp4".to_string();
        let adb_bin = Self::resolve_adb_binary();
        let mut args: Vec<String> = Vec::new();
        if let Some(ref t) = resolved {
            args.push("-s".into());
            args.push(t.clone());
        }
        args.extend([
            "shell".into(),
            "screenrecord".into(),
            "--bit-rate".into(),
            "4000000".into(),
        ]);
        // Android screenrecord expects physical 64-bit SurfaceFlinger IDs (skip when targeting primary Display 0)
        if scrcpy_display_id.map(|s| s.trim()) != Some("0") {
            let sr_disp = display_id
                .filter(|s| !s.trim().is_empty() && !s.starts_with("display:") && !s.starts_with("sf:"))
                .or_else(|| scrcpy_display_id.filter(|s| !s.trim().is_empty()));
            if let Some(d) = sr_disp.filter(|d| *d != "0") {
                args.push("--display-id".into());
                args.push(d.to_string());
            }
        }
        args.push(remote_path.clone());

        let mut cmd = Command::new(&adb_bin);
        cmd.args(&args);
        cmd.stdout(std::process::Stdio::piped());
        cmd.stderr(std::process::Stdio::piped());

        #[cfg(target_os = "windows")]
        {
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let mut child = cmd.spawn().map_err(|e| {
            DiagnosticReport::from_adb_error("Start recording", &format!("adb_not_found: {e}"))
        })?;

        tokio::time::sleep(std::time::Duration::from_millis(500)).await;
        if let Ok(Some(_status)) = child.try_wait() {
            let _ = self
                .run_for_target(
                    "Cleanup watch recording",
                    resolved.as_deref(),
                    &["shell", "rm", "-f", &remote_path],
                )
                .await;
            return Ok(RecordingStartResult {
                use_native: false,
                engine: "webm".into(),
                note: scrcpy_err_note,
            });
        }

        *rec_guard = Some(RecordingSession {
            child,
            frame_pump,
            target: resolved,
            remote_path,
            local_path: None,
            log_path: None,
            is_scrcpy: false,
        });
        Ok(RecordingStartResult {
            use_native: true,
            engine: "screenrecord".into(),
            note: None,
        })
    }

    pub fn save_recording_bytes(data: Vec<u8>, ext: &str) -> Result<RecordingResult, DiagnosticReport> {
        let out_dir = dirs::video_dir()
            .or_else(dirs::download_dir)
            .unwrap_or_else(std::env::temp_dir);
        let _ = fs::create_dir_all(&out_dir);
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let clean_ext = if ext.eq_ignore_ascii_case("mp4") { "mp4" } else { "webm" };
        let local_path = out_dir.join(format!("wearsuite-recording-{ts}.{clean_ext}"));
        fs::write(&local_path, &data).map_err(|e| {
            DiagnosticReport::from_adb_error("Save recording", &format!("File write error: {e}"))
        })?;
        Ok(RecordingResult {
            local_path: local_path.to_string_lossy().to_string(),
            file_size_bytes: data.len() as u64,
        })
    }

    pub async fn stop_recording(&self) -> Result<RecordingResult, DiagnosticReport> {
        let mut session = {
            let mut rec_guard = self.recording.lock().await;
            rec_guard.take().ok_or_else(|| {
                DiagnosticReport::from_adb_error(
                    "Stop recording",
                    "No active screen recording was found.",
                )
            })?
        };

        // Dropping the process ends it, and the on-device helper with it.
        drop(session.frame_pump.take());

        let target_ref = session.target.as_deref();

        if session.is_scrcpy {
            // Pass the stop pipeline as a single `adb shell` argument (without nested `sh -c`,
            // which adb joins unquoted and truncates at the first space) so scrcpy-server
            // terminates cleanly, sends EOF, and scrcpy.exe writes the MP4 `moov` atom.
            // A device that dropped off the Wi-Fi never answers, so do not wait for it forever.
            let _ = tokio::time::timeout(
                std::time::Duration::from_secs(5),
                self.run_for_target(
                    "Finalize scrcpy recording",
                    target_ref,
                    &[
                        "shell",
                        "ps -A -o PID,ARGS | while read pid args; do case \"$args\" in *com.genymobile.scrcpy*) kill -TERM \"$pid\" 2>/dev/null;; esac; done",
                    ],
                ),
            )
            .await;

            let waited = tokio::time::timeout(
                std::time::Duration::from_millis(8000),
                session.child.wait(),
            )
            .await;
            if waited.is_err() {
                // Closing adb's connection makes scrcpy finish the file. Killing it would ruin the video.
                let wireless = target_ref.filter(|t| t.contains(':'));
                if let Some(t) = wireless {
                    Self::run_adb_now(&["disconnect", t]).await;
                }
                let finished = tokio::time::timeout(
                    std::time::Duration::from_secs(5),
                    session.child.wait(),
                )
                .await;
                if finished.is_err() {
                    kill_process_tree(&mut session.child).await;
                }
                if let Some(t) = wireless {
                    Self::run_adb_now(&["connect", t]).await;
                }
            }

            let log_txt = session
                .log_path
                .as_ref()
                .and_then(|p| fs::read_to_string(p).ok())
                .unwrap_or_default()
                .trim()
                .to_string();
            if let Some(lp) = session.log_path {
                let _ = fs::remove_file(lp);
            }

            let local_path = session.local_path.ok_or_else(|| {
                DiagnosticReport::from_adb_error("Stop recording", "Missing local recording path.")
            })?;
            let size = fs::metadata(&local_path).map(|m| m.len()).unwrap_or(0);
            if size == 0 {
                let _ = fs::remove_file(&local_path);
                let detail = if log_txt.is_empty() {
                    "scrcpy produced a 0-byte MP4 file (no frames received or encoder exited).".to_string()
                } else {
                    format!("scrcpy produced a 0-byte MP4 file.\n\nscrcpy log:\n{log_txt}")
                };
                return Err(DiagnosticReport::from_adb_error("Stop recording", &detail));
            }
            if !mp4_has_moov(&local_path) {
                let detail = if log_txt.is_empty() {
                    format!(
                        "Recording file ({size} bytes) was saved to {} without a finalized MP4 moov atom (timed out waiting for scrcpy to flush).",
                        local_path.display()
                    )
                } else {
                    format!(
                        "Recording file ({size} bytes) was saved to {} without a finalized MP4 moov atom.\n\nscrcpy log:\n{log_txt}",
                        local_path.display()
                    )
                };
                return Err(DiagnosticReport::from_adb_error("Stop recording", &detail));
            }
            return Ok(RecordingResult {
                local_path: local_path.to_string_lossy().to_string(),
                file_size_bytes: size,
            });
        }

        // Send SIGINT to screenrecord on the watch (single `adb shell` arg so the fallback runs properly)
        let _ = self
            .run_for_target(
                "Finalize recording",
                target_ref,
                &["shell", "kill -INT $(pidof screenrecord) 2>/dev/null || pkill -2 screenrecord 2>/dev/null"],
            )
            .await;

        let waited = tokio::time::timeout(
            std::time::Duration::from_millis(5000),
            session.child.wait(),
        )
        .await;
        if waited.is_err() {
            kill_process_tree(&mut session.child).await;
        }

        let out_dir = dirs::video_dir()
            .or_else(dirs::download_dir)
            .unwrap_or_else(std::env::temp_dir);
        let _ = fs::create_dir_all(&out_dir);
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let local_path = out_dir.join(format!("wearsuite-recording-{ts}.mp4"));
        let local_str = local_path.to_string_lossy().to_string();

        let pull_res = self
            .run_for_target(
                "Pull watch recording",
                target_ref,
                &["pull", &session.remote_path, &local_str],
            )
            .await;

        // Always delete temporary recording from watch storage
        let _ = self
            .run_for_target(
                "Cleanup watch recording",
                target_ref,
                &["shell", "rm", "-f", &session.remote_path],
            )
            .await;

        pull_res?;

        let size = fs::metadata(&local_path).map(|m| m.len()).unwrap_or(0);
        if size == 0 {
            return Err(DiagnosticReport::from_adb_error(
                "Stop recording",
                "Watch recording file was empty. Keep the watch screen awake while recording.",
            ));
        }
        if !mp4_has_moov(&local_path) {
            return Err(DiagnosticReport::from_adb_error(
                "Stop recording",
                &format!(
                    "Watch recording ({size} bytes) was saved to {} without a finalized MP4 moov atom.",
                    local_path.display()
                ),
            ));
        }

        Ok(RecordingResult {
            local_path: local_str,
            file_size_bytes: size,
        })
    }
}

fn mp4_has_moov(path: &std::path::Path) -> bool {
    use std::io::{Read, Seek, SeekFrom};
    let Ok(mut file) = fs::File::open(path) else {
        return false;
    };
    let Ok(file_len) = file.metadata().map(|m| m.len()) else {
        return false;
    };
    let mut pos: u64 = 0;
    let mut header = [0u8; 8];
    while pos + 8 <= file_len {
        if file.seek(SeekFrom::Start(pos)).is_err() || file.read_exact(&mut header).is_err() {
            break;
        }
        if &header[4..8] == b"moov" {
            return true;
        }
        let size32 = u32::from_be_bytes([header[0], header[1], header[2], header[3]]) as u64;
        let box_size = if size32 == 1 {
            let mut ext = [0u8; 8];
            if file.read_exact(&mut ext).is_err() {
                break;
            }
            let ext_size = u64::from_be_bytes(ext);
            if ext_size < 16 {
                break;
            }
            ext_size
        } else {
            size32
        };
        if box_size < 8 {
            break;
        }
        let Some(next) = pos.checked_add(box_size) else {
            break;
        };
        pos = next;
    }
    false
}

async fn kill_process_tree(child: &mut tokio::process::Child) {
    #[cfg(target_os = "windows")]
    {
        if let Some(pid) = child.id() {
            let mut killer = Command::new("taskkill");
            killer.args(["/F", "/T", "/PID", &pid.to_string()]);
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            killer.creation_flags(CREATE_NO_WINDOW);
            let _ = killer.output().await;
            return;
        }
    }
    let _ = child.kill().await;
}

fn parse_battery(dump: &str) -> (u8, bool) {
    let mut level = 0u8;
    let mut charging = false;
    for line in dump.lines() {
        let trimmed = line.trim();
        if let Some(val) = trimmed.strip_prefix("level:") {
            if let Ok(parsed) = val.trim().parse::<u8>() {
                level = parsed;
            }
        } else if let Some(val) = trimmed.strip_prefix("AC powered:") {
            if val.trim() == "true" {
                charging = true;
            }
        } else if let Some(val) = trimmed.strip_prefix("Wireless powered:") {
            if val.trim() == "true" {
                charging = true;
            }
        } else if let Some(val) = trimmed.strip_prefix("USB powered:") {
            if val.trim() == "true" {
                charging = true;
            }
        }
    }
    (level, charging)
}

fn parse_df_megabytes(df_out: &str) -> (u64, u64, u64) {
    for line in df_out.lines().skip(1) {
        let cols: Vec<&str> = line.split_whitespace().collect();
        if cols.len() >= 4 {
            let total = cols[1].trim_end_matches('M').parse::<u64>().unwrap_or(0);
            let used = cols[2].trim_end_matches('M').parse::<u64>().unwrap_or(0);
            let free = cols[3].trim_end_matches('M').parse::<u64>().unwrap_or(0);
            if total > 0 {
                return (total, used, free);
            }
        }
    }
    (0, 0, 0)
}

fn humanize_package_name(pkg: &str) -> String {
    let last = pkg.split('.').last().unwrap_or(pkg);
    let mut chars = last.chars();
    match chars.next() {
        None => pkg.to_string(),
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
    }
}

fn create_temp_extract_dir() -> Result<PathBuf, DiagnosticReport> {
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let dir = std::env::temp_dir().join(format!("wearbridge_bundle_{ts}"));
    fs::create_dir_all(&dir).map_err(|e| {
        DiagnosticReport::from_adb_error("Extract split bundle", &format!("Temp dir error: {e}"))
    })?;
    Ok(dir)
}

fn extract_bundle_apks(archive_path: &Path, dest_dir: &Path) -> Result<Vec<PathBuf>, DiagnosticReport> {
    let file = fs::File::open(archive_path).map_err(|e| {
        DiagnosticReport::from_adb_error("Extract split bundle", &format!("Open error: {e}"))
    })?;
    let mut archive = ZipArchive::new(file).map_err(|e| {
        DiagnosticReport::from_adb_error("Extract split bundle", &format!("Zip error: {e}"))
    })?;

    let mut apks = Vec::new();
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| {
            DiagnosticReport::from_adb_error("Extract split bundle", &format!("Entry error: {e}"))
        })?;
        let name = entry.name().to_string();
        if !name.to_lowercase().ends_with(".apk") {
            continue;
        }
        let safe_name = Path::new(&name)
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| format!("split_{i}.apk"));
        let out_path = dest_dir.join(&safe_name);
        let mut out_file = fs::File::create(&out_path).map_err(|e| {
            DiagnosticReport::from_adb_error("Extract split bundle", &format!("Write error: {e}"))
        })?;
        std::io::copy(&mut entry, &mut out_file).map_err(|e| {
            DiagnosticReport::from_adb_error("Extract split bundle", &format!("Copy error: {e}"))
        })?;
        apks.push(out_path);
    }

    apks.sort_by(|a, b| {
        let a_base = a
            .file_name()
            .map(|n| n.to_string_lossy().eq_ignore_ascii_case("base.apk"))
            .unwrap_or(false);
        let b_base = b
            .file_name()
            .map(|n| n.to_string_lossy().eq_ignore_ascii_case("base.apk"))
            .unwrap_or(false);
        b_base.cmp(&a_base).then_with(|| a.cmp(b))
    });

    Ok(apks)
}

fn restore_log_path() -> PathBuf {
    let base = dirs::config_dir().unwrap_or_else(std::env::temp_dir);
    base.join("wearbridge").join("removed_system_apps.json")
}

fn append_removed_system_app(package_name: &str, label: &str) -> Result<(), String> {
    let path = restore_log_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let mut items: Vec<RemovedSystemApp> = if path.exists() {
        let raw = fs::read_to_string(&path).unwrap_or_default();
        serde_json::from_str(&raw).unwrap_or_default()
    } else {
        Vec::new()
    };

    items.retain(|i| i.package_name != package_name);
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    items.insert(
        0,
        RemovedSystemApp {
            package_name: package_name.to_string(),
            label: label.to_string(),
            removed_at: now,
        },
    );

    let json = serde_json::to_string_pretty(&items).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| e.to_string())
}

fn remove_from_restore_log(package_name: &str) -> Result<(), String> {
    let path = restore_log_path();
    if !path.exists() {
        return Ok(());
    }
    let raw = fs::read_to_string(&path).unwrap_or_default();
    let mut items: Vec<RemovedSystemApp> = serde_json::from_str(&raw).unwrap_or_default();
    items.retain(|i| i.package_name != package_name);
    let json = serde_json::to_string_pretty(&items).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| e.to_string())
}

fn saved_watches_path() -> PathBuf {
    let base = dirs::config_dir().unwrap_or_else(std::env::temp_dir);
    base.join("wearbridge").join("saved_watches.json")
}

fn read_u32_le(data: &[u8], offset: usize) -> Option<u32> {
    let slice = data.get(offset..offset + 4)?;
    Some(u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

fn read_u16_le(data: &[u8], offset: usize) -> Option<u16> {
    let slice = data.get(offset..offset + 2)?;
    Some(u16::from_le_bytes([slice[0], slice[1]]))
}

fn parse_axml_package_and_version(data: &[u8]) -> Option<(String, Option<String>)> {
    if data.len() < 36 {
        return None;
    }
    // String pool chunk starts at offset 8
    let sp_off = 8usize;
    let string_count = read_u32_le(data, sp_off + 8)? as usize;
    let flags = read_u32_le(data, sp_off + 16)?;
    let strings_start = sp_off + read_u32_le(data, sp_off + 20)? as usize;
    let is_utf8 = (flags & 0x100) != 0;
    let offsets_base = sp_off + 28;

    let mut strings = Vec::with_capacity(string_count.min(512));
    for i in 0..string_count.min(512) {
        let rel = read_u32_le(data, offsets_base + i * 4)? as usize;
        let pos = strings_start.checked_add(rel)?;
        if is_utf8 {
            let mut p = pos;
            if *data.get(p)? >= 0x80 {
                p += 2;
            } else {
                p += 1;
            }
            let len_byte = *data.get(p)? as usize;
            let str_len = if (len_byte & 0x80) != 0 {
                let b2 = *data.get(p + 1)? as usize;
                p += 2;
                ((len_byte & 0x7f) << 8) | b2
            } else {
                p += 1;
                len_byte
            };
            if let Some(slice) = data.get(p..p + str_len) {
                strings.push(String::from_utf8_lossy(slice).to_string());
            }
        } else {
            let char_len = read_u16_le(data, pos)? as usize;
            let p = pos + 2;
            if let Some(slice) = data.get(p..p + char_len * 2) {
                let u16s: Vec<u16> = slice
                    .chunks_exact(2)
                    .map(|c| u16::from_le_bytes([c[0], c[1]]))
                    .collect();
                strings.push(String::from_utf16_lossy(&u16s));
            }
        }
    }

    let pkg = strings.iter().find(|s| {
        s.contains('.')
            && !s.contains('/')
            && !s.contains(' ')
            && !s.starts_with("http")
            && !s.starts_with("android.")
            && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '_')
            && s.split('.').count() >= 3
    })?;

    let ver = strings
        .iter()
        .find(|s| {
            s.contains('.')
                && s.len() <= 24
                && s.chars().next().map(|c| c.is_ascii_digit()).unwrap_or(false)
                && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_')
        })
        .cloned();

    Some((pkg.clone(), ver))
}

#[derive(Debug, Clone)]
struct LogicalDisplayMeta {
    logical_id: String,
    sf_id: Option<String>,
    size: Option<(u32, u32)>,
    name: Option<String>,
    is_virtual: bool,
}

fn display_label(
    kind: DisplayKind,
    logical: &str,
    name: Option<&str>,
    size: Option<(u32, u32)>,
) -> String {
    let size = size.map(|(w, h)| format!(" ({w}x{h})")).unwrap_or_default();
    match kind {
        DisplayKind::External => format!("Glasses / external screen{size}"),
        DisplayKind::BuiltIn => format!("Built-in screen{size}"),
        DisplayKind::AppWindow => {
            let name = name.filter(|n| !n.is_empty()).unwrap_or("hidden");
            format!("App window {logical}: {name}{size}")
        }
    }
}

/// The logical display ID when it names an external display (anything but the built-in Display 0).
fn external_logical_display(id: &str) -> Option<&str> {
    let id = id.trim();
    matches!(id.parse::<u32>(), Ok(n) if n != 0).then_some(id)
}

/// Asks for more redraws than Android's 60 Hz composition rate so that no composition is missed.
fn frame_pump_command(logical_id: &str) -> String {
    format!(
        "CLASSPATH={FRAME_PUMP_REMOTE_PATH} app_process / com.wearsuite.recorder.FramePump {logical_id} 90"
    )
}

fn parse_scrcpy_res_hint(hint: &str) -> Option<(u32, u32)> {
    let re = Regex::new(r"(\d+)\s*x\s*(\d+)").ok()?;
    for caps in re.captures_iter(hint) {
        if let (Ok(w), Ok(h)) = (caps[1].parse::<u32>(), caps[2].parse::<u32>()) {
            if w >= 64 && h >= 64 {
                return Some((w, h));
            }
        }
    }
    None
}

fn scrcpy_log_has_fatal_error(log_txt: &str) -> bool {
    log_txt.contains("ERROR: Recording failed")
        || log_txt.contains("ERROR: Demuxer error")
        || log_txt.contains("[server] ERROR:")
        || log_txt.contains("IllegalArgumentException")
        || log_txt.contains("Exception on thread")
        || log_txt.contains("ERROR: Could not")
}

fn parse_dumpsys_display(dump: &str) -> HashMap<String, LogicalDisplayMeta> {
    let mut device_map: HashMap<String, (Option<String>, Option<(u32, u32)>, bool)> =
        HashMap::new();
    let mut logical_map: HashMap<String, LogicalDisplayMeta> = HashMap::new();

    let dev_re = Regex::new(
        r#"DisplayDeviceInfo\{"([^"]+)":[^}\n]*?uniqueId="([^"]+)"[^}\n]*?(\d+)\s*x\s*(\d+)"#,
    )
    .ok();
    let disp_id_re = Regex::new(r"displayId\s+(\d+)").ok();
    let info_name_re = Regex::new(r#"DisplayInfo\{"([^"]*)""#).ok();
    let unique_id_re = Regex::new(r#"uniqueId\s*(?:=\s*)?"([^"]+)""#).ok();
    let real_size_re = Regex::new(r"real\s+(\d+)\s*x\s*(\d+)").ok();
    let block_hdr_re = Regex::new(r"^Display\s+(\d+):$").ok();

    let mut in_logical = false;
    let mut current_id: Option<String> = None;

    for raw_line in dump.lines() {
        let trimmed = raw_line.trim();

        if trimmed.starts_with("Logical Displays:") {
            in_logical = true;
            current_id = None;
            continue;
        }
        if in_logical
            && (trimmed.starts_with("DisplayModeDirector")
                || trimmed.starts_with("PersistentDataStore")
                || trimmed.starts_with("DisplayPowerController")
                || trimmed.starts_with("Display Devices:")
                || trimmed.starts_with("Display Adapters:"))
        {
            in_logical = false;
            current_id = None;
        }

        if let Some(ref re) = dev_re {
            if let Some(caps) = re.captures(trimmed) {
                let dev_name = caps[1].to_string();
                let uid = &caps[2];
                let sf_id = uid.strip_prefix("local:").map(|s| s.to_string());
                let is_virt = uid.starts_with("virtual:")
                    || trimmed.contains("FLAG_PRIVATE") && sf_id.is_none();
                let sz = match (caps[3].parse::<u32>(), caps[4].parse::<u32>()) {
                    (Ok(w), Ok(h)) if w > 0 && h > 0 => Some((w, h)),
                    _ => None,
                };
                device_map.insert(dev_name, (sf_id, sz, is_virt));
            }
        }

        if in_logical {
            if let Some(ref re) = block_hdr_re {
                if let Some(caps) = re.captures(trimmed) {
                    let lid = caps[1].to_string();
                    current_id = Some(lid.clone());
                    logical_map.entry(lid.clone()).or_insert(LogicalDisplayMeta {
                        logical_id: lid,
                        sf_id: None,
                        size: None,
                        name: None,
                        is_virtual: false,
                    });
                    continue;
                }
            }
            if let Some(rest) = trimmed.strip_prefix("mDisplayId=") {
                let lid = rest.trim().to_string();
                if !lid.is_empty() && lid.chars().all(|c| c.is_ascii_digit()) {
                    current_id = Some(lid.clone());
                    logical_map.entry(lid.clone()).or_insert(LogicalDisplayMeta {
                        logical_id: lid,
                        sf_id: None,
                        size: None,
                        name: None,
                        is_virtual: false,
                    });
                }
                continue;
            }
            if let Some(dev_name) = trimmed.strip_prefix("mPrimaryDisplayDevice=") {
                if let Some(ref lid) = current_id {
                    if let Some((sf_id, sz, is_virt)) = device_map.get(dev_name.trim()) {
                        let entry = logical_map.entry(lid.clone()).or_insert(LogicalDisplayMeta {
                            logical_id: lid.clone(),
                            sf_id: None,
                            size: None,
                            name: None,
                            is_virtual: false,
                        });
                        if entry.sf_id.is_none() {
                            entry.sf_id = sf_id.clone();
                        }
                        if entry.size.is_none() {
                            entry.size = *sz;
                        }
                        if *is_virt {
                            entry.is_virtual = true;
                        }
                    }
                }
            }
        }

        if trimmed.contains("DisplayInfo{") {
            let lid = disp_id_re
                .as_ref()
                .and_then(|re| re.captures(trimmed))
                .map(|c| c[1].to_string())
                .or_else(|| current_id.clone());
            if let Some(lid) = lid {
                let is_override = trimmed.starts_with("mOverrideDisplayInfo=");
                let entry = logical_map.entry(lid.clone()).or_insert(LogicalDisplayMeta {
                    logical_id: lid,
                    sf_id: None,
                    size: None,
                    name: None,
                    is_virtual: false,
                });

                if let Some(ref re) = info_name_re {
                    if let Some(caps) = re.captures(trimmed) {
                        if entry.name.is_none() {
                            entry.name = Some(caps[1].to_string());
                        }
                    }
                }
                if let Some(ref re) = unique_id_re {
                    if let Some(caps) = re.captures(trimmed) {
                        let uid = &caps[1];
                        if let Some(sf) = uid.strip_prefix("local:") {
                            entry.sf_id = Some(sf.to_string());
                            entry.is_virtual = false;
                        } else if uid.starts_with("virtual:") {
                            entry.is_virtual = true;
                        }
                    }
                }
                if trimmed.contains("type VIRTUAL") {
                    entry.is_virtual = true;
                }
                if let Some(ref re) = real_size_re {
                    if let Some(caps) = re.captures(trimmed) {
                        if let (Ok(w), Ok(h)) = (caps[1].parse::<u32>(), caps[2].parse::<u32>()) {
                            if w > 0 && h > 0 && (entry.size.is_none() || is_override) {
                                entry.size = Some((w, h));
                            }
                        }
                    }
                }
            }
        }
    }

    logical_map
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_dumpsys_display_distinguishes_virtual_and_external() {
        let sample = r#"
Display Devices: size=3
  DisplayDeviceInfo{"Built-in Screen": uniqueId="local:4619827259835644672", 1080 x 2400, modeId 1}
  DisplayDeviceInfo{"AppLauncher-VD-0": uniqueId="virtual:com.viture.launcher,10123,AppLauncher-VD-0,0", 1920 x 1080, modeId 2}
  DisplayDeviceInfo{"VITURE": uniqueId="local:4619827552459668225", 3840 x 1200, modeId 3}

Logical Displays: size=3
  Display 0:
    mDisplayId=0
    mPrimaryDisplayDevice=Built-in Screen
    mBaseDisplayInfo=DisplayInfo{"Built-in Screen", displayId 0, uniqueId "local:4619827259835644672", app 1080 x 2400, real 1080 x 2400, modes [{id=1, width=1080, height=2400}], type INTERNAL}
  Display 4:
    mDisplayId=4
    mPrimaryDisplayDevice=AppLauncher-VD-0
    mBaseDisplayInfo=DisplayInfo{"AppLauncher-VD-0", displayId 4, uniqueId "virtual:com.viture.launcher,10123,AppLauncher-VD-0,0", app 1920 x 1080, real 1920 x 1080, type VIRTUAL}
  Display 5:
    mDisplayId=5
    mPrimaryDisplayDevice=VITURE
    mBaseDisplayInfo=DisplayInfo{"VITURE", displayId 5, uniqueId "local:4619827552459668225", app 3840 x 1200, real 3840 x 1200, type EXTERNAL}
"#;
        let map = parse_dumpsys_display(sample);
        let d0 = map.get("0").expect("display 0");
        assert_eq!(d0.sf_id.as_deref(), Some("4619827259835644672"));
        assert_eq!(d0.size, Some((1080, 2400)));
        assert!(!d0.is_virtual);

        let d4 = map.get("4").expect("display 4");
        assert_eq!(d4.sf_id, None);
        assert_eq!(d4.size, Some((1920, 1080)));
        assert!(d4.is_virtual);

        let d5 = map.get("5").expect("display 5");
        assert_eq!(d5.sf_id.as_deref(), Some("4619827552459668225"));
        assert_eq!(d5.size, Some((3840, 1200)));
        assert!(!d5.is_virtual);
    }

    #[test]
    fn test_display_labels_and_order() {
        assert_eq!(
            display_label(DisplayKind::External, "13", Some("HDMI Screen"), Some((3840, 1200))),
            "Glasses / external screen (3840x1200)"
        );
        assert_eq!(
            display_label(DisplayKind::AppWindow, "6", Some("AppLauncher-VD-1"), Some((1920, 1080))),
            "App window 6: AppLauncher-VD-1 (1920x1080)"
        );
        assert_eq!(display_label(DisplayKind::BuiltIn, "0", None, None), "Built-in screen");
        assert!(DisplayKind::External < DisplayKind::BuiltIn);
        assert!(DisplayKind::BuiltIn < DisplayKind::AppWindow);
    }

    #[test]
    fn test_external_logical_display() {
        assert_eq!(external_logical_display("11"), Some("11"));
        assert_eq!(external_logical_display(" 13 "), Some("13"));
        assert_eq!(external_logical_display("0"), None);
        assert_eq!(external_logical_display(""), None);
        assert_eq!(external_logical_display("11; reboot"), None);
    }

    #[test]
    fn test_parse_scrcpy_res_hint() {
        assert_eq!(
            parse_scrcpy_res_hint(r#"(1920x1080 240dpi, virtual, "AppLauncher-VD-0")"#),
            Some((1920, 1080))
        );
        assert_eq!(parse_scrcpy_res_hint("(3840x1200)"), Some((3840, 1200)));
    }
}
