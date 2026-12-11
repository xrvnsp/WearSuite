use regex::Regex;
use serde::Serialize;
use std::time::Duration;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OemVersion {
    installed: String,
    latest: String,
    newer: bool,
}

pub async fn check_version(package_name: &str, installed: &str) -> Result<OemVersion, String> {
    let url = match package_name {
        "com.samsung.android.watch.watchface.simpleultra" => "https://www.apkmirror.com/apk/samsung-electronics-co-ltd/simple-ultra-wear-os/",
        "com.samsung.android.watch.watchface.ultrainfoboard" => "https://www.apkmirror.com/apk/samsung-electronics-co-ltd/ultra-info-board-wear-os/",
        "com.samsung.android.watch.watchface.ultraanalog" => "https://www.apkmirror.com/apk/samsung-electronics-co-ltd/ultra-analog-wear-os/",
        "com.samsung.android.watch.watchface.infomodular" => "https://www.apkmirror.com/apk/samsung-electronics-co-ltd/info-board-wear-os/",
        "com.samsung.android.watch.watchface.spatialnumber" => "https://www.apkmirror.com/apk/samsung-electronics-co-ltd/spatial-number-wear-os/",
        "com.samsung.android.watch.watchface.stretchedtime" => "https://www.apkmirror.com/apk/samsung-electronics-co-ltd/stretched-time-wear-os/",
        "com.samsung.android.watch.watchface.fitnesscentric" => "https://www.apkmirror.com/apk/samsung-electronics-co-ltd/fitness-centric-wear-os/",
        "com.google.android.wearable.watchface.rwf" => "https://www.apkmirror.com/apk/google-inc/google-watch-faces-wear-os/",
        _ => return Err("No verified version source is available for this watch face.".into()),
    };
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .user_agent("WearSuite/0.1")
        .redirect(reqwest::redirect::Policy::none())
        .build().map_err(|_| "Could not initialize the version check.")?;
    let response = client.get(url).send().await
        .map_err(|_| "Could not reach APKMirror. Check your connection and try again.")?;
    if !response.status().is_success() {
        return Err(format!("APKMirror did not allow the version check (HTTP {}). Open the listing to check manually.", response.status().as_u16()));
    }
    let body = response.text().await.map_err(|_| "Could not read the APKMirror listing.")?;
    let latest = parse_latest(&body)?;
    let newer = compare_versions(&latest, installed)
        .ok_or("These versions could not be compared reliably. Check the listing manually.")?;
    Ok(OemVersion { installed: installed.into(), latest, newer })
}

fn parse_latest(body: &str) -> Result<String, String> {
    let tags = Regex::new(r"<[^>]*>").map_err(|_| "Could not parse the listing.")?;
    let text = tags.replace_all(&body, " ");
    let heading = Regex::new(r"(?i)all\s+versions").map_err(|_| "Could not parse the listing.")?;
    let section = heading.find(&text).map(|value| value.end())
        .ok_or("APKMirror did not provide a recognizable version list. Check the listing manually.")?;
    let pattern = Regex::new(r"(?i)version:\s*([0-9]+(?:\.[0-9]+)+)").map_err(|_| "Could not parse the listing.")?;
    pattern.captures(&text[section..]).and_then(|capture| capture.get(1))
        .map(|value| value.as_str().to_string())
        .ok_or_else(|| "APKMirror did not provide a recognizable version. Check the listing manually.".into())
}

fn compare_versions(latest: &str, installed: &str) -> Option<bool> {
    let parse = |value: &str| -> Option<Vec<u64>> {
        value.split('.').map(|part| part.parse::<u64>().ok()).collect()
    };
    let mut latest = parse(latest)?;
    let mut installed = parse(installed)?;
    let length = latest.len().max(installed.len());
    latest.resize(length, 0);
    installed.resize(length, 0);
    Some(latest > installed)
}

#[cfg(test)]
mod tests {
    use super::{compare_versions, parse_latest};

    #[test]
    fn compares_numeric_versions_without_guessing_non_numeric_versions() {
        assert_eq!(compare_versions("1.0.01.4110", "1.0.01.4051"), Some(true));
        assert_eq!(compare_versions("1.2", "1.2.0"), Some(false));
        assert_eq!(compare_versions("1.2", "1.3"), Some(false));
        assert_eq!(compare_versions("1.2-beta", "1.0"), None);
    }

    #[test]
    fn reads_version_from_the_version_list_and_rejects_missing_lists() {
        let html = "<p>Version: 0.1</p><h2>All versions</h2><span>Version:</span> 1.0.01.4110";
        assert_eq!(parse_latest(html).unwrap(), "1.0.01.4110");
        assert!(parse_latest("<p>Version: 1.0</p>").is_err());
    }
}
