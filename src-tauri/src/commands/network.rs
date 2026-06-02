use crate::error::{AppError, CommandResult};
use serde::Serialize;
use std::process::Command;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

#[derive(Debug, Serialize)]
pub struct NetworkTelemetry {
    received_bytes: u64,
    transmitted_bytes: u64,
    received_packets: u64,
    transmitted_packets: u64,
    interface_count: usize,
    interfaces: Vec<String>,
    sample_ms: u128,
    wifi_rssi_dbm: Option<i32>,
    wifi_noise_dbm: Option<i32>,
    wifi_channel: Option<String>,
    wifi_band: Option<String>,
    wifi_frequency_mhz: Option<u32>,
    wifi_snr_db: Option<i32>,
    internet_online: bool,
    latency_ms: Option<f64>,
    dns_ok: bool,
    dns_latency_ms: Option<f64>,
}

#[derive(Debug, Default)]
struct WifiSignal {
    rssi_dbm: Option<i32>,
    noise_dbm: Option<i32>,
    channel: Option<String>,
    band: Option<String>,
    frequency_mhz: Option<u32>,
    snr_db: Option<i32>,
}

#[tauri::command]
pub async fn get_network_telemetry() -> CommandResult<NetworkTelemetry> {
    Ok(tauri::async_runtime::spawn_blocking(read_network_telemetry).await??)
}

fn read_network_telemetry() -> CommandResult<NetworkTelemetry> {
    let output = Command::new("netstat")
        .args(["-ibn"])
        .output()
        .map_err(|e| AppError::io(format!("netstat -ibn: {e}")))?;

    if !output.status.success() {
        return Err(AppError::internal(format!(
            "netstat -ibn failed: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        )));
    }

    let text = String::from_utf8_lossy(&output.stdout);
    let mut received_bytes = 0_u64;
    let mut transmitted_bytes = 0_u64;
    let mut received_packets = 0_u64;
    let mut transmitted_packets = 0_u64;
    let mut interfaces = Vec::new();

    for line in text.lines().skip(1) {
        let fields: Vec<&str> = line.split_whitespace().collect();
        if fields.len() < 9 || !fields.iter().any(|field| field.starts_with("<Link#")) {
            continue;
        }

        let name = fields[0];
        if should_ignore_interface(name) {
            continue;
        }

        let len = fields.len();
        let Some(ipkts) = fields
            .get(len.saturating_sub(7))
            .and_then(|v| v.parse::<u64>().ok())
        else {
            continue;
        };
        let Some(ibytes) = fields
            .get(len.saturating_sub(5))
            .and_then(|v| v.parse::<u64>().ok())
        else {
            continue;
        };
        let Some(opkts) = fields
            .get(len.saturating_sub(4))
            .and_then(|v| v.parse::<u64>().ok())
        else {
            continue;
        };
        let Some(obytes) = fields
            .get(len.saturating_sub(2))
            .and_then(|v| v.parse::<u64>().ok())
        else {
            continue;
        };

        if ibytes == 0 && obytes == 0 && ipkts == 0 && opkts == 0 {
            continue;
        }

        received_bytes = received_bytes.saturating_add(ibytes);
        transmitted_bytes = transmitted_bytes.saturating_add(obytes);
        received_packets = received_packets.saturating_add(ipkts);
        transmitted_packets = transmitted_packets.saturating_add(opkts);
        interfaces.push(name.to_string());
    }

    let wifi = read_wifi_signal();
    let latency_ms = measure_ping_latency_ms();
    let dns_latency_ms = measure_dns_latency_ms();

    Ok(NetworkTelemetry {
        received_bytes,
        transmitted_bytes,
        received_packets,
        transmitted_packets,
        interface_count: interfaces.len(),
        interfaces,
        sample_ms: SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(|e| AppError::internal(e.to_string()))?
            .as_millis(),
        wifi_rssi_dbm: wifi.rssi_dbm,
        wifi_noise_dbm: wifi.noise_dbm,
        wifi_channel: wifi.channel,
        wifi_band: wifi.band,
        wifi_frequency_mhz: wifi.frequency_mhz,
        wifi_snr_db: wifi.snr_db,
        internet_online: latency_ms.is_some() || dns_latency_ms.is_some(),
        latency_ms,
        dns_ok: dns_latency_ms.is_some(),
        dns_latency_ms,
    })
}

fn should_ignore_interface(name: &str) -> bool {
    name.ends_with('*')
        || name == "lo0"
        || name.starts_with("gif")
        || name.starts_with("stf")
        || name.starts_with("bridge")
        || name.starts_with("awdl")
        || name.starts_with("llw")
        || name.starts_with("anpi")
}

fn read_wifi_signal() -> WifiSignal {
    read_airport_signal()
        .or_else(read_system_profiler_signal)
        .unwrap_or_default()
}

fn read_airport_signal() -> Option<WifiSignal> {
    let airport =
        "/System/Library/PrivateFrameworks/Apple80211.framework/Versions/Current/Resources/airport";
    let output = Command::new(airport).arg("-I").output();
    let Ok(output) = output else {
        return None;
    };
    if !output.status.success() {
        return None;
    }

    let text = String::from_utf8_lossy(&output.stdout);
    let mut signal = WifiSignal::default();

    for line in text.lines() {
        let Some((key, value)) = line.split_once(':') else {
            continue;
        };
        let key = key.trim();
        let value = value.trim();
        match key {
            "agrCtlRSSI" => signal.rssi_dbm = value.parse::<i32>().ok(),
            "agrCtlNoise" => signal.noise_dbm = value.parse::<i32>().ok(),
            "channel" => signal.channel = Some(value.to_string()),
            _ => {}
        }
    }

    if signal.rssi_dbm.is_some() || signal.noise_dbm.is_some() || signal.channel.is_some() {
        Some(enrich_wifi_signal(signal))
    } else {
        None
    }
}

fn read_system_profiler_signal() -> Option<WifiSignal> {
    let output = Command::new("system_profiler")
        .arg("SPAirPortDataType")
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }

    let text = String::from_utf8_lossy(&output.stdout);
    let mut in_current_network = false;
    let mut signal = WifiSignal::default();

    for line in text.lines() {
        let line = line.trim();
        if line == "Current Network Information:" {
            in_current_network = true;
            continue;
        }
        if !in_current_network {
            continue;
        }
        if line == "Other Local Wi-Fi Networks:" || line.ends_with("Local Wi-Fi Networks:") {
            break;
        }

        let Some((key, value)) = line.split_once(':') else {
            continue;
        };
        let key = key.trim();
        let value = value.trim();
        match key {
            "Channel" => signal.channel = Some(value.to_string()),
            "Signal / Noise" => {
                let parts: Vec<&str> = value.split('/').collect();
                signal.rssi_dbm = parts.first().and_then(|part| extract_first_i32(part));
                signal.noise_dbm = parts.get(1).and_then(|part| extract_first_i32(part));
            }
            _ => {}
        }
    }

    if signal.rssi_dbm.is_some() || signal.noise_dbm.is_some() || signal.channel.is_some() {
        Some(enrich_wifi_signal(signal))
    } else {
        None
    }
}

fn enrich_wifi_signal(mut signal: WifiSignal) -> WifiSignal {
    if signal.snr_db.is_none() {
        signal.snr_db = signal
            .rssi_dbm
            .zip(signal.noise_dbm)
            .map(|(rssi, noise)| rssi - noise);
    }

    if let Some(channel) = signal.channel.as_deref() {
        let channel_num = extract_first_u32(channel);
        let band = if channel.contains("6GHz") {
            Some("6GHz".to_string())
        } else if channel.contains("5GHz") {
            Some("5GHz".to_string())
        } else if channel.contains("2GHz") || channel.contains("2.4GHz") {
            Some("2.4GHz".to_string())
        } else {
            channel_num.and_then(infer_band_from_channel)
        };
        signal.band = band.clone();
        signal.frequency_mhz =
            channel_num.and_then(|ch| frequency_for_channel(ch, band.as_deref()));
    }

    signal
}

fn extract_first_i32(value: &str) -> Option<i32> {
    value
        .split(|c: char| !(c == '-' || c.is_ascii_digit()))
        .find(|part| !part.is_empty() && *part != "-")
        .and_then(|part| part.parse::<i32>().ok())
}

fn extract_first_u32(value: &str) -> Option<u32> {
    value
        .split(|c: char| !c.is_ascii_digit())
        .find(|part| !part.is_empty())
        .and_then(|part| part.parse::<u32>().ok())
}

fn infer_band_from_channel(channel: u32) -> Option<String> {
    match channel {
        1..=14 => Some("2.4GHz".to_string()),
        32..=177 => Some("5GHz".to_string()),
        181..=233 => Some("6GHz".to_string()),
        _ => None,
    }
}

fn frequency_for_channel(channel: u32, band: Option<&str>) -> Option<u32> {
    match band {
        Some("2.4GHz") => {
            if channel == 14 {
                Some(2484)
            } else if (1..=13).contains(&channel) {
                Some(2407 + channel * 5)
            } else {
                None
            }
        }
        Some("5GHz") => Some(5000 + channel * 5),
        Some("6GHz") => Some(5950 + channel * 5),
        _ => None,
    }
}

fn measure_ping_latency_ms() -> Option<f64> {
    let output = Command::new("ping")
        .args(["-c", "1", "-W", "1000", "1.1.1.1"])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    for part in text.split_whitespace() {
        if let Some(value) = part.strip_prefix("time=") {
            if let Ok(ms) = value.trim_end_matches("ms").parse::<f64>() {
                return Some(ms);
            }
        }
    }
    None
}

fn measure_dns_latency_ms() -> Option<f64> {
    let start = Instant::now();
    let output = Command::new("dig")
        .args(["+time=1", "+tries=1", "example.com", "@1.1.1.1"])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    if !stdout.contains("ANSWER SECTION") && !stdout.contains("status: NOERROR") {
        return None;
    }
    Some(start.elapsed().as_secs_f64() * 1000.0)
}
