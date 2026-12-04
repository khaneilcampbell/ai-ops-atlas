// Agents > Sheet (src/registry/sheet.ts). n8n's registry workflow posts the agent tabs of the Google
// Sheet "Atlas Agent Registry" to /api/hooks/registry-sheet with the add-only AGENT_FEED_TOKEN after
// each run; the site keeps only the newest copy. The signed-in page reads it at /api/registry/sheet
// (behind Access) and the Mac app at /api/hooks/registry-sheet with its sync key. Read-only for Atlas:
// nothing here writes to Google.

import { LIMITS, parseSnapshot, validSnapshot, type SheetSnapshot } from "../src/registry/sheet";
import { bearerOk, type D1, type LiveEnv } from "./live";
import { reply } from "./http";

export const REGISTRY_SHEET_PATH = "/api/hooks/registry-sheet";

const SCHEMA = ["CREATE TABLE IF NOT EXISTS registry_sheet (id INTEGER PRIMARY KEY CHECK (id = 1), received_at TEXT NOT NULL, body TEXT NOT NULL)"];

const ready = new WeakSet<D1>();
async function ensureSchema(db: D1) {
  if (ready.has(db)) return;
  await db.batch(SCHEMA.map((s) => db.prepare(s)));
  ready.add(db);
}

export type SheetAnswer = { configured: false; snapshot: null } | { configured: true; snapshot: (SheetSnapshot & { receivedAt: string }) | null };

/** POST /api/hooks/registry-sheet: the newest copy of the sheet. Add-only; it can't read anything back. */
export async function receiveSheet(req: Request, env: LiveEnv, now = Date.now()): Promise<Response> {
  if (!env.LIVE || !env.AGENT_FEED_TOKEN) return reply(503, { message: "The sheet copy isn't set up on the site yet (LIVE binding or AGENT_FEED_TOKEN missing)." });
  if (!bearerOk(req, env.AGENT_FEED_TOKEN)) return reply(401, { message: "The key doesn't match the site's AGENT_FEED_TOKEN." });
  if (Number(req.headers.get("content-length") ?? 0) > LIMITS.bytes) return reply(413, { message: "Payload too large." });
  const text = await req.text();
  if (text.length > LIMITS.bytes) return reply(413, { message: "Payload too large." });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return reply(400, { message: "Body isn't JSON." });
  }
  const snapshot = parseSnapshot(body, now);
  if (!snapshot) return reply(400, { message: "Not a sheet copy Atlas can show (see src/registry/sheet.ts)." });
  await ensureSchema(env.LIVE);
  await env.LIVE.prepare("INSERT OR REPLACE INTO registry_sheet (id, received_at, body) VALUES (1, ?, ?)").bind(new Date(now).toISOString(), JSON.stringify(snapshot)).run();
  return reply(202, { stored: snapshot.tabs.map((t) => ({ tab: t.name, rows: t.rows.length })) });
}

/** The newest copy, or null when n8n hasn't sent one yet. */
export async function readSheet(env: LiveEnv): Promise<Response> {
  if (!env.LIVE) return reply(200, { configured: false, snapshot: null } satisfies SheetAnswer);
  await ensureSchema(env.LIVE);
  const { results } = await env.LIVE.prepare("SELECT received_at, body FROM registry_sheet WHERE id = 1").all<{ received_at: string; body: string }>();
  const row = results[0];
  let snapshot: SheetAnswer["snapshot"] = null;
  if (row) {
    try {
      const parsed: unknown = JSON.parse(row.body);
      if (validSnapshot(parsed)) snapshot = { ...parsed, receivedAt: row.received_at };
    } catch {
      snapshot = null;
    }
  }
  return reply(200, { configured: true, snapshot } satisfies SheetAnswer);
}

/** GET /api/hooks/registry-sheet: the same copy for the Mac app, with its sync key instead of Access. */
export async function readSheetForApp(req: Request, env: LiveEnv): Promise<Response> {
  if (!env.USAGE_SYNC_TOKEN) return reply(503, { message: "Live updates aren't set up on the site yet (USAGE_SYNC_TOKEN missing)." });
  if (!bearerOk(req, env.USAGE_SYNC_TOKEN)) return reply(401, { message: "The sync key doesn't match the site's USAGE_SYNC_TOKEN." });
  return readSheet(env);
}
