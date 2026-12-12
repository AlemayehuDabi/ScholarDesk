//! Tauri-independent logic for supervising the Python sidecar, so it can be unit-tested anywhere.

use serde::{Deserialize, Serialize};
use std::time::Duration;

/// What the UI needs to talk to the backend.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BackendInfo {
    #[serde(rename = "baseUrl")]
    pub base_url: String,
    pub token: String,
}

#[derive(Debug, Deserialize)]
struct Ready {
    host: String,
    port: u16,
}

const READY_PREFIX: &str = "SCHOLARDESK_READY ";

/// Parse the single `SCHOLARDESK_READY {"host":..,"port":..}` line the backend prints once it listens.
pub fn parse_ready_line(line: &str, token: &str) -> Option<BackendInfo> {
    let json = line.trim().strip_prefix(READY_PREFIX)?;
    let ready: Ready = serde_json::from_str(json).ok()?;
    Some(BackendInfo {
        base_url: format!("http://{}:{}", ready.host, ready.port),
        token: token.to_string(),
    })
}

/// A fresh per-launch bearer token (192 bits of OS randomness, hex-encoded).
pub fn generate_token() -> String {
    let mut buf = [0u8; 24];
    getrandom::getrandom(&mut buf).expect("OS randomness unavailable");
    buf.iter().map(|b| format!("{b:02x}")).collect()
}

/// Restart policy for an unexpectedly exited sidecar: exponential backoff, bounded attempts.
#[derive(Debug, Clone, Copy)]
pub struct RestartPolicy {
    pub max_attempts: u32,
    pub base: Duration,
    pub cap: Duration,
}

impl Default for RestartPolicy {
    fn default() -> Self {
        Self { max_attempts: 3, base: Duration::from_millis(500), cap: Duration::from_secs(8) }
    }
}

impl RestartPolicy {
    /// Delay before restart attempt `attempt` (0-based); `None` once attempts are exhausted.
    pub fn delay(&self, attempt: u32) -> Option<Duration> {
        if attempt >= self.max_attempts {
            return None;
        }
        let ms = self.base.as_millis().saturating_mul(1u128 << attempt.min(16));
        Some(Duration::from_millis(ms.min(self.cap.as_millis()) as u64))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_ready_line() {
        let info = parse_ready_line("SCHOLARDESK_READY {\"host\": \"127.0.0.1\", \"port\": 51234}\n", "tok").unwrap();
        assert_eq!(info.base_url, "http://127.0.0.1:51234");
        assert_eq!(info.token, "tok");
    }

    #[test]
    fn ignores_other_output() {
        assert!(parse_ready_line("INFO: started", "t").is_none());
        assert!(parse_ready_line("SCHOLARDESK_READY not-json", "t").is_none());
        assert!(parse_ready_line("", "t").is_none());
    }

    #[test]
    fn tokens_are_unique_and_long_enough() {
        let (a, b) = (generate_token(), generate_token());
        assert_eq!(a.len(), 48);
        assert_ne!(a, b);
        assert!(a.chars().all(|c| c.is_ascii_hexdigit()));
    }

    #[test]
    fn backoff_grows_then_gives_up() {
        let p = RestartPolicy::default();
        assert_eq!(p.delay(0), Some(Duration::from_millis(500)));
        assert_eq!(p.delay(1), Some(Duration::from_millis(1000)));
        assert_eq!(p.delay(2), Some(Duration::from_millis(2000)));
        assert_eq!(p.delay(3), None);
    }

    #[test]
    fn backoff_is_capped() {
        let p = RestartPolicy { max_attempts: 20, base: Duration::from_secs(1), cap: Duration::from_secs(8) };
        assert_eq!(p.delay(10), Some(Duration::from_secs(8)));
    }

    #[test]
    fn backend_info_serializes_for_the_ui() {
        let json = serde_json::to_string(&BackendInfo { base_url: "http://h:1".into(), token: "t".into() }).unwrap();
        assert!(json.contains("\"baseUrl\""));
    }
}
