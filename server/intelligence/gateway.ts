import { routeModel, TASK_TYPES, type TaskType } from "../../src/intelligence/routing";
import { authorize } from "../../src/intelligence/capabilities";
import {
  AGENT_INTELLIGENCE,
  CALL_CAP_USD,
  costUsd,
  MAX_RETRIES,
  MODE_RULES,
  MODES,
  PROVIDER_BUDGETS,
  PROVIDER_MODELS,
  PROVIDERS,
  priceOfModel,
  RESERVATION_TTL_MS,
  RETRY_WAIT_MS,
  type IntelligenceMode,
  type ModelSlot,
  type ProviderId,
} from "../../src/intelligence/providers";
import { AI_RESOURCES, resourceStatus, type ResourceState } from "../../src/intelligence/resources";
import type { UsageRecord } from "../../src/usage/model";
import { storeUsage } from "../agentUsage";
import { reply } from "../http";
import { bearerOk, type D1 } from "../live";
import { stopRefusal } from "../opsControl";
import { fromGatewayCall } from "../../src/observability/sources";
import type { TelemetryEvent } from "../../src/observability/types";
import { observe, type LangfuseEnv } from "../observability/langfuse";

// The multi-provider intelligence gateway (2026-12-08). Every Claude or GPT call a pilot agent makes
// from n8n asks here first (reserve) and says how it went afterwards (report). Atlas decides; n8n
// only holds the provider keys. Checks, in order: the emergency stop, the provider switch, the
// provider's monthly stop, the agent's monthly budget, the run's call limit, the agent's runs today,
// its grant for the mode, the data's sensitivity, and the call's worst-case estimate.
//
// Fails closed: no LIVE database, no gateway key, or any check that can't be read means no call.
// The audit log keeps numbers and ids only (never prompt or output text). Rows say `live` or
// `dry_run`; only live rows spend budget.

export interface GatewayEnv extends LangfuseEnv {
  LIVE?: D1;
  /** Bearer key the n8n gateway credential sends. Reserve and report only; it reads nothing else. */
  INTELLIGENCE_GATEWAY_TOKEN?: string;
  /** Khaneil (Dec 9): reuse the existing n8n-to-Atlas key ("Atlas bridge (callback)") when no
   *  gateway key of its own is set, so there's one fewer secret to keep. */
  N8N_BRIDGE_CALLBACK_TOKEN?: string;
  /** "on" lets the gateway allow OpenAI calls at all. Unset = off. */
  INTELLIGENCE_OPENAI?: string;
  /** "on" lets the gateway allow Claude calls at all. Unset = off. */
  INTELLIGENCE_ANTHROPIC?: string;
  /** "on" lets the site call Gemini (free tier only, server/intelligence/gemini.ts). Unset = off. */
  INTELLIGENCE_GEMINI?: string;
  /** "on" lets the Claude Code runner take engineering jobs (read only here, for the AI status list). */
  ATLAS_ENGINEERING_ENABLED?: string;
}

export const GATEWAY_PATH = "/api/hooks/intelligence";
const MAX_BODY = 4_000;
/** Audit rows older than this are pruned; a month's budget needs only the current month. */
const KEEP_DAYS = 400;

const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS intelligence_log (id TEXT PRIMARY KEY, at TEXT NOT NULL, agent TEXT NOT NULL, run_id TEXT NOT NULL, call INTEGER NOT NULL, mode TEXT NOT NULL, task_type TEXT NOT NULL, provider TEXT, model TEXT, state TEXT NOT NULL, reason TEXT NOT NULL, est_usd REAL NOT NULL DEFAULT 0, cost_usd REAL, input_tokens INTEGER, output_tokens INTEGER, searches INTEGER, attempts INTEGER, error TEXT, memory_ids TEXT, live INTEGER NOT NULL, finished_at TEXT)",
  "CREATE INDEX IF NOT EXISTS intelligence_log_at ON intelligence_log(at)",
  "CREATE INDEX IF NOT EXISTS intelligence_log_run ON intelligence_log(agent, run_id)",
  "CREATE TABLE IF NOT EXISTS provider_control (provider TEXT PRIMARY KEY, enabled INTEGER NOT NULL, at TEXT NOT NULL, by TEXT NOT NULL, reason TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS provider_control_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, by TEXT NOT NULL, provider TEXT NOT NULL, enabled INTEGER NOT NULL, reason TEXT NOT NULL)",
];

const ready = new WeakSet<D1>();
/**
 * One live reservation per agent, run, call and mode, enforced by the database: two n8n retries
 * arriving together used to pass the "already reserved?" read at the same moment and both reserve.
 * Kept out of the batch on purpose: if older rows already break it, the index isn't made and the
 * gateway still runs on the read-then-insert check alone, instead of refusing every call.
 */
const ONE_RESERVATION = "CREATE UNIQUE INDEX IF NOT EXISTS intelligence_log_one_call ON intelligence_log(agent, run_id, call, mode) WHERE state <> 'denied'";

/** Creates the gateway's tables; gemini.ts writes to the same audit log. */
export async function ensureGatewaySchema(db: D1) {
  return ensure(db);
}

/** A reservation with no answer after this long belongs to a call that died mid-way (worker, site or n8n stopped). */
export const STALE_RESERVATION_MS = 30 * 60_000;

/**
 * Closes reservations that never got an answer (ATLAS-CTRL-001 Phase 3; 10 Gemini rows sat "reserved" from Dec 24).
 * They become failed with the estimate kept as their cost, because the provider may have received the call: spend
 * and free-tier counts stay on the cautious side, and the same run and call is never sent again. Runs before each
 * new reservation, so it needs no schedule.
 */
export async function closeStaleReservations(db: D1, now: number): Promise<number> {
  await ensure(db);
  const res = (await db
    .prepare("UPDATE intelligence_log SET state = 'failed', cost_usd = est_usd, error = 'No answer recorded within 30 minutes; the call stopped mid-way. Atlas keeps the estimate as its cost and does not resend it.', finished_at = ? WHERE state = 'reserved' AND at < ?")
    .bind(new Date(now).toISOString(), new Date(now - STALE_RESERVATION_MS).toISOString())
    .run()) as { meta?: { changes?: number }; changes?: number | bigint } | undefined;
  return Number(res?.meta?.changes ?? res?.changes ?? 0);
}

async function ensure(db: D1) {
  if (ready.has(db)) return;
  await db.batch(SCHEMA.map((s) => db.prepare(s)));
  await db.prepare(ONE_RESERVATION).run().catch(() => undefined);
  ready.add(db);
}

const monthStart = (now: number) => {
  const d = new Date(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString();
};
const dayStart = (now: number) => new Date(Math.floor(now / 86_400_000) * 86_400_000).toISOString();
const clean = (s: unknown, max = 200) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : "");
const isProvider = (p: unknown): p is ProviderId => typeof p === "string" && (PROVIDERS as readonly string[]).includes(p);
const int = (v: unknown, min: number, max: number) => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null);
const RUN_ID = /^[A-Za-z0-9._:-]{1,120}$/;

/** Spend that counts against budgets: finished calls at cost, open reservations at their estimate. Live rows only. */
const SPEND_SQL = "SELECT COALESCE(SUM(CASE WHEN state = 'reserved' THEN est_usd WHEN state IN ('done', 'failed') THEN COALESCE(cost_usd, 0) ELSE 0 END), 0) AS usd FROM intelligence_log WHERE live = 1 AND at >= ?";

async function spent(db: D1, from: string, provider: ProviderId, agent?: string): Promise<number> {
  const sql = `${SPEND_SQL} AND provider = ?${agent ? " AND agent = ?" : ""}`;
  const row = (await db.prepare(sql).bind(...[from, provider, ...(agent ? [agent] : [])]).all<{ usd: number }>()).results[0];
  return Number(row?.usd ?? 0);
}

// ── Provider switches (the gateway's kill switch, per provider) ────────────

export interface SwitchState {
  provider: ProviderId;
  /** The Pages variable is "on". */
  configured: boolean;
  /** Not switched off in Atlas. */
  enabled: boolean;
  at: string | null;
  by: string | null;
  reason: string;
}

export async function readSwitches(env: GatewayEnv): Promise<SwitchState[]> {
  const db = env.LIVE!;
  await ensure(db);
  const rows = (await db.prepare("SELECT provider, enabled, at, by, reason FROM provider_control").all<{ provider: string; enabled: number; at: string; by: string; reason: string }>()).results;
  return PROVIDERS.map((p) => {
    const r = rows.find((x) => x.provider === p);
    return { provider: p, configured: (env[PROVIDER_BUDGETS[p].enableVar as keyof GatewayEnv] as string | undefined)?.trim().toLowerCase() === "on", enabled: r ? r.enabled === 1 : true, at: r?.at ?? null, by: r?.by ?? null, reason: r?.reason ?? "" };
  });
}

/** GET: switch states. POST {provider, enabled, reason}: switch one provider off or back on. Behind Access; logged. */
export async function providerControl(req: Request, env: GatewayEnv, now = Date.now()): Promise<Response> {
  if (!env.LIVE) return reply(503, { message: "The site's LIVE database isn't bound, so provider switches aren't available." });
  if (req.method === "GET") return reply(200, { switches: await readSwitches(env) });
  if (req.method !== "POST") return reply(405, { message: "Use GET or POST." });
  const body = await jsonBody(req, 1_000);
  if (!body) return reply(400, { message: "Body isn't JSON." });
  const b = body as { provider?: unknown; enabled?: unknown; reason?: unknown };
  if (!isProvider(b.provider)) return reply(400, { message: `Say provider: ${PROVIDERS.join(" or ")}.` });
  if (typeof b.enabled !== "boolean") return reply(400, { message: "Say enabled: true or false." });
  const by = clean(req.headers.get("cf-access-authenticated-user-email")) || "Khaneil";
  const at = new Date(now).toISOString();
  const reason = clean(b.reason);
  await ensure(env.LIVE);
  await env.LIVE.batch([
    env.LIVE.prepare("INSERT INTO provider_control (provider, enabled, at, by, reason) VALUES (?, ?, ?, ?, ?) ON CONFLICT(provider) DO UPDATE SET enabled = excluded.enabled, at = excluded.at, by = excluded.by, reason = excluded.reason").bind(b.provider, b.enabled ? 1 : 0, at, by, reason),
    env.LIVE.prepare("INSERT INTO provider_control_log (at, by, provider, enabled, reason) VALUES (?, ?, ?, ?, ?)").bind(at, by, b.provider, b.enabled ? 1 : 0, reason),
  ]);
  return reply(200, { switches: await readSwitches(env) });
}

async function jsonBody(req: Request, max: number): Promise<unknown | null> {
  if (Number(req.headers.get("content-length") ?? 0) > max) return null;
  const text = await req.text();
  if (text.length > max) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// ── Reserve ─────────────────────────────────────────────────────────────────

export interface ReserveRequest {
  agent: string;
  mode: IntelligenceMode;
  taskType: TaskType;
  complexity?: "low" | "medium" | "high";
  sensitivity?: "public" | "internal" | "confidential" | "restricted";
  /** The n8n execution or mission run this call belongs to. */
  runId: string;
  /** 1-based call number within the run (validation and collaboration make more than one). */
  call: number;
  estInputTokens: number;
  maxOutputTokens: number;
  searches: number;
  /** Ask for one provider (for example the producer in validation). */
  provider?: ProviderId;
  /** Any provider but this one (the blind grader in validation). */
  avoidProvider?: ProviderId;
  /** false = a dry run: every check runs, nothing counts against budgets, no provider is called. */
  live: boolean;
}

export type ReserveAnswer =
  | { allow: true; id: string; provider: ProviderId; model: string; slot: ModelSlot; maxInputTokens: number; maxOutputTokens: number; maxSearches: number; retries: number; retryWaitMs: number; estUsd: number; capUsd: number; live: boolean; reasons: string[] }
  | { allow: false; id: string; reason: string; live: boolean };

export function parseReserve(body: unknown): { ok: true; value: ReserveRequest } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Expected a JSON object." };
  const b = body as Record<string, unknown>;
  const agent = clean(b.agent, 80);
  if (!agent) return { ok: false, error: "Say which agent (catalog id)." };
  if (!(MODES as readonly string[]).includes(b.mode as string)) return { ok: false, error: `mode must be one of ${MODES.join(", ")}.` };
  if (!(TASK_TYPES as readonly string[]).includes(b.taskType as string)) return { ok: false, error: "taskType isn't one Atlas routes." };
  if (typeof b.runId !== "string" || !RUN_ID.test(b.runId)) return { ok: false, error: "runId: 1-120 letters, digits, . _ : -" };
  const call = int(b.call ?? 1, 1, 10);
  const est = int(b.estInputTokens, 1, 200_000);
  const out = int(b.maxOutputTokens, 1, 32_000);
  const searches = int(b.searches ?? 0, 0, 20);
  if (call === null || est === null || out === null || searches === null) return { ok: false, error: "call, estInputTokens, maxOutputTokens and searches must be whole numbers in range." };
  if (b.complexity !== undefined && !["low", "medium", "high"].includes(b.complexity as string)) return { ok: false, error: "complexity: low, medium or high." };
  if (b.sensitivity !== undefined && !["public", "internal", "confidential", "restricted"].includes(b.sensitivity as string)) return { ok: false, error: "sensitivity: public, internal, confidential or restricted." };
  if (b.provider !== undefined && !isProvider(b.provider)) return { ok: false, error: "Unknown provider." };
  if (b.avoidProvider !== undefined && !isProvider(b.avoidProvider)) return { ok: false, error: "Unknown provider." };
  if (typeof b.live !== "boolean") return { ok: false, error: "Say live: true (a real call) or false (a dry run)." };
  return {
    ok: true,
    value: {
      agent,
      mode: b.mode as IntelligenceMode,
      taskType: b.taskType as TaskType,
      complexity: b.complexity as ReserveRequest["complexity"],
      sensitivity: b.sensitivity as ReserveRequest["sensitivity"],
      runId: b.runId,
      call,
      estInputTokens: est,
      maxOutputTokens: out,
      searches,
      provider: b.provider as ProviderId | undefined,
      avoidProvider: b.avoidProvider as ProviderId | undefined,
      live: b.live,
    },
  };
}

const newId = () => `int_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;

/** Decides one call. Writes one audit row whatever the answer. */
export async function reserve(env: GatewayEnv, r: ReserveRequest, now = Date.now()): Promise<ReserveAnswer> {
  const db = env.LIVE!;
  await ensure(db);
  await closeStaleReservations(db, now);
  const at = new Date(now).toISOString();
  const deny = async (reason: string): Promise<ReserveAnswer> => {
    const id = newId();
    await db.prepare("INSERT INTO intelligence_log (id, at, agent, run_id, call, mode, task_type, provider, model, state, reason, live) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, 'denied', ?, ?)").bind(id, at, r.agent, r.runId, r.call, r.mode, r.taskType, reason.slice(0, 300), r.live ? 1 : 0).run();
    return { allow: false, id, reason, live: r.live };
  };

  // Same run and call already reserved (an n8n node retried): hand back that reservation, never a second one.
  const priorOf = async (): Promise<ReserveAnswer | null> => {
    const prior = (await db.prepare("SELECT id, provider, model, est_usd, state FROM intelligence_log WHERE agent = ? AND run_id = ? AND call = ? AND mode = ? AND state <> 'denied' LIMIT 1").bind(r.agent, r.runId, r.call, r.mode).all<{ id: string; provider: ProviderId; model: string; est_usd: number; state: string }>()).results[0];
    if (!prior) return null;
    if (prior.state !== "reserved") return deny(`Call ${r.call} of run ${r.runId} already ran (${prior.state}).`);
    const slot = (Object.entries(PROVIDER_MODELS[prior.provider]).find(([, p]) => p.model === prior.model)?.[0] ?? "light") as ModelSlot;
    return { allow: true, id: prior.id, provider: prior.provider, model: prior.model, slot, ...limitsFor(r, slot), estUsd: prior.est_usd, capUsd: CALL_CAP_USD[slot], live: r.live, reasons: ["Same run and call as an open reservation."] };
  };
  const prior = await priorOf();
  if (prior) return prior;

  const policy = AGENT_INTELLIGENCE[r.agent];
  if (!policy) return deny(`${r.agent} isn't in the intelligence gateway pilot.`);
  const rule = MODE_RULES[r.mode];
  const auth = authorize(r.agent, rule.capability);
  if (!auth.ok) return deny(auth.error);
  if (r.sensitivity === "restricted" || r.sensitivity === "confidential") return deny(`${r.sensitivity} data never goes to an outside model. A person handles this step.`);
  if (r.call > rule.maxCalls) return deny(`${rule.label} allows ${rule.maxCalls} call${rule.maxCalls === 1 ? "" : "s"} a run.`);
  if (r.searches > rule.maxSearches) return deny(rule.maxSearches ? `${rule.label} allows at most ${rule.maxSearches} searches.` : `${rule.label} has no web search.`);

  const stop = await stopRefusal(db);
  if (stop) return deny(stop);

  // Run limits: calls in this run, and distinct runs today.
  const runCalls = Number((await db.prepare("SELECT COUNT(*) AS n FROM intelligence_log WHERE agent = ? AND run_id = ? AND state <> 'denied'").bind(r.agent, r.runId).all<{ n: number }>()).results[0]?.n ?? 0);
  if (runCalls >= rule.maxCalls) return deny(`Run ${r.runId} already made ${runCalls} call${runCalls === 1 ? "" : "s"}; ${rule.label} allows ${rule.maxCalls}.`);
  if (runCalls === 0) {
    const runsToday = Number((await db.prepare("SELECT COUNT(DISTINCT run_id) AS n FROM intelligence_log WHERE agent = ? AND state <> 'denied' AND at >= ? AND live = ?").bind(r.agent, dayStart(now), r.live ? 1 : 0).all<{ n: number }>()).results[0]?.n ?? 0);
    if (runsToday >= policy.runsPerDay) return deny(`${r.agent} already ran ${runsToday} times today (limit ${policy.runsPerDay}).`);
  }

  const switches = await readSwitches(env);
  const from = monthStart(now);
  let candidates = policy.providers.filter((p) => (!r.provider || p === r.provider) && p !== r.avoidProvider);
  // Both providers have a hosted web search (Claude: web_search tool, $0.01 a search).
  if (r.searches > 0) candidates = candidates.filter((p) => SEARCH_PROVIDERS.has(p));
  if (!candidates.length) return deny(`No provider ${r.agent} may use fits this request.`);

  const reasons: string[] = [];
  for (const provider of candidates) {
    const sw = switches.find((s) => s.provider === provider)!;
    const budget = PROVIDER_BUDGETS[provider];
    if (!sw.configured) {
      reasons.push(`${provider} isn't switched on for the site (${budget.enableVar}).`);
      continue;
    }
    if (!sw.enabled) {
      reasons.push(`${provider} is switched off in Atlas${sw.reason ? ` (${sw.reason})` : ""}.`);
      continue;
    }
    const route = routeModel({ taskType: r.taskType, complexity: r.complexity, sensitivity: r.sensitivity, estInputTokens: r.estInputTokens, estOutputTokens: r.maxOutputTokens, provider, frontier: policy.frontier });
    if (route.tier === 0 || !route.model) return deny(route.held ?? "This work runs without a model.");
    const slot = (Object.entries(PROVIDER_MODELS[provider]).find(([, p]) => p.model === route.model)?.[0] ?? "light") as ModelSlot;
    const lim = limitsFor(r, slot);
    const est = costUsd(PROVIDER_MODELS[provider][slot], Math.min(r.estInputTokens, lim.maxInputTokens), lim.maxOutputTokens, 0, r.searches);
    if (r.estInputTokens > lim.maxInputTokens) {
      reasons.push(`About ${r.estInputTokens} input tokens is over the ${lim.maxInputTokens} limit for this tier.`);
      continue;
    }
    if (est > CALL_CAP_USD[slot]) {
      reasons.push(`$${est.toFixed(4)} worst case is over the $${CALL_CAP_USD[slot]} call cap on ${provider}.`);
      continue;
    }
    if (r.live) {
      const all = await spent(db, from, provider);
      if (all + est > budget.atlasStopUsd) {
        reasons.push(`${provider} has $${all.toFixed(2)} of the $${budget.atlasStopUsd} Atlas stop used this month.`);
        continue;
      }
      const mine = await spent(db, from, provider, r.agent);
      const share = policy.monthlyUsd[provider] ?? 0;
      if (mine + est > share) {
        reasons.push(`${r.agent} has $${mine.toFixed(2)} of its $${share} ${provider} budget used this month.`);
        continue;
      }
    }
    const id = newId();
    await db.prepare("INSERT OR IGNORE INTO intelligence_log (id, at, agent, run_id, call, mode, task_type, provider, model, state, reason, est_usd, live) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'reserved', ?, ?, ?)").bind(id, at, r.agent, r.runId, r.call, r.mode, r.taskType, provider, route.model, [...reasons, ...route.reasons].join("; ").slice(0, 300), est, r.live ? 1 : 0).run();
    // A retry that reserved the same call a moment earlier wins; this one gets that reservation back.
    const mine = (await db.prepare("SELECT id FROM intelligence_log WHERE id = ?").bind(id).all<{ id: string }>()).results[0];
    if (!mine) return (await priorOf()) ?? deny(`Call ${r.call} of run ${r.runId} couldn't be reserved.`);
    await prune(db, now);
    return { allow: true, id, provider, model: route.model, slot, ...lim, estUsd: est, capUsd: CALL_CAP_USD[slot], live: r.live, reasons: [...reasons, ...route.reasons] };
  }
  return deny(reasons.join(" ") || "No provider could take this call.");
}

/**
 * Room an agent has left on one provider before the gateway would refuse its next run (RND-01): runs left
 * today against runsPerDay and dollars left this month against its share, with when each resets. Read
 * only, live rows only. Callers check it before starting work that needs several runs, so the work waits
 * instead of failing halfway.
 */
export async function agentRoom(db: D1, agent: string, provider: ProviderId, now: number): Promise<{ runsLeft: number; runsPerDay: number; shareLeftUsd: number; shareUsd: number; dayResetAt: string; monthResetAt: string }> {
  await ensure(db);
  const policy = AGENT_INTELLIGENCE[agent];
  const runsPerDay = policy?.runsPerDay ?? 0;
  const shareUsd = policy?.monthlyUsd[provider] ?? 0;
  const runsToday = Number((await db.prepare("SELECT COUNT(DISTINCT run_id) AS n FROM intelligence_log WHERE agent = ? AND state <> 'denied' AND at >= ? AND live = 1").bind(agent, dayStart(now)).all<{ n: number }>()).results[0]?.n ?? 0);
  const mine = shareUsd > 0 ? await spent(db, monthStart(now), provider, agent) : 0;
  const d = new Date(now);
  return {
    runsLeft: Math.max(0, runsPerDay - runsToday),
    runsPerDay,
    shareLeftUsd: Math.max(0, shareUsd - mine),
    shareUsd,
    dayResetAt: new Date(Date.parse(dayStart(now)) + 86_400_000 + 60_000).toISOString(),
    monthResetAt: new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1, 0, 1)).toISOString(),
  };
}

function limitsFor(r: ReserveRequest, slot: ModelSlot) {
  const own = slot === "light" ? AGENT_INTELLIGENCE[r.agent]?.lightLimits : undefined;
  const tierMax = own ?? (slot === "light" ? { input: 8_000, output: 1_000 } : { input: 32_000, output: 4_000 });
  return { maxInputTokens: tierMax.input, maxOutputTokens: Math.min(r.maxOutputTokens, tierMax.output), maxSearches: MODE_RULES[r.mode].maxSearches, retries: MAX_RETRIES, retryWaitMs: RETRY_WAIT_MS };
}

async function prune(db: D1, now: number) {
  if (Math.random() > 0.05) return;
  await db.prepare("DELETE FROM intelligence_log WHERE at < ?").bind(new Date(now - KEEP_DAYS * 86_400_000).toISOString()).run();
}

// ── Report ──────────────────────────────────────────────────────────────────

export interface ReportRequest {
  id: string;
  outcome: "done" | "failed";
  /** The model the provider says answered. */
  model?: string;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  searches: number;
  attempts: number;
  /** A short provider error code or reason, never response text. */
  error?: string;
  /** Memory item ids the call used (retrieval) or wrote (retention). */
  memoryIds: string[];
}

export function parseReport(body: unknown): { ok: true; value: ReportRequest } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Expected a JSON object." };
  const b = body as Record<string, unknown>;
  if (typeof b.id !== "string" || !/^int_[a-f0-9]{20}$/.test(b.id)) return { ok: false, error: "id: the reservation id reserve returned." };
  if (b.outcome !== "done" && b.outcome !== "failed") return { ok: false, error: "outcome: done or failed." };
  const nums = [int(b.inputTokens ?? 0, 0, 1_000_000), int(b.cachedInputTokens ?? 0, 0, 1_000_000), int(b.outputTokens ?? 0, 0, 1_000_000), int(b.searches ?? 0, 0, 20), int(b.attempts ?? 1, 1, MAX_RETRIES + 1)];
  if (nums.some((n) => n === null)) return { ok: false, error: `Token counts must be whole numbers; attempts 1 to ${MAX_RETRIES + 1}.` };
  const ids = Array.isArray(b.memoryIds) ? b.memoryIds : [];
  if (ids.length > 20 || !ids.every((x) => typeof x === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(x))) return { ok: false, error: "memoryIds: up to 20 ids." };
  const [inputTokens, cachedInputTokens, outputTokens, searches, attempts] = nums as number[];
  return { ok: true, value: { id: b.id, outcome: b.outcome, model: clean(b.model, 80) || undefined, inputTokens, cachedInputTokens: Math.min(cachedInputTokens, inputTokens), outputTokens, searches, attempts, error: clean(b.error, 80) || undefined, memoryIds: ids as string[] } };
}

/** Closes a reservation with what the provider reported, and adds the usage to the API Usage tab. */
export async function report(env: GatewayEnv, r: ReportRequest, now = Date.now()): Promise<{ status: number; body: unknown; telemetry?: TelemetryEvent }> {
  const db = env.LIVE!;
  await ensure(db);
  const row = (await db.prepare("SELECT agent, provider, model, state, live, est_usd, at, run_id, mode, task_type FROM intelligence_log WHERE id = ?").bind(r.id).all<{ agent: string; provider: ProviderId; model: string; state: string; live: number; est_usd: number; at: string; run_id: string; mode: string; task_type: string }>()).results[0];
  if (!row) return { status: 404, body: { message: "No such reservation." } };
  if (row.state !== "reserved") return { status: 409, body: { message: `Already reported (${row.state}).` } };
  const price = priceOfModel(r.model ?? row.model) ?? priceOfModel(row.model);
  const cost = row.live ? costUsd(price, r.inputTokens, r.outputTokens, r.cachedInputTokens, r.searches) : 0;
  const notes: string[] = [];
  if (r.model && price?.model !== row.model && !r.model.startsWith(row.model)) notes.push(`answered by ${r.model}, reserved ${row.model}`);
  if (cost > row.est_usd + 0.000001) notes.push(`cost $${cost.toFixed(4)} over the $${row.est_usd.toFixed(4)} estimate`);
  const finished = new Date(now).toISOString();
  await db.prepare("UPDATE intelligence_log SET state = ?, cost_usd = ?, input_tokens = ?, output_tokens = ?, searches = ?, attempts = ?, error = ?, memory_ids = ?, finished_at = ?, reason = CASE WHEN ? = '' THEN reason ELSE substr(reason || '; ' || ?, 1, 300) END WHERE id = ? AND state = 'reserved'")
    .bind(r.outcome, cost, r.inputTokens, r.outputTokens, r.searches, r.attempts, r.error ?? null, r.memoryIds.length ? r.memoryIds.join(",") : null, finished, notes.join("; "), notes.join("; "), r.id)
    .run();
  if (row.live && (r.inputTokens > 0 || r.outputTokens > 0)) {
    const usage: UsageRecord = { id: `gateway:${r.id}`, at: finished, provider: row.provider, model: r.model ?? row.model, agent: row.agent, project: "khaneilcampbell/ai-ops-atlas", requests: r.attempts, input: r.inputTokens, output: r.outputTokens, cacheRead: r.cachedInputTokens, cacheWrite: 0, costUsd: cost, costKind: "estimated", source: "agent" };
    await storeUsage(db, [usage]);
  }
  const telemetry = fromGatewayCall({ id: r.id, agent: row.agent, runId: row.run_id, provider: row.provider, model: row.model, mode: row.mode, taskType: row.task_type, at: row.at, finishedAt: finished, live: row.live === 1 }, r, cost);
  return { status: 200, body: { id: r.id, state: r.outcome, costUsd: cost, notes }, telemetry };
}

// ── Summary for the signed-in page (API Usage, later) ───────────────────────

export interface GatewaySummary {
  month: string;
  stop: string | null;
  switches: SwitchState[];
  providers: { provider: ProviderId; spentUsd: number; atlasStopUsd: number; platformLimitUsd: number; leftUsd: number }[];
  agents: { agent: string; provider: ProviderId; spentUsd: number; budgetUsd: number; done: number; failed: number; denied: number }[];
  calls: { done: number; failed: number; denied: number; reserved: number; stale: number; dryRun: number };
  /** Every AI resource's state (src/intelligence/resources.ts), from switches and the newest real success. */
  resources: { id: string; name: string; state: ResourceState; reason: string; lastSuccessAt: string | null }[];
}

/** Gateway provider -> AI resource id in the registry. */
const PROVIDER_RESOURCE: Record<ProviderId, string> = { anthropic: "anthropic-api", openai: "openai-api", gemini: "gemini-api" };

/**
 * Intelligence Evolution Phase 4: the AI resource list fed by real evidence. A provider counts as
 * switched on only when its Pages variable is "on" and Atlas hasn't switched it off; "verified"
 * needs a live gateway call that finished "done" (src/intelligence/resources.ts VERIFIED_FOR_MS).
 */
export async function resourceStates(env: GatewayEnv, switches: SwitchState[], now = Date.now()): Promise<GatewaySummary["resources"]> {
  const db = env.LIVE!;
  const last = (await db.prepare("SELECT provider, MAX(COALESCE(finished_at, at)) AS at FROM intelligence_log WHERE live = 1 AND state = 'done' AND provider IS NOT NULL GROUP BY provider").all<{ provider: ProviderId; at: string }>()).results;
  const lastSuccessAt: Record<string, string> = {};
  for (const r of last) if (PROVIDER_RESOURCE[r.provider]) lastSuccessAt[PROVIDER_RESOURCE[r.provider]] = r.at;
  const enabled = switches.filter((x) => x.configured && x.enabled).map((x) => PROVIDER_BUDGETS[x.provider].enableVar);
  if (env.ATLAS_ENGINEERING_ENABLED?.trim().toLowerCase() === "on") enabled.push("ATLAS_ENGINEERING_ENABLED");
  return AI_RESOURCES.map((r) => {
    const st = resourceStatus(r, { enabled, lastSuccessAt }, now);
    return { id: r.id, name: r.name, state: st.state, reason: st.reason, lastSuccessAt: lastSuccessAt[r.id] ?? null };
  });
}

export async function summary(env: GatewayEnv, now = Date.now()): Promise<GatewaySummary> {
  const db = env.LIVE!;
  await ensure(db);
  const from = monthStart(now);
  const rows = (await db.prepare("SELECT agent, provider, state, live, est_usd, cost_usd, at FROM intelligence_log WHERE at >= ?").bind(from).all<{ agent: string; provider: ProviderId | null; state: string; live: number; est_usd: number; cost_usd: number | null; at: string }>()).results;
  const spend = (x: (typeof rows)[number]) => (!x.live ? 0 : x.state === "reserved" ? x.est_usd : x.state === "done" || x.state === "failed" ? (x.cost_usd ?? 0) : 0);
  const providers = PROVIDERS.map((p) => {
    const s = rows.filter((x) => x.provider === p).reduce((a, x) => a + spend(x), 0);
    const b = PROVIDER_BUDGETS[p];
    return { provider: p, spentUsd: round(s), atlasStopUsd: b.atlasStopUsd, platformLimitUsd: b.platformLimitUsd, leftUsd: round(Math.max(0, b.atlasStopUsd - s)) };
  });
  const agents = Object.entries(AGENT_INTELLIGENCE).flatMap(([agent, pol]) =>
    pol.providers.map((p) => {
      const mine = rows.filter((x) => x.agent === agent && x.live);
      const mp = mine.filter((x) => x.provider === p);
      return { agent, provider: p, spentUsd: round(mp.reduce((a, x) => a + spend(x), 0)), budgetUsd: pol.monthlyUsd[p] ?? 0, done: mp.filter((x) => x.state === "done").length, failed: mp.filter((x) => x.state === "failed").length, denied: mine.filter((x) => x.state === "denied").length };
    }),
  );
  const live = rows.filter((x) => x.live);
  const switches = await readSwitches(env);
  return {
    month: from.slice(0, 7),
    stop: await stopRefusal(db),
    switches,
    resources: await resourceStates(env, switches, now),
    providers,
    agents,
    calls: {
      done: live.filter((x) => x.state === "done").length,
      failed: live.filter((x) => x.state === "failed").length,
      denied: live.filter((x) => x.state === "denied").length,
      reserved: live.filter((x) => x.state === "reserved").length,
      stale: live.filter((x) => x.state === "reserved" && now - Date.parse(x.at) > RESERVATION_TTL_MS).length,
      dryRun: rows.length - live.length,
    },
  };
}

const round = (n: number) => Math.round(n * 10_000) / 10_000;

// ── HTTP ────────────────────────────────────────────────────────────────────

/** The gateway's own key when set, otherwise the existing n8n callback key. Only one is ever accepted. */
export const gatewayKey = (env: GatewayEnv): string | undefined => env.INTELLIGENCE_GATEWAY_TOKEN || env.N8N_BRIDGE_CALLBACK_TOKEN || undefined;

/** Providers whose n8n half (ops/intelligence-gateway/gateway.cjs) sends a hosted web search tool. */
const SEARCH_PROVIDERS = new Set<string>(["openai", "anthropic"]);

/** POST /api/hooks/intelligence/{reserve|report}: the n8n gateway credential. No Access session. */
export async function gatewayHook(req: Request, env: GatewayEnv, action: string, now = Date.now(), waitUntil?: (p: Promise<unknown>) => void, telemetryFetch?: typeof fetch): Promise<Response> {
  if (req.method !== "POST") return reply(405, { message: "Use POST." });
  const key = gatewayKey(env);
  if (!env.LIVE || !key) return reply(503, { message: "The intelligence gateway isn't set up on the site yet (LIVE binding, or INTELLIGENCE_GATEWAY_TOKEN / N8N_BRIDGE_CALLBACK_TOKEN missing). No model was called." });
  if (!bearerOk(req, key)) return reply(401, { message: "The key doesn't match the site's gateway key (INTELLIGENCE_GATEWAY_TOKEN, or N8N_BRIDGE_CALLBACK_TOKEN when that isn't set)." });
  const body = await jsonBody(req, MAX_BODY);
  if (body === null) return reply(400, { message: "Body isn't JSON, or is too large." });
  try {
    if (action === "reserve") {
      const p = parseReserve(body);
      if (!p.ok) return reply(400, { allow: false, reason: p.error });
      return reply(200, await reserve(env, p.value, now));
    }
    if (action === "report") {
      const p = parseReport(body);
      if (!p.ok) return reply(400, { message: p.error });
      const out = await report(env, p.value, now);
      // The redacted copy for observability goes after the reply; it can't change the answer.
      if (out.telemetry) observe(env, [out.telemetry], waitUntil, telemetryFetch);
      return reply(out.status, out.body);
    }
  } catch {
    // Fail closed, and never echo the error (it could carry a query or a value).
    return reply(503, { allow: false, reason: "The gateway couldn't check its limits, so no model is called." });
  }
  return reply(404, { message: "Use reserve or report." });
}

/** GET /api/intelligence: the month's gateway summary for the signed-in page (behind Access). */
export async function gatewaySummary(req: Request, env: GatewayEnv, now = Date.now()): Promise<Response> {
  if (req.method !== "GET") return reply(405, { message: "Use GET." });
  if (!env.LIVE) return reply(200, { configured: false });
  return reply(200, { configured: true, ...(await summary(env, now)) });
}
