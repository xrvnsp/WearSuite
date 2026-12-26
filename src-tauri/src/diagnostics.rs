use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticReport {
    pub code: String,
    pub title: String,
    pub summary: String,
    pub steps: Vec<String>,
    pub technical_log: String,
}

impl DiagnosticReport {
    pub fn from_adb_error(action: &str, raw_output: &str) -> Self {
        let lower = raw_output.to_lowercase();

        if lower.contains("adb_not_found") || lower.contains("program not found") || lower.contains("cannot find the file") {
            return Self {
                code: "ADB_MISSING".into(),
                title: "ADB binary not found".into(),
                summary: "WearSuite could not locate the bundled adb sidecar or a system adb executable.".into(),
                steps: vec![
                    "Install Android Platform Tools and ensure `adb` is in your system PATH.".into(),
                    "Or place the platform-specific `adb` binary in `src-tauri/binaries/` before building.".into(),
                ],
                technical_log: format!("[{action}]\n{raw_output}"),
            };
        }

        if action == "Pair watch" && !lower.contains("wrong password") && !lower.contains("invalid pairing code") {
            return Self {
                code: "PAIRING_FAILED".into(),
                title: "ADB could not confirm pairing".into(),
                summary: "Check the pairing port and code together. The port can change when you reopen the pairing screen.".into(),
                steps: vec![
                    "If this PC already appears under Paired devices, go back and connect using the main Wireless debugging port.".into(),
                    "Otherwise open Pair new device and enter both the displayed port and six digits. Keep that screen open.".into(),
                    "Check that both devices can communicate over the same Wi-Fi network.".into(),
                ],
                technical_log: format!("[{action}]\n{raw_output}"),
            };
        }

        if lower.contains("wrong password") || lower.contains("invalid pairing code") {
            return Self {
                code: "PAIRING_CODE_INVALID".into(),
                title: "6-digit pairing code expired or mismatched".into(),
                summary: "Wear OS generates a fresh 6-digit code and port each time you open 'Pair new device'.".into(),
                steps: vec![
                    "On your watch, close and reopen Developer options → Wireless debugging → Pair new device.".into(),
                    "Confirm the new 6-digit code and port match what is entered in WearSuite.".into(),
                    "Keep the pairing dialog open on the watch screen until pairing completes.".into(),
                ],
                technical_log: format!("[{action}]\n{raw_output}"),
            };
        }

        if lower.contains("connection refused") || lower.contains("failed to connect") || lower.contains("unable to connect") || lower.contains("timed out") {
            return Self {
                code: "WATCH_UNREACHABLE".into(),
                title: "Watch is unreachable over Wi-Fi".into(),
                summary: "Wear OS may have put Wi-Fi to sleep or rotated its Wireless Debugging port.".into(),
                steps: vec![
                    "Wake your watch screen and verify Wi-Fi is set to 'Always On' in Settings → Connections → Wi-Fi.".into(),
                    "Confirm both your watch and PC are on the same 2.4 GHz / 5 GHz Wi-Fi network (not Guest/AP-isolated).".into(),
                    "Click 'Reconnect' in the top status pill to re-discover the watch's current port.".into(),
                ],
                technical_log: format!("[{action}]\n{raw_output}"),
            };
        }

        if lower.contains("device offline") || lower.contains("no devices/emulators found") || lower.contains("device not found") {
            return Self {
                code: "DEVICE_OFFLINE".into(),
                title: "Watch connection dropped".into(),
                summary: "The ADB session is no longer active. This commonly happens when the watch goes into deep sleep.".into(),
                steps: vec![
                    "Tap the watch face to wake it up.".into(),
                    "Toggle Wireless debugging off and back on if needed, then click 'Reconnect'.".into(),
                ],
                technical_log: format!("[{action}]\n{raw_output}"),
            };
        }

        if lower.contains("install_failed_no_matching_abis") || lower.contains("abi") {
            return Self {
                code: "ABI_MISMATCH".into(),
                title: "App architecture incompatible with watch CPU".into(),
                summary: "This APK does not contain native libraries compatible with your Galaxy Watch's processor (typically armeabi-v7a or arm64-v8a).".into(),
                steps: vec![
                    "Download a universal APK or a split bundle (.apkm / .xapk) that includes armeabi-v7a or arm64-v8a.".into(),
                    "Check if a dedicated Wear OS build of the app is available.".into(),
                ],
                technical_log: format!("[{action}]\n{raw_output}"),
            };
        }

        if lower.contains("install_failed_insufficient_storage") || lower.contains("no space left") {
            return Self {
                code: "INSUFFICIENT_STORAGE".into(),
                title: "Not enough storage on watch".into(),
                summary: "Your watch does not have enough free internal storage to extract and install this package.".into(),
                steps: vec![
                    "Open Installed Apps and remove unused sideloaded or user apps.".into(),
                    "Check free space on the Dashboard before retrying.".into(),
                ],
                technical_log: format!("[{action}]\n{raw_output}"),
            };
        }

        if lower.contains("install_failed_version_downgrade") {
            return Self {
                code: "VERSION_DOWNGRADE".into(),
                title: "Newer version already installed".into(),
                summary: "The watch already has a newer version of this app installed.".into(),
                steps: vec![
                    "Uninstall the existing version from Installed Apps first, then install this APK.".into(),
                ],
                technical_log: format!("[{action}]\n{raw_output}"),
            };
        }

        if lower.contains("install_failed_update_incompatible") || lower.contains("signatures do not match") {
            return Self {
                code: "SIGNATURE_MISMATCH".into(),
                title: "App signature mismatch".into(),
                summary: "An app with the same package ID is installed with a different signing certificate.".into(),
                steps: vec![
                    "Uninstall the existing app first before sideloading this build.".into(),
                ],
                technical_log: format!("[{action}]\n{raw_output}"),
            };
        }

        Self {
            code: "ADB_COMMAND_FAILED".into(),
            title: format!("{action} failed"),
            summary: "The watch returned an unexpected ADB error.".into(),
            steps: vec![
                "Verify the watch screen is awake and Wireless debugging is enabled.".into(),
                "Expand the technical log below for exact ADB output.".into(),
            ],
            technical_log: format!("[{action}]\n{raw_output}"),
        }
    }
}
