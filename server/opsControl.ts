import { bearerOk, type D1 } from "./live";
import { reply } from "./http";
import { AUTONOMY, DEFAULT_SETTINGS, normaliseSettings, type AutonomySettings } from "../src/intelligenceCore/autonomyRules";

// Phase 9 emergency stop, enforced on the site. While it is on, the site refuses every new n8n step
// send (server/n8nBridge.ts dispatchStep), whichever client asks. It only holds new sends: reports
// from steps already running, the live feed, alerts and the audit log keep working. The signed-in
// page (behind Cloudflare Access) and the Mac app (opsForApp, with the website sync key
// USAGE_SYNC_TOKEN after Touch ID on the Mac) can turn it on or off, and every change is logged.
// Touch ID is checked on the Mac, not here, so the sync key alone carries this power: keep it secret.

export interface OpsEnv {
  LIVE?: D1;
  /** The website sync key the Mac app sends to /api/hooks/app/ops/* (opsForApp). */
  USAGE_SYNC_TOKEN?: string;
}

const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS ops_control (id INTEGER PRIMARY KEY CHECK (id = 1), active INTEGER NOT NULL, at TEXT NOT NULL, by TEXT NOT NULL, reason TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS ops_control_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, by TEXT NOT NULL, active INTEGER NOT NULL, reason TEXT NOT NULL)",
  // Khaneil's autonomy ceiling (Mission Control's level control), kept on the site so every client obeys it.
  "CREATE TABLE IF NOT EXISTS autonomy_ceiling (id INTEGER PRIMARY KEY CHECK (id = 1), level INTEGER NOT NULL, budget_usd REAL NOT NULL, max_tasks INTEGER NOT NULL, max_deadline_days INTEGER NOT NULL, at TEXT NOT NULL, by TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS autonomy_ceiling_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, by TEXT NOT NULL, level INTEGER NOT NULL, budget_usd REAL NOT NULL, max_tasks INTEGER NOT NULL, max_deadline_days INTEGER NOT NULL)",
];

const ready = new WeakSet<D1>();
async function ensure(db: D1) {
  if (ready.has(db)) return;
  await db.batch(SCHEMA.map((s) => db.prepare(s)));
  ready.add(db);
}

export interface StopState {
  active: boolean;
  at: string | null;
  by: string | null;
  reason: string;
}

export async function readStop(db: D1): Promise<StopState> {
  await ensure(db);
  const row = (await db.prepare("SELECT active, at, by, reason FROM ops_control WHERE id = 1").all<{ active: number; at: string; by: string; reason: string }>()).results[0];
  return row ? { active: row.active === 1, at: row.at, by: row.by, reason: row.reason } : { active: false, at: null, by: null, reason: "" };
}

/** Why a new step send is refused, or null. Fails closed: if the stop can't be read, nothing is sent. */
export async function stopRefusal(db: D1): Promise<string | null> {
  try {
    const s = await readStop(db);
    return s.active ? `Emergency stop is on${s.reason ? ` (${s.reason})` : ""}. Khaneil resumes it in Mission Control.` : null;
  } catch {
    return "The emergency stop state couldn't be read, so nothing is sent.";
  }
}

const clean = (s: unknown) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, 200) : "");

/** GET: the stop state. POST {active, reason}: change it. The route is behind Access; the email comes from Access. */
export async function opsControl(req: Request, env: OpsEnv, now = Date.now()): Promise<Response> {
  if (!env.LIVE) return reply(503, { message: "The site's LIVE database isn't bound, so the site-wide stop isn't available." });
  if (req.method === "GET") return reply(200, await readStop(env.LIVE));
  if (req.method !== "POST") return reply(405, { message: "Use GET or POST." });
  if (Number(req.headers.get("content-length") ?? 0) > 2_000) return reply(413, { message: "Payload too large." });
  let body: unknown;
  try {
    body = JSON.parse((await req.text()).slice(0, 2_000));
  } catch {
    return reply(400, { message: "Body isn't JSON." });
  }
  const b = body as { active?: unknown; reason?: unknown };
  if (typeof b.active !== "boolean") return reply(400, { message: "Say active: true or false." });
  const by = clean(req.headers.get("cf-access-authenticated-user-email")) || "Khaneil";
  const at = new Date(now).toISOString();
  const reason = clean(b.reason);
  await ensure(env.LIVE);
  await env.LIVE.batch([
    env.LIVE.prepare("INSERT INTO ops_control (id, active, at, by, reason) VALUES (1, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET active = excluded.active, at = excluded.at, by = excluded.by, reason = excluded.reason").bind(b.active ? 1 : 0, at, by, reason),
    env.LIVE.prepare("INSERT INTO ops_control_log (at, by, active, reason) VALUES (?, ?, ?, ?)").bind(at, by, b.active ? 1 : 0, reason),
  ]);
  return reply(200, await readStop(env.LIVE));
}

// ---- Autonomy ceiling ----------------------------------------------------------------------------

export interface CeilingState {
  settings: AutonomySettings;
  /** When and by whom it was last set; null while the site still uses the defaults. */
  at: string | null;
  by: string | null;
}

/** The ceiling the missions engine enforces. With no row yet, the same defaults the level control shows. */
export async function readCeiling(db: D1): Promise<CeilingState> {
  await ensure(db);
  const row = (await db.prepare("SELECT level, budget_usd, max_tasks, max_deadline_days, at, by FROM autonomy_ceiling WHERE id = 1").all<{ level: number; budget_usd: number; max_tasks: number; max_deadline_days: number; at: string; by: string }>()).results[0];
  if (!row) return { settings: DEFAULT_SETTINGS, at: null, by: null };
  return { settings: normaliseSettings({ level: row.level, budgetCeilingUsd: row.budget_usd, maxTasks: row.max_tasks, maxDeadlineDays: row.max_deadline_days }), at: row.at, by: row.by };
}

/** The ceiling, or why it can't be read. The engine treats an unreadable ceiling as "no live work" (fails closed). */
export async function ceilingOrRefusal(db: D1 | undefined): Promise<AutonomySettings | string> {
  if (!db) return "The autonomy ceiling can't be read (LIVE isn't bound), so no live mission work runs.";
  try {
    return (await readCeiling(db)).settings;
  } catch {
    return "The autonomy ceiling couldn't be read, so no live mission work runs.";
  }
}

/**
 * GET: the ceiling. POST {level, budgetCeilingUsd?, maxTasks?, maxDeadlineDays?}: set it. Behind
 * Access like the stop; only the signed-in page reaches it, and every change is logged. Values are
 * clamped to the engine's own hard limits, so the ceiling can lower them but never raise them.
 */
export async function autonomyControl(req: Request, env: OpsEnv, now = Date.now()): Promise<Response> {
  if (!env.LIVE) return reply(503, { message: "The site's LIVE database isn't bound, so the autonomy ceiling isn't available." });
  if (req.method === "GET") return reply(200, await readCeiling(env.LIVE));
  if (req.method !== "POST") return reply(405, { message: "Use GET or POST." });
  if (Number(req.headers.get("content-length") ?? 0) > 2_000) return reply(413, { message: "Payload too large." });
  let body: unknown;
  try {
    body = JSON.parse((await req.text()).slice(0, 2_000));
  } catch {
    return reply(400, { message: "Body isn't JSON." });
  }
  const b = (body && typeof body === "object" ? body : {}) as Partial<AutonomySettings>;
  if (!Object.prototype.hasOwnProperty.call(AUTONOMY, String(b.level))) return reply(400, { message: "Say level: 1, 2, 3 or 4." });
  const current = await readCeiling(env.LIVE);
  const next = normaliseSettings({ ...current.settings, ...b });
  const by = clean(req.headers.get("cf-access-authenticated-user-email")) || "Khaneil";
  const at = new Date(now).toISOString();
  await env.LIVE.batch([
    env.LIVE.prepare("INSERT INTO autonomy_ceiling (id, level, budget_usd, max_tasks, max_deadline_days, at, by) VALUES (1, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET level = excluded.level, budget_usd = excluded.budget_usd, max_tasks = excluded.max_tasks, max_deadline_days = excluded.max_deadline_days, at = excluded.at, by = excluded.by").bind(next.level, next.budgetCeilingUsd, next.maxTasks, next.maxDeadlineDays, at, by),
    env.LIVE.prepare("INSERT INTO autonomy_ceiling_log (at, by, level, budget_usd, max_tasks, max_deadline_days) VALUES (?, ?, ?, ?, ?, ?)").bind(at, by, next.level, next.budgetCeilingUsd, next.maxTasks, next.maxDeadlineDays),
  ]);
  return reply(200, await readCeiling(env.LIVE));
}

/**
 * /api/hooks/app/ops/control | ops/autonomy: the same stop and ceiling for the Mac app, which has no
 * Access session. It sends the website sync key (after Touch ID on the Mac for a change); the change
 * is logged as made from the Mac app.
 */
export async function opsForApp(req: Request, env: OpsEnv, which: string, now = Date.now()): Promise<Response> {
  if (which !== "control" && which !== "autonomy") return reply(404, { message: "No such app route." });
  if (!env.USAGE_SYNC_TOKEN) return reply(503, { message: "Website sync isn't set up on the site yet (USAGE_SYNC_TOKEN missing)." });
  if (!bearerOk(req, env.USAGE_SYNC_TOKEN)) return reply(401, { message: "The sync key doesn't match the site's USAGE_SYNC_TOKEN." });
  const method = req.method.toUpperCase();
  const headers = { "content-type": "application/json", "content-length": req.headers.get("content-length") ?? "0", "cf-access-authenticated-user-email": "Khaneil (Mac app)" };
  const forward = new Request(req.url, method === "POST" ? { method, headers, body: await req.text() } : { method, headers });
  return which === "control" ? opsControl(forward, env, now) : autonomyControl(forward, env, now);
}
