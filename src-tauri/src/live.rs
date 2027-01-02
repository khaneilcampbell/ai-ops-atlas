//! Live updates. The hosted site collects GitHub webhook events and the app's own agent runs
//! (server/live.ts); the app reads that feed every few seconds while its window is visible, and
//! tells the site when one of its own agents' runs changes, so the website sees it too. Both use
//! the website sync URL and key, so live updates are off until website sync is set up. Only the
//! feed's compact summaries come back; nothing here can change a repository.

use crate::secrets;
use crate::usage_sync::UsageSync;

pub const FEED_PATH: &str = "/api/hooks/feed";
pub const PUBLISH_PATH: &str = "/api/hooks/atlas";
pub const REPORTS_PATH: &str = "/api/hooks/reports";
pub const INQUIRIES_PATH: &str = "/api/hooks/inquiries";
pub const AGENT_USAGE_PATH: &str = "/api/hooks/usage";
pub const INQUIRY_REPLY_PATH: &str = "/api/hooks/inquiries/reply";
pub const PROPERTIES_PATH: &str = "/api/hooks/properties";
pub const N8N_PATH: &str = "/api/hooks/n8n";
pub const REGISTRY_REFRESH_PATH: &str = "/api/hooks/registry-refresh";
pub const SECURITY_PATH: &str = "/api/hooks/security";
pub const HEALTH_PATH: &str = "/api/hooks/health";
pub const DATA_OVERVIEW_PATH: &str = "/api/hooks/data-overview";
pub const APP_READ_PATH: &str = "/api/hooks/app";
pub const N8N_STEPS_PATH: &str = "/api/hooks/n8n-steps";
pub const N8N_SALES_PATH: &str = "/api/hooks/n8n-sales";
pub const N8N_START_PATH: &str = "/api/hooks/n8n-start";
pub const REGISTRY_SHEET_PATH: &str = "/api/hooks/registry-sheet";
/// The websites the site checks (src/properties/registry.ts PROPERTIES); the site refuses others too.
const PROPERTY_DOMAINS: &[&str] = &["benjaire.com", "khaneilcampbell.com"];
/// Agents whose full reports the site stores (src/reports/model.ts REPORT_AGENTS).
const REPORT_AGENTS: &[&str] = &["github-opportunity-scout", "benjaire-product-lab"];
const MAX_EVENTS: usize = 50;

pub(crate) async fn refused(r: reqwest::Response, path: &str) -> String {
    let code = r.status().as_u16();
    let msg = r
        .json::<serde_json::Value>()
        .await
        .ok()
        .and_then(|v| v.get("message").and_then(|m| m.as_str()).map(str::to_owned));
    match (code, msg) {
        (_, Some(m)) => format!("The site refused live updates ({code}): {m}"),
        (403 | 302, None) => {
            format!("The site's login blocked live updates. Add the Access bypass for {path}.")
        }
        (404, None) => {
            "The site doesn't have live updates yet. Update the site, then try again.".into()
        }
        _ => format!("The site refused live updates ({code})."),
    }
}

/// New events after `after`, or `None` when website sync isn't set up.
#[tauri::command]
pub async fn live_feed(
    after: Option<i64>,
    sync: tauri::State<'_, UsageSync>,
) -> Result<Option<serde_json::Value>, String> {
    // The URL is an https origin (usage_sync::normalize_url); the key only goes in the header.
    let (Some(url), Some(key)) = (sync.url(), secrets::read_usage_sync_key()) else {
        return Ok(None);
    };
    let mut req = sync
        .http()
        .get(format!("{url}{FEED_PATH}"))
        .bearer_auth(key);
    if let Some(a) = after {
        req = req.query(&[("after", a)]);
    }
    match req.send().await {
        Ok(r) if r.status().is_success() => r
            .json::<serde_json::Value>()
            .await
            .map(Some)
            .map_err(|e| format!("The site's live feed wasn't readable: {e}")),
        Ok(r) => Err(refused(r, "/api/hooks/*").await),
        Err(e) => Err(format!("Couldn't reach the site: {e}")),
    }
}

/// The newest full reports of one agent, or `None` when website sync isn't set up.
#[tauri::command]
pub async fn live_reports(
    agent: String,
    sync: tauri::State<'_, UsageSync>,
) -> Result<Option<serde_json::Value>, String> {
    if !REPORT_AGENTS.contains(&agent.as_str()) {
        return Err("Unknown agent.".into());
    }
    // The URL is an https origin (usage_sync::normalize_url); the key only goes in the header.
    let (Some(url), Some(key)) = (sync.url(), secrets::read_usage_sync_key()) else {
        return Ok(None);
    };
    match sync
        .http()
        .get(format!("{url}{REPORTS_PATH}"))
        .bearer_auth(key)
        .query(&[("agent", agent.as_str())])
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r
            .json::<serde_json::Value>()
            .await
            .map(Some)
            .map_err(|e| format!("The site's reports weren't readable: {e}")),
        Ok(r) => Err(refused(r, "/api/hooks/*").await),
        Err(e) => Err(format!("Couldn't reach the site: {e}")),
    }
}

/// The newest website inquiries (Inquiry to Client), or `None` when website sync isn't set up.
#[tauri::command]
pub async fn live_inquiries(
    sync: tauri::State<'_, UsageSync>,
) -> Result<Option<serde_json::Value>, String> {
    // Same sync URL and key as the feed; the key only goes in the header.
    let (Some(url), Some(key)) = (sync.url(), secrets::read_usage_sync_key()) else {
        return Ok(None);
    };
    match sync
        .http()
        .get(format!("{url}{INQUIRIES_PATH}"))
        .bearer_auth(key)
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r
            .json::<serde_json::Value>()
            .await
            .map(Some)
            .map_err(|e| format!("The site's inquiries weren't readable: {e}")),
        Ok(r) => Err(refused(r, "/api/hooks/*").await),
        Err(e) => Err(format!("Couldn't reach the site: {e}")),
    }
}

/// Model usage the GitHub-run agents reported (server/agentUsage.ts), or `None` when website sync
/// isn't set up. Numbers only: token counts, model, agent and estimated cost.
#[tauri::command]
pub async fn live_agent_usage(
    sync: tauri::State<'_, UsageSync>,
) -> Result<Option<serde_json::Value>, String> {
    // Same sync URL and key as the feed; the key only goes in the header.
    let (Some(url), Some(key)) = (sync.url(), secrets::read_usage_sync_key()) else {
        return Ok(None);
    };
    match sync
        .http()
        .get(format!("{url}{AGENT_USAGE_PATH}"))
        .bearer_auth(key)
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r
            .json::<serde_json::Value>()
            .await
            .map(Some)
            .map_err(|e| format!("The site's agent usage wasn't readable: {e}")),
        Ok(r) => Err(refused(r, "/api/hooks/*").await),
        Err(e) => Err(format!("Couldn't reach the site: {e}")),
    }
}

/// Site checks for one website dashboard (domain, DNS, certificate, reachability, speed), or `None`
/// when website sync isn't set up. Read-only: the site looks these up from public sources.
#[tauri::command]
pub async fn live_properties(
    domain: String,
    sync: tauri::State<'_, UsageSync>,
) -> Result<Option<serde_json::Value>, String> {
    if !PROPERTY_DOMAINS.contains(&domain.as_str()) {
        return Err("Unknown website.".into());
    }
    // Same sync URL and key as the feed; the key only goes in the header.
    let (Some(url), Some(key)) = (sync.url(), secrets::read_usage_sync_key()) else {
        return Ok(None);
    };
    match sync
        .http()
        .get(format!("{url}{PROPERTIES_PATH}"))
        .bearer_auth(key)
        .query(&[("domain", domain.as_str())])
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r
            .json::<serde_json::Value>()
            .await
            .map(Some)
            .map_err(|e| format!("The site's checks weren't readable: {e}")),
        Ok(r) => Err(refused(r, "/api/hooks/*").await),
        Err(e) => Err(format!("Couldn't reach the site: {e}")),
    }
}

/// Recent n8n workflow runs (server/n8n.ts), or `None` when website sync isn't set up. The n8n
/// API key stays on the site; the app only sends its sync key. Read-only: the site makes GET
/// requests to n8n and returns names, on/off and run status and times.
#[tauri::command]
pub async fn live_n8n(
    sync: tauri::State<'_, UsageSync>,
) -> Result<Option<serde_json::Value>, String> {
    let (Some(url), Some(key)) = (sync.url(), secrets::read_usage_sync_key()) else {
        return Ok(None);
    };
    match sync
        .http()
        .get(format!("{url}{N8N_PATH}"))
        .bearer_auth(key)
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r
            .json::<serde_json::Value>()
            .await
            .map(Some)
            .map_err(|e| format!("The site's n8n runs weren't readable: {e}")),
        Ok(r) => Err(refused(r, "/api/hooks/*").await),
        Err(e) => Err(format!("Couldn't reach the site: {e}")),
    }
}

/// Refresh registry sheet (server/registryRefresh.ts): the site runs the n8n Agent Registry workflow
/// and answers when it finishes, or `None` when website sync isn't set up. The webhook URL stays on
/// the site; the app only sends its sync key. The site allows one run per minute and explains a
/// refusal in its JSON answer, which is passed back to the page as is.
#[tauri::command]
pub async fn registry_refresh(
    sync: tauri::State<'_, UsageSync>,
) -> Result<Option<serde_json::Value>, String> {
    let (Some(url), Some(key)) = (sync.url(), secrets::read_usage_sync_key()) else {
        return Ok(None);
    };
    let sent = sync
        .http()
        .post(format!("{url}{REGISTRY_REFRESH_PATH}"))
        .bearer_auth(key)
        .json(&serde_json::json!({}))
        .timeout(std::time::Duration::from_secs(100))
        .send()
        .await;
    match sent {
        Ok(r) => {
            let code = r.status().as_u16();
            match r.json::<serde_json::Value>().await {
                Ok(v) if v.get("state").is_some() => Ok(Some(v)),
                _ if code == 404 => Err("The site doesn't have the registry refresh yet. Update the site, then try again.".into()),
                _ => Err(format!("The site answered {code}.")),
            }
        }
        Err(e) if e.is_timeout() => Err("The site didn't answer within 100 s. The run may still finish; check the sheet in a minute.".into()),
        Err(e) => Err(format!("Couldn't reach the site: {e}")),
    }
}

/// Repositories the page may ask about: `owner/name` with GitHub's name characters, at most 20.
fn security_repos(repos: &[String]) -> Option<String> {
    let ok = |r: &String| {
        let mut parts = r.split('/');
        let name_ok = |p: &str| {
            !p.is_empty()
                && p != "."
                && p != ".."
                && p.chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.')
        };
        matches!((parts.next(), parts.next(), parts.next()), (Some(o), Some(n), None) if name_ok(o) && name_ok(n))
    };
    let picked: Vec<&str> = repos
        .iter()
        .filter(|r| ok(r))
        .take(20)
        .map(String::as_str)
        .collect();
    (!picked.is_empty()).then(|| picked.join(","))
}

/// Open GitHub security alert counts per repository (server/security.ts), or `None` when website
/// sync isn't set up. The site reads GitHub with its own token; the app only sends its sync key and
/// the repository names. Read-only: counts and severities come back, never alert text.
#[tauri::command]
pub async fn live_security(
    sync: tauri::State<'_, UsageSync>,
    repos: Vec<String>,
) -> Result<Option<serde_json::Value>, String> {
    let Some(list) = security_repos(&repos) else {
        return Err("No repositories to check.".into());
    };
    let (Some(url), Some(key)) = (sync.url(), secrets::read_usage_sync_key()) else {
        return Ok(None);
    };
    match sync
        .http()
        .get(format!("{url}{SECURITY_PATH}"))
        .query(&[("repos", list)])
        .bearer_auth(key)
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r
            .json::<serde_json::Value>()
            .await
            .map(Some)
            .map_err(|e| format!("The site's security alerts weren't readable: {e}")),
        Ok(r) => Err(refused(r, "/api/hooks/*").await),
        Err(e) => Err(format!("Couldn't reach the site: {e}")),
    }
}

/// The site's production health report (server/health.ts), or `None` when website sync isn't set up.
/// Read-only: states and which credentials are set come back, never a credential's value.
#[tauri::command]
pub async fn live_health(
    sync: tauri::State<'_, UsageSync>,
) -> Result<Option<serde_json::Value>, String> {
    let (Some(url), Some(key)) = (sync.url(), secrets::read_usage_sync_key()) else {
        return Ok(None);
    };
    match sync
        .http()
        .get(format!("{url}{HEALTH_PATH}"))
        .bearer_auth(key)
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r
            .json::<serde_json::Value>()
            .await
            .map(Some)
            .map_err(|e| format!("The site's health report wasn't readable: {e}")),
        Ok(r) => Err(refused(r, "/api/hooks/*").await),
        Err(e) => Err(format!("Couldn't reach the site: {e}")),
    }
}

/// The Task Center's Atlas database overview (server/data/api.ts forApp), or `None` when website
/// sync isn't set up. The site reads the database through its own Hyperdrive binding; the app only
/// sends its sync key, so no database password or key is ever in the app. Read-only: the site's
/// route can only answer the overview.
#[tauri::command]
pub async fn live_data_overview(
    sync: tauri::State<'_, UsageSync>,
) -> Result<Option<serde_json::Value>, String> {
    let (Some(url), Some(key)) = (sync.url(), secrets::read_usage_sync_key()) else {
        return Ok(None);
    };
    match sync
        .http()
        .get(format!("{url}{DATA_OVERVIEW_PATH}"))
        .bearer_auth(key)
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r
            .json::<serde_json::Value>()
            .await
            .map(Some)
            .map_err(|e| format!("The site's database overview wasn't readable: {e}")),
        Ok(r) => Err(refused(r, "/api/hooks/*").await),
        Err(e) => Err(format!("Couldn't reach the site: {e}")),
    }
}

/// A lowercase UUID as the site writes them (8-4-4-4-12 hex).
fn is_uuid(s: &str) -> bool {
    let groups: Vec<&str> = s.split('-').collect();
    groups.len() == 5
        && groups
            .iter()
            .zip([8, 4, 4, 4, 12])
            .all(|(g, n)| g.len() == n && g.chars().all(|c| c.is_ascii_hexdigit()))
}

const GOAL_ACTIONS: &[&str] = &["pause", "resume", "cancel"];

const MISSION_ACTIONS: &[&str] = &[
    "start",
    "pause",
    "resume",
    "cancel",
    "accept",
    "close-partial",
    "advance",
    // "Free AI only for this mission" (ATLAS-CTRL-001 Phase 4): holds paid AI steps; Touch ID like the rest.
    "free-ai-only",
];

/// The site path for one of the app's fixed owner reads (server/data/api.ts APP_READS,
/// server/missions/api.ts appMissionRoute and server/executive/api.ts appExecutiveRoute), or `None`
/// for anything else, so the app can't ask for more.
pub fn app_read_path(kind: &str) -> Option<String> {
    // Only Ask Memory (its question) and revenue (its date range) take a query, with fixed keys.
    if let Some((base, query)) = kind.split_once('?') {
        let keys: &[&str] = match base {
            "memory/ask" => &["q"],
            "memory/search" => &["q", "limit"],
            // One agent's AI settings (ATLAS-CTRL-001): the agent id only.
            "agents/config" => &["agent"],
            // Fix with Claude's direct starts for one item (ATLAS-CLAUDE-001): its 8-hex marker only.
            "engineering/requests" => &["marker"],
            "revenue" => &["since", "until"],
            _ => return None,
        };
        return safe_query(query, keys).then(|| format!("{APP_READ_PATH}/{base}?{query}"));
    }
    match kind {
        "health" | "memory" | "missions" | "executive" | "memory/center" | "memory/learning"
        | "memory/ask" | "memory/search" | "memory/intake" | "revenue" | "missions/learning"
        | "missions/decisions" | "ops/control" | "ops/autonomy" | "runtime" | "limits" => {
            Some(format!("{APP_READ_PATH}/{kind}"))
        }
        // The workforce scorecard (read only): the same derived record the web page reads.
        "missions/accountability/workforce" => Some(format!("{APP_READ_PATH}/{kind}")),
        // The daily executive brief (read only), for Today's briefing (ATLAS-UX-005A).
        "missions/brief" => Some(format!("{APP_READ_PATH}/{kind}")),
        "engineering" => Some(format!("{APP_READ_PATH}/executive/engineering")),
        _ => {
            if let Some(agent) = kind.strip_prefix("memory/agents/") {
                return is_agent_id(agent)
                    .then(|| format!("{APP_READ_PATH}/memory/agents/{agent}"));
            }
            if let Some(id) = kind.strip_prefix("missions/decisions/") {
                return is_uuid(id).then(|| format!("{APP_READ_PATH}/missions/decisions/{id}"));
            }
            let id = kind.strip_prefix("missions/")?;
            // One mission's receipt (read only): the same derived record the web page reads.
            if let Some(id) = id.strip_suffix("/receipt") {
                return is_uuid(id).then(|| format!("{APP_READ_PATH}/missions/{id}/receipt"));
            }
            is_uuid(id).then(|| format!("{APP_READ_PATH}/missions/{id}"))
        }
    }
}

/// A Library output id as the site writes them: `out_` and 20 lowercase hex digits.
fn is_output_id(s: &str) -> bool {
    s.strip_prefix("out_").is_some_and(|h| {
        h.len() == 20
            && h.chars()
                .all(|c| c.is_ascii_digit() || matches!(c, 'a'..='f'))
    })
}

/// A version number: 1 to 9999, no sign or leading zero.
fn is_version(s: &str) -> bool {
    (1..=4).contains(&s.len()) && !s.starts_with('0') && s.chars().all(|c| c.is_ascii_digit())
}

/// A goal or objective code as the site checks it: 2-4 capital letters, a dash, 3 digits (LS-001, BJR-003).
fn is_goal_code(s: &str) -> bool {
    let Some((letters, digits)) = s.split_once('-') else {
        return false;
    };
    (2..=4).contains(&letters.len())
        && letters.chars().all(|c| c.is_ascii_uppercase())
        && digits.len() == 3
        && digits.chars().all(|c| c.is_ascii_digit())
}

/// A decision action key as the site checks it: a lowercase letter, then 1-39 letters, digits or dashes.
fn is_action_key(s: &str) -> bool {
    (2..=40).contains(&s.len())
        && s.starts_with(|c: char| c.is_ascii_lowercase())
        && s.chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

/// A catalog agent id: lowercase letters, digits and dashes, as server/data/api.ts appReadRoute checks.
fn is_agent_id(s: &str) -> bool {
    (1..=80).contains(&s.len())
        && !s.starts_with('-')
        && s.chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

/// `k=v&k=v` with each key from `keys` at most once and each value already percent-encoded
/// (unreserved characters and `%` only), so nothing can add a path, a fragment or another key.
fn safe_query(q: &str, keys: &[&str]) -> bool {
    let mut seen: Vec<&str> = Vec::new();
    !q.is_empty()
        && q.len() <= 600
        && q.split('&').all(|pair| {
            let Some((k, v)) = pair.split_once('=') else {
                return false;
            };
            let fresh = keys.contains(&k) && !seen.contains(&k);
            seen.push(k);
            fresh
                && !v.is_empty()
                && v.chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '%' | '-' | '.' | '_' | '~'))
        })
}

/// The site path for one of the app's fixed owner actions, and whether it needs Touch ID first, or
/// `None` for anything else. Mirrors server/missions/api.ts appMissionRoute (POST),
/// server/executive/api.ts appExecutiveRoute (POST), /api/hooks/app/approvals/<id>/decision and
/// /api/hooks/app/memory/<id>/review. Advancing a mission or goal, the reconciliation passes and
/// checking sent decision actions on GitHub decide nothing (they only pick up what was already
/// approved), so they skip the Touch ID prompt.
pub fn app_action_path(path: &str) -> Option<(String, bool)> {
    let parts: Vec<&str> = path.split('/').collect();
    let confirm = match parts.as_slice() {
        ["missions"] => true,
        ["missions", "tick"] => false,
        // Ask Atlas's Claude reading of a request: plans, sends and changes nothing (spend is capped by the gateway).
        ["missions", "understand"] => false,
        // Learning Library (ATLAS-LEARN-001): one chunk of a book Khaneil chose to study, after he confirmed
        // the plan's cost in the app. Stores nothing; the site caps each book at $0.10 and the gateway caps the call.
        ["learning", "study"] => false,
        ["missions", id, "advance"] if is_uuid(id) => false,
        ["missions", id, action] if is_uuid(id) && MISSION_ACTIONS.contains(action) => true,
        ["missions", id, "tasks", task, "retry"] if is_uuid(id) && is_uuid(task) => true,
        ["approvals", id, "decision"] if is_uuid(id) => true,
        ["memory"] => true,
        ["memory", id, "review"] if is_uuid(id) => true,
        ["memory", "intake"] => true,
        ["memory", "intake", id, "decide" | "access" | "revoke"] if is_uuid(id) => true,
        ["strategy", code, "confirm" | "wording" | "status" | "measurements"]
            if is_goal_code(code) =>
        {
            true
        }
        ["strategy", "decisions"] => true,
        // A new Compass objective; the site gives it the next code and names no agent as its owner.
        ["strategy", "objectives"] => true,
        ["strategy", "decisions", id, "outcome"] if is_uuid(id) => true,
        ["objectives", code, "activate"] if is_goal_code(code) => true,
        ["ops", "control" | "autonomy"] => true,
        // An agent's AI setting (ATLAS-CTRL-001): checking a change saves nothing; saving or rolling back is confirmed.
        ["agents", "config", "validate"] => false,
        ["agents", "config"] => true,
        // Fix with Claude "Approve and start" (ATLAS-CLAUDE-001): starting a Claude Code session, or cancelling
        // the request, is Khaneil's decision. The site checks the repository list, the daily cap and duplicates again.
        ["engineering", "requests"] => true,
        ["library", id, "category" | "archive"] if is_output_id(id) => true,
        ["library", id, "versions", n, "retry" | "restore"]
            if is_output_id(id) && is_version(n) =>
        {
            true
        }
        ["missions", "decisions", "verify"] => false,
        ["missions", "decisions", id, "decide"] if is_uuid(id) => true,
        ["missions", "decisions", id, "actions", key, "send"]
            if is_uuid(id) && is_action_key(key) =>
        {
            true
        }
        ["executive", "goals"] => true,
        ["executive", "tick"] => false,
        ["executive", "goals", id, "advance"] if is_uuid(id) => false,
        ["executive", "goals", id, action] if is_uuid(id) && GOAL_ACTIONS.contains(action) => true,
        _ => return None,
    };
    Some((format!("{APP_READ_PATH}/{path}"), confirm))
}

/// Intel > System Health's owner reads: database health, live memory counts per agent, or the
/// missions overview. `None` when website sync isn't set up. Same sync key and same read-only rule
/// as the data overview: each path only answers one GET, and the app sends no database secret.
#[tauri::command]
pub async fn live_owner_read(
    kind: String,
    sync: tauri::State<'_, UsageSync>,
) -> Result<Option<serde_json::Value>, String> {
    let Some(path) = app_read_path(&kind) else {
        return Err(format!("Atlas has no app read called {kind:?}."));
    };
    let (Some(url), Some(key)) = (sync.url(), secrets::read_usage_sync_key()) else {
        return Ok(None);
    };
    match sync
        .http()
        .get(format!("{url}{path}"))
        .bearer_auth(key)
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r
            .json::<serde_json::Value>()
            .await
            .map(Some)
            .map_err(|e| format!("The site's answer wasn't readable: {e}")),
        Ok(r) => Err(refused(r, "/api/hooks/*").await),
        Err(e) => Err(format!("Couldn't reach the site: {e}")),
    }
}

/// Khaneil's mission actions and approval decisions from the Mac app: Touch ID (or the Mac's
/// password) first for anything that decides something, then the site's owner route with the sync
/// key. Only `app_action_path`'s list; the site checks it again and runs the same engine checks,
/// caps and emergency stop as the web page. Answers `{ status, body }`, or `None` when website sync
/// isn't set up.
#[tauri::command]
pub async fn live_owner_act(
    path: String,
    body: serde_json::Value,
    reason: String,
    idempotency_key: Option<String>,
    sync: tauri::State<'_, UsageSync>,
) -> Result<Option<serde_json::Value>, String> {
    let Some((site_path, confirm)) = app_action_path(&path) else {
        return Err("Atlas can't do that from the Mac app.".into());
    };
    if !body.is_object() {
        return Err("Bad request.".into());
    }
    let (Some(url), Some(key)) = (sync.url(), secrets::read_usage_sync_key()) else {
        return Ok(None);
    };
    if confirm {
        let reason: String = reason
            .chars()
            .filter(|c| !c.is_control())
            .take(120)
            .collect();
        let confirmed =
            tauri::async_runtime::spawn_blocking(move || secrets::confirm_owner(&reason))
                .await
                .map_err(|e| e.to_string())?;
        if let Err(e) = confirmed {
            return Err(format!(
                "Touch ID didn't confirm it, so nothing was sent ({e})."
            ));
        }
    }
    let mut req = sync
        .http()
        .post(format!("{url}{site_path}"))
        .bearer_auth(key)
        .json(&body);
    if let Some(k) = idempotency_key.filter(|k| {
        (8..=128).contains(&k.len())
            && k.chars()
                .all(|c| c.is_ascii_alphanumeric() || "._:-".contains(c))
    }) {
        req = req.header("idempotency-key", k);
    }
    match req.send().await {
        Ok(r) => {
            let code = r.status().as_u16();
            if code == 302 || (code == 403 && r.headers().get("cf-access-domain").is_some()) {
                return Err(
                    "The site's login blocked it. Add the Access bypass for /api/hooks/*.".into(),
                );
            }
            let body = r
                .json::<serde_json::Value>()
                .await
                .unwrap_or(serde_json::Value::Null);
            Ok(Some(serde_json::json!({ "status": code, "body": body })))
        }
        Err(e) => Err(format!("Couldn't reach the site: {e}")),
    }
}

/// Agents > Sheet: the site's newest copy of the Atlas Agent Registry Google Sheet
/// (server/registrySheet.ts), or `None` when website sync isn't set up. Read-only: n8n posts the
/// copy to the site; the app only reads it with its sync key and never talks to Google.
#[tauri::command]
pub async fn live_registry_sheet(
    sync: tauri::State<'_, UsageSync>,
) -> Result<Option<serde_json::Value>, String> {
    let (Some(url), Some(key)) = (sync.url(), secrets::read_usage_sync_key()) else {
        return Ok(None);
    };
    match sync
        .http()
        .get(format!("{url}{REGISTRY_SHEET_PATH}"))
        .bearer_auth(key)
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r
            .json::<serde_json::Value>()
            .await
            .map(Some)
            .map_err(|e| format!("The site's sheet copy wasn't readable: {e}")),
        Ok(r) => Err(refused(r, "/api/hooks/*").await),
        Err(e) => Err(format!("Couldn't reach the site: {e}")),
    }
}

/// Sends one reviewed reply to a website inquiry as the designed Benjaire email (the site looks the
/// address up from the stored inquiry and copies Khaneil). Only runs when Khaneil presses Send in Atlas.
#[tauri::command]
pub async fn live_inquiry_reply(
    id: String,
    key: String,
    subject: String,
    body: String,
    sync: tauri::State<'_, UsageSync>,
) -> Result<serde_json::Value, String> {
    let (Some(url), Some(token)) = (sync.url(), secrets::read_usage_sync_key()) else {
        return Err("Website sync isn't set up on this Mac (Settings → Website sync).".into());
    };
    let payload = serde_json::json!({ "id": id, "key": key, "subject": subject, "body": body });
    match sync
        .http()
        .post(format!("{url}{INQUIRY_REPLY_PATH}"))
        .bearer_auth(token)
        .json(&payload)
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r
            .json::<serde_json::Value>()
            .await
            .map_err(|e| format!("The site's answer wasn't readable: {e}")),
        Ok(r) => Err(refused(r, "/api/hooks/*").await),
        Err(e) => Err(format!("Couldn't reach the site: {e}")),
    }
}

/// Tells the site about runs of the app's own agents. Does nothing until website sync is set up.
#[tauri::command]
pub async fn live_publish(
    events: Vec<serde_json::Value>,
    sync: tauri::State<'_, UsageSync>,
) -> Result<(), String> {
    // The URL is an https origin (usage_sync::normalize_url); the key only goes in the header.
    let (Some(url), Some(key)) = (sync.url(), secrets::read_usage_sync_key()) else {
        return Ok(());
    };
    if events.is_empty() {
        return Ok(());
    }
    if events.len() > MAX_EVENTS {
        return Err(format!("At most {MAX_EVENTS} events at a time."));
    }
    match sync
        .http()
        .post(format!("{url}{PUBLISH_PATH}"))
        .bearer_auth(key)
        .json(&serde_json::json!({ "events": events }))
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => Ok(()),
        Ok(r) => Err(refused(r, "/api/hooks/*").await),
        Err(e) => Err(format!("Couldn't reach the site: {e}")),
    }
}

/// Step reports from the n8n bridge (server/n8nBridge.ts) after a cursor, whether the bridge is
/// set up (`status`), or one step's send record and reports (`idem`, its idempotency key). `None`
/// when website sync isn't set up. Read-only.
#[tauri::command]
pub async fn live_n8n_steps(
    since: u64,
    status: bool,
    idem: Option<String>,
    sync: tauri::State<'_, UsageSync>,
) -> Result<Option<serde_json::Value>, String> {
    let (Some(url), Some(key)) = (sync.url(), secrets::read_usage_sync_key()) else {
        return Ok(None);
    };
    let query = steps_query(since, status, idem.as_deref())?;
    match sync
        .http()
        .get(format!("{url}{N8N_STEPS_PATH}?{query}"))
        .bearer_auth(key)
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r
            .json::<serde_json::Value>()
            .await
            .map(Some)
            .map_err(|e| format!("The site's step reports weren't readable: {e}")),
        Ok(r) => Err(refused(r, "/api/hooks/*").await),
        Err(e) => Err(format!("Couldn't reach the site: {e}")),
    }
}

/// The query for `live_n8n_steps`. An idempotency key is checked here as well as on the site, so
/// nothing but `[A-Za-z0-9_:-]` ever reaches the URL.
fn steps_query(since: u64, status: bool, idem: Option<&str>) -> Result<String, String> {
    if status {
        return Ok("status=1".to_string());
    }
    match idem {
        Some(k) => {
            let ok = (3..=120).contains(&k.len())
                && k.chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == ':' || c == '-');
            if ok {
                Ok(format!("idem={k}"))
            } else {
                Err("Bad idempotency key.".into())
            }
        }
        None => Ok(format!("since={since}")),
    }
}

/// Asks the site to send one research or planning step to the n8n step runner. The site checks
/// the allow-list, the daily limit and the idempotency key, and holds the n8n token; the app only
/// sends its sync key and the step's envelope. The site's JSON answer (accepted, refused or
/// unknown) is passed back as is, including on a refusal.
#[tauri::command]
pub async fn live_n8n_step_send(
    envelope: serde_json::Value,
    sync: tauri::State<'_, UsageSync>,
) -> Result<Option<serde_json::Value>, String> {
    let (Some(url), Some(key)) = (sync.url(), secrets::read_usage_sync_key()) else {
        return Ok(None);
    };
    if !envelope.is_object() {
        return Err("The step must be an envelope object.".into());
    }
    match sync
        .http()
        .post(format!("{url}{N8N_STEPS_PATH}"))
        .bearer_auth(key)
        .json(&envelope)
        .send()
        .await
    {
        Ok(r) => {
            let code = r.status().as_u16();
            match r.json::<serde_json::Value>().await {
                Ok(v) if v.get("state").is_some() => Ok(Some(v)),
                _ if code == 403 || code == 302 => Err(
                    "The site's login blocked the step. Add the Access bypass for /api/hooks/*."
                        .into(),
                ),
                _ => Err(format!("The site answered {code} without a result.")),
            }
        }
        Err(e) => Err(format!("Couldn't reach the site: {e}")),
    }
}

/// Whether the site can start allow-listed n8n workflows (it holds the signing secret). `None`
/// when website sync isn't set up.
#[tauri::command]
pub async fn live_n8n_start_status(
    sync: tauri::State<'_, UsageSync>,
) -> Result<Option<serde_json::Value>, String> {
    let (Some(url), Some(key)) = (sync.url(), secrets::read_usage_sync_key()) else {
        return Ok(None);
    };
    match sync
        .http()
        .get(format!("{url}{N8N_START_PATH}?status=1"))
        .bearer_auth(key)
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r
            .json::<serde_json::Value>()
            .await
            .map(Some)
            .map_err(|e| format!("The site's answer wasn't readable: {e}")),
        Ok(r) => Err(refused(r, "/api/hooks/*").await),
        Err(e) => Err(format!("Couldn't reach the site: {e}")),
    }
}

/// The start request's workflow key, or why it's refused. Checked here so only a plain key and a
/// short plain name reach the Touch ID prompt; the site checks the allow-list and the input.
fn start_key(request: &serde_json::Value, name: &str) -> Result<String, String> {
    let key = request
        .get("workflow")
        .and_then(|v| v.as_str())
        .unwrap_or_default();
    let key_ok = (3..=40).contains(&key.len())
        && key.starts_with(|c: char| c.is_ascii_lowercase())
        && key
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
    if !request.is_object() || !key_ok {
        return Err("Not a workflow Atlas can start.".into());
    }
    if name.is_empty() || name.chars().count() > 80 || name.chars().any(|c| c.is_control()) {
        return Err("Bad workflow name.".into());
    }
    Ok(key.to_string())
}

/// Starts one allow-listed n8n workflow: Touch ID (or the Mac's password) first, then the site,
/// which checks the allow-list, the input schema, the caps and the idempotency key, signs the
/// request and calls n8n. The app never holds the signing secret. The site's JSON answer
/// (accepted, refused or unknown) is passed back as is.
#[tauri::command]
pub async fn live_n8n_start(
    request: serde_json::Value,
    name: String,
    sync: tauri::State<'_, UsageSync>,
) -> Result<Option<serde_json::Value>, String> {
    let (Some(url), Some(key)) = (sync.url(), secrets::read_usage_sync_key()) else {
        return Ok(None);
    };
    start_key(&request, &name)?;
    let reason = format!("start {name} in n8n");
    let confirmed = tauri::async_runtime::spawn_blocking(move || secrets::confirm_owner(&reason))
        .await
        .map_err(|e| e.to_string())?;
    if let Err(e) = confirmed {
        return Ok(Some(serde_json::json!({
            "state": "refused",
            "error": format!("Touch ID didn't confirm it, so nothing was sent ({e})."),
        })));
    }
    match sync
        .http()
        .post(format!("{url}{N8N_START_PATH}"))
        .bearer_auth(key)
        .json(&request)
        .send()
        .await
    {
        Ok(r) => {
            let code = r.status().as_u16();
            match r.json::<serde_json::Value>().await {
                Ok(v) if v.get("state").is_some() => Ok(Some(v)),
                _ if code == 403 || code == 302 => Err(
                    "The site's login blocked the start. Add the Access bypass for /api/hooks/*."
                        .into(),
                ),
                _ => Err(format!("The site answered {code} without a result.")),
            }
        }
        Err(e) => Err(format!("Couldn't reach the site: {e}")),
    }
}

/// Stripe sales in a date range, read by the n8n sales feed through the site (server/stripeSales.ts).
/// The app sends only its sync key and two dates; the site holds the n8n key and checks the answer.
/// Read-only: nothing in Stripe or n8n is changed. `None` when website sync isn't set up.
#[tauri::command]
pub async fn live_stripe_sales(
    since: String,
    until: String,
    sync: tauri::State<'_, UsageSync>,
) -> Result<Option<serde_json::Value>, String> {
    let (Some(url), Some(key)) = (sync.url(), secrets::read_usage_sync_key()) else {
        return Ok(None);
    };
    if since.len() > 40 || until.len() > 40 {
        return Err("Bad date.".into());
    }
    match sync
        .http()
        .post(format!("{url}{N8N_SALES_PATH}"))
        .bearer_auth(key)
        .json(&serde_json::json!({ "since": since, "until": until }))
        .send()
        .await
    {
        Ok(r) => {
            let code = r.status().as_u16();
            match r.json::<serde_json::Value>().await {
                Ok(v) if v.get("state").is_some() => Ok(Some(v)),
                _ if code == 403 || code == 302 => Err(
                    "The site's login blocked the sync. Add the Access bypass for /api/hooks/*."
                        .into(),
                ),
                _ => Err(format!("The site answered {code} without a result.")),
            }
        }
        Err(e) => Err(format!("Couldn't reach the site: {e}")),
    }
}

#[cfg(test)]
mod tests {
    use super::{app_action_path, app_read_path, security_repos, start_key, steps_query};

    const ID: &str = "0b9c8f4e-3d2a-4c1b-9e8f-7a6b5c4d3e2f";

    #[test]
    fn app_actions_are_a_fixed_list() {
        let ok = |p: &str| app_action_path(p).map(|(_, c)| c);
        assert_eq!(ok("missions"), Some(true));
        assert_eq!(ok("missions/tick"), Some(false));
        assert_eq!(ok("missions/understand"), Some(false));
        assert_eq!(ok("missions/understand/x"), None);
        assert_eq!(ok("learning/study"), Some(false));
        assert_eq!(ok("learning/study/x"), None);
        assert_eq!(ok("learning"), None);
        assert_eq!(ok(&format!("missions/{ID}/start")), Some(true));
        assert_eq!(ok(&format!("missions/{ID}/cancel")), Some(true));
        assert_eq!(ok(&format!("missions/{ID}/free-ai-only")), Some(true));
        assert_eq!(ok(&format!("missions/{ID}/advance")), Some(false));
        assert_eq!(ok(&format!("missions/{ID}/tasks/{ID}/retry")), Some(true));
        assert_eq!(ok(&format!("approvals/{ID}/decision")), Some(true));
        assert_eq!(
            app_action_path(&format!("approvals/{ID}/decision")).map(|(p, _)| p),
            Some(format!("/api/hooks/app/approvals/{ID}/decision"))
        );
        assert_eq!(ok(&format!("memory/{ID}/review")), Some(true));
        assert_eq!(ok("missions/decisions/verify"), Some(false));
        for p in [
            "memory".to_string(),
            format!("memory/intake/{ID}/decide"),
            format!("memory/intake/{ID}/revoke"),
            "memory/intake".to_string(),
            "strategy/LS-001/confirm".to_string(),
            "strategy/LSV-012/wording".to_string(),
            "strategy/LS-001/status".to_string(),
            "strategy/LS-001/measurements".to_string(),
            "objectives/BJR-003/activate".to_string(),
            "strategy/decisions".to_string(),
            "strategy/objectives".to_string(),
            format!("strategy/decisions/{ID}/outcome"),
            "ops/control".to_string(),
            "ops/autonomy".to_string(),
            "library/out_0123456789abcdef0123/category".to_string(),
            "library/out_0123456789abcdef0123/archive".to_string(),
            "library/out_0123456789abcdef0123/versions/2/retry".to_string(),
            "library/out_0123456789abcdef0123/versions/12/restore".to_string(),
            "agents/config".to_string(),
            "engineering/requests".to_string(),
        ] {
            assert_eq!(ok(&p), Some(true), "{p}");
        }
        assert_eq!(ok("agents/config/validate"), Some(false));
        assert_eq!(ok("agents/config/save"), None);
        assert_eq!(ok("engineering/requests/start"), None);
        assert_eq!(ok("engineering"), None);
        assert_eq!(ok("agents"), None);
        assert_eq!(ok(&format!("missions/decisions/{ID}/decide")), Some(true));
        assert_eq!(
            ok(&format!("missions/decisions/{ID}/actions/open-pr/send")),
            Some(true)
        );
        assert_eq!(ok("executive/goals"), Some(true));
        assert_eq!(ok("executive/tick"), Some(false));
        assert_eq!(ok(&format!("executive/goals/{ID}/pause")), Some(true));
        assert_eq!(ok(&format!("executive/goals/{ID}/resume")), Some(true));
        assert_eq!(ok(&format!("executive/goals/{ID}/cancel")), Some(true));
        assert_eq!(ok(&format!("executive/goals/{ID}/advance")), Some(false));
        assert_eq!(
            app_action_path(&format!("executive/goals/{ID}/pause")).map(|(p, _)| p),
            Some(format!("/api/hooks/app/executive/goals/{ID}/pause"))
        );
        for bad in [
            "",
            "health",
            "executive",
            "executive/engineering",
            "executive/goals/x/pause",
            &format!("executive/goals/{ID}/delete"),
            &format!("executive/goals/{ID}"),
            "missions/x/start",
            &format!("missions/{ID}/delete"),
            &format!("missions/{ID}/start/../x"),
            &format!("decisions/{ID}/decide"),
            &format!("approvals/{ID}"),
            "../data/records/tasks",
            "memory/x/review",
            &format!("memory/{ID}/delete"),
            &format!("memory/{ID}"),
            "missions/decisions",
            &format!("missions/decisions/{ID}/submit"),
            &format!("missions/decisions/{ID}/revise"),
            "missions/decisions/x/decide",
            &format!("missions/decisions/{ID}/actions/Open/send"),
            &format!("missions/decisions/{ID}/actions/x/send"),
            &format!("missions/decisions/{ID}/actions/open-pr/../send"),
            "memory/prepare",
            "memory/intake/x/decide",
            &format!("memory/intake/{ID}/delete"),
            "strategy/charter",
            "strategy/ls-001/confirm",
            "strategy/LS-1/confirm",
            "strategy/LSXYZ-001/confirm",
            "strategy/LS-001/delete",
            "strategy/decisions/x/outcome",
            "strategy/LS-001/registry",
            "strategy/objectives/LS-012",
            "strategy/objectives/delete",
            "objectives/BJR-003",
            "objectives/BJR-003/archive",
            "ops/other",
            "ops",
            "library/reconcile",
            "library/out_0123456789abcdef0123",
            "library/out_0123456789ABCDEF0123/archive",
            "library/out_0123/archive",
            "library/out_0123456789abcdef0123/versions/0/retry",
            "library/out_0123456789abcdef0123/versions/01/retry",
            "library/out_0123456789abcdef0123/versions/2/file",
            "library/out_0123456789abcdef0123/delete",
        ] {
            assert_eq!(app_action_path(bad), None, "{bad}");
        }
        assert_eq!(
            app_read_path(&format!("missions/{ID}")).as_deref(),
            Some(format!("/api/hooks/app/missions/{ID}").as_str())
        );
        assert_eq!(app_read_path("missions/nope"), None);
        assert_eq!(
            app_read_path(&format!("missions/{ID}/receipt")).as_deref(),
            Some(format!("/api/hooks/app/missions/{ID}/receipt").as_str())
        );
        assert_eq!(app_read_path("missions/nope/receipt"), None);
        assert_eq!(
            app_read_path("missions/accountability/workforce").as_deref(),
            Some("/api/hooks/app/missions/accountability/workforce")
        );
        assert_eq!(app_read_path("missions/accountability/workforce/x"), None);
        assert_eq!(app_read_path("missions/accountability"), None);
        assert_eq!(
            app_read_path("missions/brief").as_deref(),
            Some("/api/hooks/app/missions/brief")
        );
        assert_eq!(app_read_path("missions/brief/x"), None);
        assert_eq!(app_read_path("missions/brief?hours=48"), None);
        assert_eq!(app_read_path(&format!("missions/{ID}/receipt/x")), None);
        assert_eq!(app_read_path(&format!("missions/{ID}/events")), None);
    }

    #[test]
    fn app_reads_are_a_fixed_list() {
        assert_eq!(
            app_read_path("health").as_deref(),
            Some("/api/hooks/app/health")
        );
        assert_eq!(
            app_read_path("memory").as_deref(),
            Some("/api/hooks/app/memory")
        );
        assert_eq!(
            app_read_path("missions").as_deref(),
            Some("/api/hooks/app/missions")
        );
        assert_eq!(
            app_read_path("executive").as_deref(),
            Some("/api/hooks/app/executive")
        );
        assert_eq!(
            app_read_path("engineering").as_deref(),
            Some("/api/hooks/app/executive/engineering")
        );
        for kind in [
            "memory/center",
            "memory/learning",
            "memory/ask",
            "revenue",
            "missions/learning",
            "missions/decisions",
            "memory/agents/atlas-health-monitor",
            "memory/ask?q=what%20do%20tools%20cost",
            "revenue?since=2026-11-18&until=2026-12-19",
            "memory/search?q=pricing&limit=15",
            "agents/config?agent=benjaire-ops-monitor",
            "engineering/requests?marker=1a2b3c4d",
            "memory/intake",
            "ops/control",
            "ops/autonomy",
            "runtime",
            "limits",
        ] {
            assert_eq!(
                app_read_path(kind),
                Some(format!("/api/hooks/app/{kind}")),
                "{kind}"
            );
        }
        assert_eq!(
            app_read_path(&format!("missions/decisions/{ID}")).as_deref(),
            Some(format!("/api/hooks/app/missions/decisions/{ID}").as_str())
        );
        for bad in [
            "executive/overview",
            "executive/../missions",
            "",
            "overview",
            "../data/records",
            "health/../x",
            "memory?x=1",
            "memory/agents/",
            "memory/agents/-x",
            "memory/agents/A",
            "memory/agents/x/../../records",
            "memory/agents/x?y=1",
            "missions/decisions/nope",
            "memory/ask?",
            "memory/ask?q=",
            "memory/ask?q=a&q=b",
            "memory/ask?q=a/../b",
            "memory/ask?q=a#b",
            "memory/ask?x=a",
            "revenue?since=2026-11-18&product=x",
            "revenue?since=a b",
            "missions/learning?x=1",
            "agents/config",
            "agents/config?agent=a&x=1",
            "agents/config?agent=../x",
            "engineering/requests",
            "engineering/requests?marker=1a2b&x=1",
            "engineering/requests?id=1",
        ] {
            assert_eq!(app_read_path(bad), None, "{bad}");
        }
    }

    #[test]
    fn start_key_only_passes_plain_keys_and_names() {
        let req = |w: &str| serde_json::json!({ "workflow": w, "input": {} });
        assert_eq!(
            start_key(&req("career-job"), "Career · Execution Agent").unwrap(),
            "career-job"
        );
        assert!(start_key(&req("Career-Job"), "x").is_err());
        assert!(start_key(&req("a/../b"), "x").is_err());
        assert!(start_key(&req("ab"), "x").is_err());
        assert!(start_key(&serde_json::json!("career-job"), "x").is_err());
        assert!(start_key(&req("career-job"), "").is_err());
        assert!(start_key(&req("career-job"), "line\nbreak").is_err());
        assert!(start_key(&req("career-job"), &"n".repeat(81)).is_err());
    }

    #[test]
    fn steps_query_only_passes_clean_keys() {
        assert_eq!(steps_query(7, true, Some("x")).unwrap(), "status=1");
        assert_eq!(steps_query(7, false, None).unwrap(), "since=7");
        assert_eq!(
            steps_query(0, false, Some("task_abc:2")).unwrap(),
            "idem=task_abc:2"
        );
        assert!(steps_query(0, false, Some("a&since=0")).is_err());
        assert!(steps_query(0, false, Some("ab")).is_err());
    }

    #[test]
    fn security_repos_keeps_only_well_formed_names() {
        let asked = vec![
            "khaneilcampbell/ai-ops-atlas".to_string(),
            "khaneilcampbell/benjaire.com".to_string(),
            "../etc".to_string(),
            "a/b/c".to_string(),
            "owner/..".to_string(),
            "owner/na me".to_string(),
        ];
        assert_eq!(
            security_repos(&asked).as_deref(),
            Some("khaneilcampbell/ai-ops-atlas,khaneilcampbell/benjaire.com")
        );
        assert_eq!(security_repos(&["bad".to_string()]), None);
        let many: Vec<String> = (0..30).map(|i| format!("o/r{i}")).collect();
        assert_eq!(security_repos(&many).unwrap().split(',').count(), 20);
    }
}
