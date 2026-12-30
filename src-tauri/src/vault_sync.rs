//! Obsidian vault refresh (KNOW-001, Library header option B picked by Khaneil 2026-12-30).
//!
//! The vault's "Set up daily sync.command" installs a Mac job (`com.atlas.vault-sync`) that runs
//! a private, fingerprint-checked copy of the sync script at 6:00 AM with its own Documents
//! permission. "Refresh vault" only asks launchd to start that same job now. Atlas never runs the
//! script itself, never reads or writes the vault, holds no key, and changes no permission. It
//! reads the job's log in ~/Library/Application Support/AtlasVaultSync to show the last sync.

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const LABEL: &str = "com.atlas.vault-sync";
/// A run whose log hasn't moved for this long is treated as stopped, not still running.
const STALE_RUN: Duration = Duration::from_secs(15 * 60);

#[derive(Serialize, Default, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct VaultSyncStatus {
    /// The daily job is set up on this Mac.
    pub installed: bool,
    /// A run has started and not written its exit line yet.
    pub running: bool,
    /// The date line of the newest run, as the job wrote it.
    pub last_started: Option<String>,
    /// The newest run's exit code (0 = fine).
    pub last_exit: Option<i32>,
    /// Notes the newest run changed.
    pub changed_notes: Option<u32>,
    /// The newest run's problem line, when it stopped early.
    pub problem: Option<String>,
    /// When the log last changed, in ms since 1970.
    pub log_updated_ms: Option<u64>,
    /// The vault folder the job writes to (from the job's own run script).
    pub vault: Option<String>,
    /// The daily time, "HH:MM".
    pub daily_at: Option<String>,
}

fn base() -> Option<PathBuf> {
    let home = std::env::var_os("HOME")?;
    Some(PathBuf::from(home).join("Library/Application Support/AtlasVaultSync"))
}

fn plist() -> Option<PathBuf> {
    let home = std::env::var_os("HOME")?;
    Some(PathBuf::from(home).join(format!("Library/LaunchAgents/{LABEL}.plist")))
}

/// The newest run in the job's log: everything after its last "=== date ===" line.
fn parse_log(log: &str, status: &mut VaultSyncStatus) {
    let Some(start) = log.rfind("=== ") else {
        return;
    };
    let run = &log[start..];
    let mut lines = run.lines();
    if let Some(head) = lines.next() {
        let date = head
            .trim()
            .trim_start_matches("===")
            .trim_end_matches("===")
            .trim();
        if !date.is_empty() {
            status.last_started = Some(date.to_string());
        }
    }
    let mut last_text: Option<&str> = None;
    for line in lines {
        let t = line.trim();
        if let Some(code) = t.strip_prefix("exit ") {
            status.last_exit = code.trim().parse().ok();
        } else if let Some(rest) = t
            .strip_prefix("Changed ")
            .or_else(|| t.strip_prefix("Would change "))
        {
            status.changed_notes = rest.split_whitespace().next().and_then(|n| n.parse().ok());
        } else if !t.is_empty() {
            last_text = Some(t);
        }
    }
    if status.last_started.is_some() && status.last_exit.is_none() {
        status.running = true;
    }
    if matches!(status.last_exit, Some(c) if c != 0) {
        status.problem = last_text.map(|t| t.chars().take(200).collect());
    }
}

/// `--vault "<path>"` in the job's run script.
fn parse_vault(script: &str) -> Option<String> {
    let at = script.find("--vault \"")? + "--vault \"".len();
    let end = script[at..].find('"')?;
    Some(script[at..at + end].to_string())
}

/// The Hour and Minute integers of the job's StartCalendarInterval.
fn parse_daily_at(plist: &str) -> Option<String> {
    let int_after = |key: &str| -> Option<u32> {
        let at = plist.find(&format!("<key>{key}</key>"))?;
        let rest = &plist[at..];
        let open = rest.find("<integer>")? + "<integer>".len();
        let close = rest[open..].find("</integer>")?;
        rest[open..open + close].trim().parse().ok()
    };
    let (h, m) = (int_after("Hour")?, int_after("Minute")?);
    (h < 24 && m < 60).then(|| format!("{h:02}:{m:02}"))
}

fn modified_ms(path: &Path) -> Option<u64> {
    let t = std::fs::metadata(path).ok()?.modified().ok()?;
    Some(t.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64)
}

fn read_status() -> VaultSyncStatus {
    let mut status = VaultSyncStatus::default();
    let (Some(base), Some(plist)) = (base(), plist()) else {
        return status;
    };
    let plist_text = std::fs::read_to_string(&plist).ok();
    status.installed = plist_text.is_some() && base.join("run-sync.sh").is_file();
    status.daily_at = plist_text.as_deref().and_then(parse_daily_at);
    status.vault = std::fs::read_to_string(base.join("run-sync.sh"))
        .ok()
        .as_deref()
        .and_then(parse_vault);
    let log = base.join("sync.log");
    if let Ok(text) = std::fs::read_to_string(&log) {
        parse_log(&text, &mut status);
    }
    status.log_updated_ms = modified_ms(&log);
    if status.running {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        let quiet = status
            .log_updated_ms
            .map(|m| now.saturating_sub(m))
            .unwrap_or(u64::MAX);
        if quiet > STALE_RUN.as_millis() as u64 {
            status.running = false;
            status.problem = Some("The last run stopped without finishing.".into());
        }
    }
    status
}

#[tauri::command]
pub async fn vault_sync_status() -> VaultSyncStatus {
    tauri::async_runtime::spawn_blocking(read_status)
        .await
        .unwrap_or_default()
}

/// Starts the installed daily job now. Refuses when it isn't set up or is already running.
#[tauri::command]
pub async fn vault_sync_refresh() -> Result<VaultSyncStatus, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let status = read_status();
        if !status.installed {
            return Err("The daily vault sync isn't set up on this Mac. Double-click \"Set up daily sync\" in the vault's Sync folder once.".into());
        }
        if status.running {
            return Err("The vault is already refreshing.".into());
        }
        let uid = Command::new("/usr/bin/id").arg("-u").output().map_err(|e| e.to_string())?;
        let uid = String::from_utf8_lossy(&uid.stdout).trim().to_string();
        if uid.is_empty() || !uid.chars().all(|c| c.is_ascii_digit()) {
            return Err("Couldn't read this Mac's user id.".into());
        }
        let out = Command::new("/bin/launchctl")
            .args(["kickstart", &format!("gui/{uid}/{LABEL}")])
            .output()
            .map_err(|e| e.to_string())?;
        if !out.status.success() {
            let why = String::from_utf8_lossy(&out.stderr).trim().chars().take(200).collect::<String>();
            return Err(if why.is_empty() { "macOS didn't start the vault sync.".into() } else { why });
        }
        Ok(read_status())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    const LOG: &str = "=== Mon Dec 29 06:00:01 EST 2026 ===\nSynced x at abc: 1 files\nChanged 3 notes. Report: r\nexit 0\n=== Tue Dec 30 06:00:02 EST 2026 ===\nFetched origin/main.\nSynced khaneilcampbell/ai-ops-atlas at 07e050f: 900 files\nChanged 14 notes. Report: 09 — Engineering Operations/Sync Reports/Sync 2026-12-30.md\nexit 0\n";

    #[test]
    fn reads_the_newest_run() {
        let mut s = VaultSyncStatus::default();
        parse_log(LOG, &mut s);
        assert_eq!(
            s.last_started.as_deref(),
            Some("Tue Dec 30 06:00:02 EST 2026")
        );
        assert_eq!(s.last_exit, Some(0));
        assert_eq!(s.changed_notes, Some(14));
        assert!(!s.running);
        assert_eq!(s.problem, None);
    }

    #[test]
    fn a_run_without_an_exit_line_is_running() {
        let mut s = VaultSyncStatus::default();
        parse_log(
            &format!("{LOG}=== Tue Dec 30 15:31:00 EST 2026 ===\nFetched origin/main.\n"),
            &mut s,
        );
        assert!(s.running);
        assert_eq!(s.last_exit, None);
        assert_eq!(s.changed_notes, None);
    }

    #[test]
    fn a_failed_run_keeps_its_last_line() {
        let mut s = VaultSyncStatus::default();
        parse_log(
            "=== d ===\nSync script changed unexpectedly; not running.\nexit 3\n",
            &mut s,
        );
        assert_eq!(s.last_exit, Some(3));
        assert_eq!(
            s.problem.as_deref(),
            Some("Sync script changed unexpectedly; not running.")
        );
    }

    #[test]
    fn an_empty_log_says_nothing() {
        let mut s = VaultSyncStatus::default();
        parse_log("", &mut s);
        assert_eq!(s, VaultSyncStatus::default());
    }

    #[test]
    fn reads_the_vault_and_the_daily_time() {
        let script = "\"/usr/bin/python3\" \"x/atlas_vault_sync.py\" --n8n \"a\" --repo \"b\" --vault \"/Users/k/Documents/Atlas Engineering Vault\" --fetch";
        assert_eq!(
            parse_vault(script).as_deref(),
            Some("/Users/k/Documents/Atlas Engineering Vault")
        );
        assert_eq!(parse_vault("nothing"), None);
        let plist = "<key>StartCalendarInterval</key><dict><key>Hour</key><integer>6</integer><key>Minute</key><integer>0</integer></dict>";
        assert_eq!(parse_daily_at(plist).as_deref(), Some("06:00"));
        assert_eq!(parse_daily_at("<plist/>"), None);
    }
}
