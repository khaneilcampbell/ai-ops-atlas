// The Mac app's outbound snapshot for the ChatGPT bridge. The Mac only sends (no inbound ports):
// POST /api/hooks/context-snapshot with its own device key. The key is random per Mac, kept in the
// Keychain, stored here only as a SHA-256 hash, and can do one thing: replace that Mac's snapshot
// for categories Khaneil switched on. Revoking the device makes the key fail at once and removes
// its snapshot. The bridge serves the latest snapshot, labeled with its age, when the Mac is offline.

import type { D1 } from "./live";
import { reply } from "./http";
import { sha256 } from "./n8nStart";
import { filterSnapshot, isMacCategory, MAX_SNAPSHOT_BYTES } from "../src/contextBridge/macSnapshot";

export const SNAPSHOT_HOOK = "/api/hooks/context-snapshot";

export const MAC_SCHEMA = [
  "CREATE TABLE IF NOT EXISTS bridge_devices (id TEXT PRIMARY KEY, label TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, revoked_at TEXT, last_seen_at TEXT)",
  "CREATE TABLE IF NOT EXISTS bridge_mac_categories (category TEXT PRIMARY KEY, enabled INTEGER NOT NULL, updated_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS bridge_mac_snapshot (category TEXT PRIMARY KEY, device_id TEXT NOT NULL, body TEXT NOT NULL, captured_at TEXT NOT NULL, received_at TEXT NOT NULL)",
];

const ready = new WeakSet<D1>();
async function ensure(db: D1) {
  if (ready.has(db)) return;
  await db.batch(MAC_SCHEMA.map((s) => db.prepare(s)));
  ready.add(db);
}

export interface MacEnv {
  LIVE?: D1;
}

export async function enabledCategories(db: D1): Promise<string[]> {
  await ensure(db);
  const { results } = await db.prepare("SELECT category FROM bridge_mac_categories WHERE enabled = 1").all<{ category: string }>();
  return results.map((r) => r.category).filter(isMacCategory);
}

/** Owner (Access) only: switch a category on or off. Switching off deletes what was stored for it. */
export async function setCategory(db: D1, category: string, enabled: boolean, now: number): Promise<void> {
  await ensure(db);
  const at = new Date(now).toISOString();
  const stmts = [db.prepare("INSERT INTO bridge_mac_categories (category, enabled, updated_at) VALUES (?, ?, ?) ON CONFLICT(category) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at").bind(category, enabled ? 1 : 0, at)];
  if (!enabled) stmts.push(db.prepare("DELETE FROM bridge_mac_snapshot WHERE category = ?").bind(category));
  await db.batch(stmts);
}

const randomKey = () => {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return `atlas_dev_${btoa(String.fromCharCode(...b)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_")}`;
};

/** Owner (Access) only: make a device key. The key is returned once and never stored in plain text. */
export async function registerDevice(db: D1, label: string, now: number): Promise<{ id: string; key: string }> {
  await ensure(db);
  const key = randomKey();
  const id = crypto.randomUUID();
  await db.prepare("INSERT INTO bridge_devices (id, label, key_hash, created_at) VALUES (?, ?, ?, ?)").bind(id, label.slice(0, 60) || "Mac", await sha256(key), new Date(now).toISOString()).run();
  return { id, key };
}

/** Owner (Access) only: the key stops working at once and the device's snapshot is removed. */
export async function revokeDevice(db: D1, id: string, now: number): Promise<void> {
  await ensure(db);
  await db.batch([
    db.prepare("UPDATE bridge_devices SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL").bind(new Date(now).toISOString(), id),
    db.prepare("DELETE FROM bridge_mac_snapshot WHERE device_id = ?").bind(id),
  ]);
}

export async function listDevices(db: D1): Promise<{ id: string; label: string; createdAt: string; revokedAt: string | null; lastSeenAt: string | null }[]> {
  await ensure(db);
  const { results } = await db.prepare("SELECT id, label, created_at, revoked_at, last_seen_at FROM bridge_devices ORDER BY created_at DESC LIMIT 20").all<{ id: string; label: string; created_at: string; revoked_at: string | null; last_seen_at: string | null }>();
  return results.map((r) => ({ id: r.id, label: r.label, createdAt: r.created_at, revokedAt: r.revoked_at, lastSeenAt: r.last_seen_at }));
}

/** POST /api/hooks/context-snapshot: replace this Mac's snapshot for switched-on categories. */
export async function receiveSnapshot(req: Request, env: MacEnv, now = Date.now()): Promise<Response> {
  if (req.method !== "POST") return reply(405, { message: "POST only." });
  if (!env.LIVE) return reply(503, { message: "No D1 binding on the site." });
  const m = /^Bearer (atlas_dev_[A-Za-z0-9_-]{20,100})$/.exec(req.headers.get("authorization") ?? "");
  if (!m) return reply(401, { message: "Missing device key." });
  await ensure(env.LIVE);
  const hash = await sha256(m[1]);
  const { results } = await env.LIVE.prepare("SELECT id FROM bridge_devices WHERE key_hash = ? AND revoked_at IS NULL").bind(hash).all<{ id: string }>();
  const device = results[0];
  if (!device) return reply(401, { message: "This device key isn't recognized or was revoked." });
  const text = await req.text();
  if (text.length > MAX_SNAPSHOT_BYTES) return reply(413, { message: `Snapshot over ${MAX_SNAPSHOT_BYTES} bytes.` });
  let body: { capturedAt?: unknown; categories?: unknown };
  try {
    body = JSON.parse(text) as typeof body;
  } catch {
    return reply(400, { message: "Body isn't JSON." });
  }
  const captured = typeof body.capturedAt === "string" && !Number.isNaN(Date.parse(body.capturedAt)) ? new Date(Math.min(Date.parse(body.capturedAt), now)).toISOString() : new Date(now).toISOString();
  const { kept, dropped } = filterSnapshot(body.categories, await enabledCategories(env.LIVE));
  const at = new Date(now).toISOString();
  await env.LIVE.batch([
    ...Object.entries(kept).map(([cat, obj]) =>
      env.LIVE!.prepare("INSERT INTO bridge_mac_snapshot (category, device_id, body, captured_at, received_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(category) DO UPDATE SET device_id = excluded.device_id, body = excluded.body, captured_at = excluded.captured_at, received_at = excluded.received_at").bind(cat, device.id, JSON.stringify(obj), captured, at),
    ),
    env.LIVE.prepare("UPDATE bridge_devices SET last_seen_at = ? WHERE id = ?").bind(at, device.id),
  ]);
  return reply(200, { stored: Object.keys(kept), dropped });
}

export interface MacSnapshotFact {
  category: string;
  data: Record<string, unknown>;
  capturedAt: string;
  receivedAt: string;
}

/** The bridge's read: switched-on categories from devices that aren't revoked. */
export async function readMacSnapshot(db: D1): Promise<MacSnapshotFact[]> {
  await ensure(db);
  const { results } = await db
    .prepare("SELECT s.category, s.body, s.captured_at, s.received_at FROM bridge_mac_snapshot s JOIN bridge_devices d ON d.id = s.device_id AND d.revoked_at IS NULL JOIN bridge_mac_categories c ON c.category = s.category AND c.enabled = 1 ORDER BY s.category")
    .all<{ category: string; body: string; captured_at: string; received_at: string }>();
  return results.flatMap((r) => {
    try {
      return [{ category: r.category, data: JSON.parse(r.body) as Record<string, unknown>, capturedAt: r.captured_at, receivedAt: r.received_at }];
    } catch {
      return [];
    }
  });
}
