import { bearerOk, type D1 } from "../live";
import { reply } from "../http";
import { DEFAULT_TIME_ZONE, dayKey } from "../../src/lib/timezone";
import { fireRoutine } from "../../src/engineering/claudeDispatch";
import { canHandOff, type HandoffContext } from "../../src/lib/claudeHandoff";
import { REQUEST_KINDS, approve, fireText, mayDispatch, newRequest, statusOf, type EngineeringRequest, type RequestKind } from "../../src/engineering/requests";

// Engineering requests (ATLAS-CLAUDE-001 Phase 1b): Khaneil's press of Start is the approval of one exact
// request; this route records it, checks the gates, starts the "Atlas: Engineering request (direct)" Claude
// Code task once, and stores what came back.
//
//   GET  /api/engineering/requests?marker=<8 hex>   the requests for one item, newest first, with status
//   POST /api/engineering/requests {action: "start", kind, context}   approve and start one request
//   POST /api/engineering/requests {action: "cancel", id}             close a request (frees the item)
// Behind Cloudflare Access with the same-site check. The Mac app reaches the same handler through
// /api/hooks/app/engineering/requests with its sync key (Touch ID in the app before a start).
//
// Secrets: ATLAS_CLAUDE_ROUTINE_TOKEN (Pages secret, starts that one task and reads nothing) and
// ATLAS_CLAUDE_ROUTINE_ID. Neither ever leaves the server or appears in a record or a log.

export interface EngineeringRequestEnv {
  LIVE?: D1;
  ATLAS_CLAUDE_ROUTINE_TOKEN?: string;
  ATLAS_CLAUDE_ROUTINE_ID?: string;
  USAGE_SYNC_TOKEN?: string;
}

const SCHEMA = [
  // One row per request. `live` is 1 until the request ends (canceled, failed for sure), so two starts for the
  // same item can't both pass: the unique index refuses the second insert.
  "CREATE TABLE IF NOT EXISTS eng_requests (id TEXT PRIMARY KEY, marker TEXT NOT NULL, kind TEXT NOT NULL, repo TEXT NOT NULL, record TEXT NOT NULL, live INTEGER NOT NULL, started INTEGER NOT NULL DEFAULT 0, day TEXT NOT NULL, at TEXT NOT NULL)",
  "CREATE UNIQUE INDEX IF NOT EXISTS eng_requests_one_live ON eng_requests(marker) WHERE live = 1",
  "CREATE INDEX IF NOT EXISTS eng_requests_day ON eng_requests(day)",
];
const ready = new WeakSet<D1>();
async function ensure(db: D1) {
  if (ready.has(db)) return;
  await db.batch(SCHEMA.map((s) => db.prepare(s)));
  ready.add(db);
}

const MARKER = /^[a-f0-9]{8}$/;
const parseRow = (r: { record: string }) => JSON.parse(r.record) as EngineeringRequest;
const view = (r: EngineeringRequest) => ({ id: r.id, kind: r.kind, marker: r.marker, repo: r.context.repo, createdAt: r.createdAt, execution: r.execution ?? null, error: r.error ?? null, canceledAt: r.canceledAt ?? null, ...statusOf(r) });

async function forMarker(db: D1, marker: string): Promise<EngineeringRequest[]> {
  const rows = (await db.prepare("SELECT record FROM eng_requests WHERE marker = ? ORDER BY at DESC LIMIT 20").bind(marker).all<{ record: string }>()).results;
  return rows.map(parseRow);
}

/** Only the fields the prompt uses, as strings; the prompt builder redacts and fences them. */
function cleanContext(raw: unknown): HandoffContext | null {
  if (!raw || typeof raw !== "object") return null;
  const c = raw as Record<string, unknown>;
  const s = (k: string, n: number) => (typeof c[k] === "string" ? (c[k] as string).slice(0, n) : undefined);
  const links = Array.isArray(c.links)
    ? (c.links as unknown[]).slice(0, 5).flatMap((l) => (l && typeof l === "object" && typeof (l as { url?: unknown }).url === "string" ? [{ label: String((l as { label?: unknown }).label ?? "").slice(0, 80), url: (l as { url: string }).url.slice(0, 300) }] : []))
    : undefined;
  const ctx: HandoffContext = { kind: s("kind", 60) ?? "", title: s("title", 200) ?? "", detail: s("detail", 1000) ?? "", repo: s("repo", 100) ?? "", links, marker: s("marker", 8), branch: s("branch", 120), commitSha: s("commitSha", 40), workflow: s("workflow", 120), runUrl: s("runUrl", 300), failedJob: s("failedJob", 120), failedStep: s("failedStep", 200), log: s("log", 20_000) };
  return canHandOff(ctx) ? ctx : null;
}

type Body = { action?: unknown; kind?: unknown; context?: unknown; id?: unknown };

export async function engineeringRequests(req: Request, env: EngineeringRequestEnv, now = Date.now(), fetcher: typeof fetch = fetch): Promise<Response> {
  if (!env.LIVE) return reply(503, { message: "The site's LIVE database isn't bound, so engineering requests aren't available." });
  const db = env.LIVE;
  await ensure(db);
  const setUp = !!env.ATLAS_CLAUDE_ROUTINE_ID && !!env.ATLAS_CLAUDE_ROUTINE_TOKEN;
  const today = dayKey(now, DEFAULT_TIME_ZONE);
  const startsToday = async () => Number((await db.prepare("SELECT COUNT(*) AS n FROM eng_requests WHERE day = ? AND started = 1").bind(today).all<{ n: number }>()).results[0]?.n ?? 0);

  if (req.method === "GET") {
    const marker = new URL(req.url).searchParams.get("marker") ?? "";
    if (!MARKER.test(marker)) return reply(400, { message: "Say which item: marker=<8 hex>." });
    return reply(200, { setUp, startsToday: await startsToday(), requests: (await forMarker(db, marker)).map(view) });
  }
  if (req.method !== "POST") return reply(405, { message: "Use GET or POST." });
  if (Number(req.headers.get("content-length") ?? 0) > 40_000) return reply(413, { message: "Payload too large." });
  let b: Body;
  try {
    b = JSON.parse((await req.text()).slice(0, 40_000)) as Body;
  } catch {
    return reply(400, { message: "Body isn't JSON." });
  }

  if (b.action === "cancel") {
    const id = typeof b.id === "string" ? b.id : "";
    const row = (await db.prepare("SELECT record FROM eng_requests WHERE id = ?").bind(id).all<{ record: string }>()).results[0];
    if (!row) return reply(404, { message: "No such request." });
    const r = { ...parseRow(row), canceledAt: new Date(now).toISOString() };
    await db.prepare("UPDATE eng_requests SET record = ?, live = 0 WHERE id = ?").bind(JSON.stringify(r), id).run();
    return reply(200, { request: view(r) });
  }
  if (b.action !== "start") return reply(400, { message: "Say action: start or cancel." });
  if (typeof b.kind !== "string" || !(b.kind in REQUEST_KINDS)) return reply(400, { message: "Unknown request kind." });
  const context = cleanContext(b.context);
  if (!context) return reply(400, { message: "The item has no title or repository, so there is nothing to hand over." });

  const at = new Date(now);
  const draft = newRequest(b.kind as RequestKind, context, 1, at);
  const others = await forMarker(db, draft.marker);
  const r = newRequest(b.kind as RequestKind, context, others.length + 1, at);
  const text = fireText(r, at);
  const routineId = env.ATLAS_CLAUDE_ROUTINE_ID ?? null;
  const approved: EngineeringRequest = text && routineId ? { ...r, approval: await approve(r, routineId, text, at) } : r;
  const gate = await mayDispatch(approved, { routineId, others, startsToday: await startsToday(), now: at });
  if (!gate.ok) return reply(409, { message: gate.reason, openInstead: gate.openInstead ?? null });

  // Reserve first: the unique index lets only one live request per item in, even with two quick presses.
  const reserved = { ...approved, execution: { method: "routine_api" as const, at: at.toISOString() } };
  try {
    await db.prepare("INSERT INTO eng_requests (id, marker, kind, repo, record, live, started, day, at) VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?)").bind(r.id, r.marker, r.kind, r.context.repo, JSON.stringify(reserved), today, at.toISOString()).run();
  } catch {
    return reply(409, { message: "This item already has a repair under way." });
  }
  const res = await fireRoutine({ routineId, token: env.ATLAS_CLAUDE_ROUTINE_TOKEN, text: text as string, fetcher });
  const done: EngineeringRequest = res.ok
    ? { ...reserved, execution: { ...reserved.execution, sessionId: res.sessionId, sessionUrl: res.sessionUrl } }
    : { ...reserved, error: { reason: res.message, at: new Date(now).toISOString(), ambiguous: res.ambiguous } };
  // A start that surely didn't happen frees the item and the day's slot; an unclear one keeps both.
  const started = res.ok || res.ambiguous ? 1 : 0;
  await db.prepare("UPDATE eng_requests SET record = ?, live = ?, started = ? WHERE id = ?").bind(JSON.stringify(done), started, started, r.id).run();
  return reply(res.ok ? 200 : 502, { request: view(done), ...(res.ok ? {} : { message: res.message, retryAfterSeconds: res.retryAfterSeconds ?? null }) });
}

/** The Mac app's route: /api/hooks/app/engineering/requests with the website sync key. */
export async function engineeringRequestsForApp(req: Request, env: EngineeringRequestEnv, rest: string, now = Date.now()): Promise<Response> {
  if (rest !== "requests") return reply(404, { message: "No such app route." });
  if (!env.USAGE_SYNC_TOKEN) return reply(503, { message: "Website sync isn't set up on the site yet (USAGE_SYNC_TOKEN missing)." });
  if (!bearerOk(req, env.USAGE_SYNC_TOKEN)) return reply(401, { message: "The sync key doesn't match the site's USAGE_SYNC_TOKEN." });
  const method = req.method.toUpperCase();
  if (method === "GET") return engineeringRequests(new Request(req.url, { method }), env, now);
  const body = await req.text();
  return engineeringRequests(new Request(req.url, { method, headers: { "content-type": "application/json", "content-length": String(body.length) }, body }), env, now);
}
