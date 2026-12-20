//! Sends approved Mac context to the ChatGPT bridge on the site (outbound only, no ports opened).
//! The device key comes from Settings on the site, is kept in the Keychain and can only replace
//! this Mac's snapshot. Each category is off until Khaneil switches it on here with Touch ID; the
//! site also has to have it switched on, and drops every field that isn't on its allowlist
//! (`src/contextBridge/macSnapshot.ts`). Raw localStorage, files, conversations and credentials
//! have no category, so they are never sent. Pushes happen on demand, never on a timer.

use crate::secrets;
use crate::usage_sync::UsageSync;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::Manager;

pub const HOOK_PATH: &str = "/api/hooks/context-snapshot";
/// Must match `MAC_CATEGORIES` in src/contextBridge/macSnapshot.ts (a test checks both).
pub const CATEGORIES: [&str; 3] = ["app_build", "workday", "library_shared"];
const MAX_BYTES: usize = 32_000;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
struct Saved {
    approved: Vec<String>,
    last_push_at: Option<String>,
    last_error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct SnapshotStatus {
    key_present: bool,
    approved: Vec<String>,
    site: Option<String>,
    last_push_at: Option<String>,
    last_error: Option<String>,
}

pub struct ContextSnapshot {
    file: PathBuf,
    saved: Mutex<Saved>,
}

impl ContextSnapshot {
    fn new(dir: PathBuf) -> Result<Self, Box<dyn std::error::Error>> {
        std::fs::create_dir_all(&dir)?;
        let file = dir.join("context-snapshot.json");
        let mut saved: Saved = std::fs::read_to_string(&file)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        saved.approved.retain(|c| CATEGORIES.contains(&c.as_str()));
        Ok(Self {
            file,
            saved: Mutex::new(saved),
        })
    }

    fn status(&self, site: Option<String>) -> SnapshotStatus {
        let s = self.saved.lock().unwrap();
        SnapshotStatus {
            key_present: secrets::read_bridge_device_key().is_some(),
            approved: s.approved.clone(),
            site,
            last_push_at: s.last_push_at.clone(),
            last_error: s.last_error.clone(),
        }
    }

    fn update(&self, f: impl FnOnce(&mut Saved)) {
        let mut s = self.saved.lock().unwrap();
        f(&mut s);
        if let Ok(json) = serde_json::to_string_pretty(&*s) {
            std::fs::write(&self.file, json).ok();
        }
    }
}

pub fn setup(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    app.manage(ContextSnapshot::new(
        app.path().app_data_dir()?.join("bridge"),
    )?);
    Ok(())
}

/// Device keys the site makes: `atlas_dev_` and 20-100 URL-safe characters.
pub fn valid_key(key: &str) -> bool {
    key.strip_prefix("atlas_dev_").is_some_and(|rest| {
        (20..=100).contains(&rest.len())
            && rest
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    })
}

/// Only approved, known categories leave the Mac.
pub fn approved_only(
    categories: serde_json::Map<String, serde_json::Value>,
    approved: &[String],
) -> serde_json::Map<String, serde_json::Value> {
    categories
        .into_iter()
        .filter(|(k, _)| CATEGORIES.contains(&k.as_str()) && approved.iter().any(|a| a == k))
        .collect()
}

#[tauri::command]
pub fn context_snapshot_status(
    snap: tauri::State<'_, ContextSnapshot>,
    sync: tauri::State<'_, UsageSync>,
) -> SnapshotStatus {
    snap.status(sync.url())
}

/// Saves the device key the site showed once. Touch ID first.
#[tauri::command]
pub fn context_snapshot_set_key(
    key: String,
    snap: tauri::State<'_, ContextSnapshot>,
    sync: tauri::State<'_, UsageSync>,
) -> Result<SnapshotStatus, String> {
    let key = key.trim();
    if !valid_key(key) {
        return Err("That isn't a bridge device key (it starts with atlas_dev_).".into());
    }
    secrets::confirm_owner("save the ChatGPT bridge device key")?;
    secrets::set_bridge_device_key(key)?;
    Ok(snap.status(sync.url()))
}

/// Switches one category on (Touch ID) or off (no prompt).
#[tauri::command]
pub fn context_snapshot_approve(
    category: String,
    on: bool,
    snap: tauri::State<'_, ContextSnapshot>,
    sync: tauri::State<'_, UsageSync>,
) -> Result<SnapshotStatus, String> {
    if !CATEGORIES.contains(&category.as_str()) {
        return Err("Unknown category.".into());
    }
    if on {
        secrets::confirm_owner(&format!("share \"{category}\" with the ChatGPT advisor"))?;
    }
    snap.update(|s| {
        s.approved.retain(|c| c != &category);
        if on {
            s.approved.push(category.clone());
        }
    });
    Ok(snap.status(sync.url()))
}

/// Forgets the device key and every approval on this Mac.
#[tauri::command]
pub fn context_snapshot_clear(
    snap: tauri::State<'_, ContextSnapshot>,
    sync: tauri::State<'_, UsageSync>,
) -> Result<SnapshotStatus, String> {
    secrets::clear_bridge_device_key()?;
    snap.update(|s| *s = Saved::default());
    Ok(snap.status(sync.url()))
}

/// Sends the approved categories. Does nothing until a site address and device key are set.
#[tauri::command]
pub async fn context_snapshot_push(
    categories: serde_json::Map<String, serde_json::Value>,
    snap: tauri::State<'_, ContextSnapshot>,
    sync: tauri::State<'_, UsageSync>,
) -> Result<SnapshotStatus, String> {
    let (Some(url), Some(key)) = (sync.url(), secrets::read_bridge_device_key()) else {
        return Ok(snap.status(sync.url()));
    };
    let approved = snap.saved.lock().unwrap().approved.clone();
    let kept = approved_only(categories, &approved);
    if kept.is_empty() {
        return Ok(snap.status(Some(url)));
    }
    let body =
        serde_json::json!({ "capturedAt": chrono::Utc::now().to_rfc3339(), "categories": kept });
    if body.to_string().len() > MAX_BYTES {
        return Err(format!("The snapshot is over {MAX_BYTES} bytes."));
    }
    let res = sync
        .http()
        .post(format!("{url}{HOOK_PATH}"))
        .bearer_auth(key)
        .json(&body)
        .send()
        .await;
    let outcome = match res {
        Ok(r) if r.status().is_success() => Ok(()),
        Ok(r) => Err(match r.status().as_u16() {
            401 => {
                "The site didn't accept this Mac's device key (revoked or replaced).".to_string()
            }
            code => format!("The site refused the snapshot ({code})."),
        }),
        Err(e) => Err(format!("Couldn't reach the site: {e}")),
    };
    match &outcome {
        Ok(()) => snap.update(|s| {
            s.last_push_at = Some(chrono::Utc::now().to_rfc3339());
            s.last_error = None;
        }),
        Err(e) => snap.update(|s| s.last_error = Some(e.clone())),
    }
    outcome.map(|_| snap.status(Some(url)))
}

#[cfg(test)]
mod tests {
    use super::{approved_only, valid_key};

    #[test]
    fn device_keys_have_the_site_shape() {
        assert!(valid_key("atlas_dev_abcdefghijklmnopqrstuvwxyz012345"));
        assert!(!valid_key("abcdefghijklmnopqrstuvwxyz012345"));
        assert!(!valid_key("atlas_dev_short"));
        assert!(!valid_key("atlas_dev_has space in it padding padding"));
    }

    #[test]
    fn only_approved_known_categories_leave_the_mac() {
        let cats = serde_json::json!({ "app_build": {"version": "1"}, "workday": {"openApprovals": 1}, "localStorage": {"x": 1} });
        let kept = approved_only(
            cats.as_object().unwrap().clone(),
            &["app_build".into(), "localStorage".into()],
        );
        assert_eq!(kept.keys().collect::<Vec<_>>(), vec!["app_build"]);
    }
}
