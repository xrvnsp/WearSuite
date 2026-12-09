use mdns_sd::{ServiceDaemon, ServiceEvent};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::time::{Duration, Instant};

const PAIRING_SERVICE: &str = "_adb-tls-pairing._tcp.local.";
const CONNECT_SERVICE: &str = "_adb-tls-connect._tcp.local.";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredWatch {
    pub id: String,
    pub name: String,
    pub ip: String,
    pub port: u16,
    pub service_type: String,
}

pub async fn scan_wifi_watches(timeout_ms: u64) -> Result<Vec<DiscoveredWatch>, String> {
    let clamped = timeout_ms.clamp(1000, 8000);
    tokio::task::spawn_blocking(move || scan_blocking(Duration::from_millis(clamped)))
        .await
        .map_err(|e| format!("mDNS scan task failed: {e}"))?
}

fn scan_blocking(timeout: Duration) -> Result<Vec<DiscoveredWatch>, String> {
    let mdns = ServiceDaemon::new().map_err(|e| format!("Failed to start mDNS daemon: {e}"))?;
    let pairing_rx = mdns
        .browse(PAIRING_SERVICE)
        .map_err(|e| format!("Failed to browse pairing mDNS: {e}"))?;
    let connect_rx = mdns
        .browse(CONNECT_SERVICE)
        .map_err(|e| format!("Failed to browse connect mDNS: {e}"))?;

    let mut found: HashMap<String, DiscoveredWatch> = HashMap::new();
    let deadline = Instant::now() + timeout;

    while Instant::now() < deadline {
        if let Ok(event) = pairing_rx.recv_timeout(Duration::from_millis(80)) {
            if let ServiceEvent::ServiceResolved(info) = event {
                if let Some(watch) = extract_watch(&info, "pairing") {
                    found.insert(watch.id.clone(), watch);
                }
            }
        }

        if let Ok(event) = connect_rx.recv_timeout(Duration::from_millis(80)) {
            if let ServiceEvent::ServiceResolved(info) = event {
                if let Some(watch) = extract_watch(&info, "connect") {
                    found.insert(watch.id.clone(), watch);
                }
            }
        }
    }

    let _ = mdns.stop_browse(PAIRING_SERVICE);
    let _ = mdns.stop_browse(CONNECT_SERVICE);
    let _ = mdns.shutdown();

    let mut list: Vec<DiscoveredWatch> = found.into_values().collect();
    list.sort_by(|a, b| a.service_type.cmp(&b.service_type).then(a.name.cmp(&b.name)));
    Ok(list)
}

fn extract_watch(info: &mdns_sd::ServiceInfo, service_type: &str) -> Option<DiscoveredWatch> {
    let ipv4 = info
        .get_addresses()
        .iter()
        .find(|ip| ip.is_ipv4())
        .map(|ip| ip.to_string())?;

    let port = info.get_port();
    let raw_name = info.get_fullname();
    let clean_name = raw_name
        .split('.')
        .next()
        .filter(|s| !s.is_empty())
        .unwrap_or("Galaxy Watch")
        .to_string();

    Some(DiscoveredWatch {
        id: format!("{service_type}:{ipv4}:{port}"),
        name: clean_name,
        ip: ipv4,
        port,
        service_type: service_type.to_string(),
    })
}
