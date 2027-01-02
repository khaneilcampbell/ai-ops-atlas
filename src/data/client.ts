import { useCallback, useEffect, useRef, useState } from "react";
import { announceChange, useRefreshOnChange } from "../entities/changes";
import { isHostedWeb, isTauri } from "../lib/env";
import type { LedgerState } from "../commerce/journey";
import type { PaymentTotals } from "../commerce/payments";
import type { DataHealth } from "./health";
import type { AgentMemory } from "./memory";
import type { LearningLedger } from "./learningLedger";
import type { AskAnswer, MemoryByAgent, MemoryCenter } from "./memoryIntel";
import type { DataOverview } from "./records";

// The Task Center's view of the Atlas database. The web page asks its own site (/api/data, behind
// Cloudflare Access); the Mac app asks the same site through its Rust shell with the website sync key
// it already keeps (/api/hooks/data-overview, read-only). The database password lives only in the
// site's Hyperdrive binding and never reaches the page or the app.

export type OverviewState =
  | { state: "loading" }
  | { state: "off"; message: string }
  | { state: "not-configured"; message: string }
  | { state: "error"; message: string }
  | { state: "ready"; value: DataOverview };

const EVERY_MS = 2 * 60_000;

async function answerOf(r: Response): Promise<{ message?: string } & Record<string, unknown>> {
  return ((await r.json().catch(() => null)) as ({ message?: string } & Record<string, unknown>) | null) ?? {};
}

/** Turns on approve / reject buttons: only the web page can decide (the Mac app's route is read-only). */
export const canDecide = (): boolean => isHostedWeb();
/** Reading memory (the Memory Intelligence Center, one agent's memory, Ask Memory): the web page, or the Mac app with its sync key. */
export const canReadMemory = (): boolean => isHostedWeb() || isTauri();
/** Verifying, disputing, correcting or retiring a memory: the web page, or the Mac app (Touch ID first). */
export const canReviewMemory = (): boolean => isHostedWeb() || isTauri();

export async function fetchOverview(fetcher: typeof fetch = fetch, ask: (command: string) => Promise<unknown> = invokeCommand): Promise<OverviewState> {
  if (isTauri()) return fetchOverviewForApp(ask);
  if (!isHostedWeb()) return { state: "off", message: "The database is read by the hosted Atlas page and the Mac app." };
  const r = await fetcher("/api/data/overview", { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000) });
  const body = await answerOf(r);
  if (r.status === 503) return { state: /isn't set up|Hyperdrive/.test(body.message ?? "") ? "not-configured" : "error", message: body.message ?? "The database isn't reachable." };
  if (!r.ok) return { state: "error", message: body.message ?? `The site answered ${r.status}.` };
  return { state: "ready", value: body as unknown as DataOverview };
}

export async function invokeCommand(command: string): Promise<unknown> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke(command);
}

/** The Mac app: the site answers with the same overview, or `null` when website sync is off. */
export async function fetchOverviewForApp(ask: (command: string) => Promise<unknown>): Promise<OverviewState> {
  try {
    const value = await ask("live_data_overview");
    if (value == null) return { state: "off", message: "The Mac app reads the database through website sync. Turn it on in Settings → Website sync." };
    return { state: "ready", value: value as DataOverview };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return { state: /ATLAS_DB|Hyperdrive/.test(message) ? "not-configured" : "error", message };
  }
}

/** Reads the overview on open, every two minutes while visible, and after each decision. */
export function useDataOverview(enabled = true): { data: OverviewState; refresh: () => void } {
  const [data, setData] = useState<OverviewState>({ state: "loading" });
  const refresh = useCallback(() => {
    fetchOverview()
      .then(setData)
      .catch((e: unknown) => setData({ state: "error", message: e instanceof Error && e.name === "TimeoutError" ? "The site didn't answer within 15 seconds." : e instanceof Error ? e.message : String(e) }));
  }, []);
  useEffect(() => {
    if (!enabled) return;
    refresh();
    if (!isHostedWeb() && !isTauri()) return;
    const t = setInterval(() => document.visibilityState === "visible" && refresh(), EVERY_MS);
    return () => clearInterval(t);
  }, [refresh, enabled]);
  useRefreshOnChange(["approval", "memory", "run"], refresh, enabled);
  return { data, refresh };
}

/** Approve and reject buttons on approval requests: the web page, and the Mac app after Touch ID. */
export const canDecideApprovals = (): boolean => isHostedWeb() || isTauri();

/** Approve or reject one pending request. The key makes a double click count once. On the Mac, Touch ID comes first. */
export async function decide(id: string, decision: "approve" | "reject", fetcher: typeof fetch = fetch, app = isTauri(), ask?: Ask): Promise<{ ok: boolean; message: string }> {
  if (app) {
    const r = await actForApp(`approvals/${id}/decision`, { decision }, `${decision} this Atlas request`, `decide-${id}-${decision}`, ask);
    if (!r.ok) return { ok: false, message: r.body.message ?? `The site answered ${r.status}.` };
    announceChange(["approval"]);
    return { ok: true, message: decision === "approve" ? "Approved." : "Rejected." };
  }
  const r = await fetcher(`/api/data/approvals/${encodeURIComponent(id)}/decision`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json", "idempotency-key": `decide-${id}-${decision}` },
    body: JSON.stringify({ decision }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = await answerOf(r);
  if (!r.ok) return { ok: false, message: body.message ?? `The site answered ${r.status}.` };
  announceChange(["approval"]);
  return { ok: true, message: decision === "approve" ? "Approved." : "Rejected." };
}

/** Khaneil marks one waiting database task finished or closes it (web page only). Setting the status back reopens it. */
export async function setTaskStatus(id: string, status: "completed" | "cancelled", fetcher: typeof fetch = fetch): Promise<{ ok: boolean; message: string }> {
  const r = await fetcher("/api/data/records/tasks", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json", "idempotency-key": `task-${id}-${status}` },
    body: JSON.stringify({ id, fields: { status } }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = await answerOf(r);
  if (!r.ok) return { ok: false, message: body.message ?? `The site answered ${r.status}.` };
  return { ok: true, message: status === "completed" ? "Marked done." : "Closed." };
}

export type AgentMemoryState = { state: "loading" } | { state: "off"; message: string } | { state: "error"; message: string } | { state: "ready"; value: AgentMemory };

/** One agent's database memory, runs and performance. The Mac app reads the same answer with its sync key. */
export async function fetchAgentMemory(agentId: string, fetcher: typeof fetch = fetch, app = isTauri(), ask?: Ask): Promise<AgentMemoryState> {
  if (app) return readForApp<AgentMemory>(`memory/agents/${agentId}`, ask);
  if (!isHostedWeb()) return { state: "off", message: "Database memory shows on the hosted Atlas page and in the Mac app." };
  const r = await fetcher(`/api/data/memory/agents/${encodeURIComponent(agentId)}`, { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000) });
  const body = await answerOf(r);
  if (r.status === 503) return { state: "off", message: body.message ?? "The database isn't reachable." };
  if (!r.ok) return { state: "error", message: body.message ?? `The site answered ${r.status}.` };
  return { state: "ready", value: body as unknown as AgentMemory };
}

export function useAgentMemory(agentId: string): AgentMemoryState {
  const [data, setData] = useState<AgentMemoryState>({ state: "loading" });
  // A memory change anywhere (a review here, another window, an agent's report) reads it again.
  const [round, setRound] = useState(0);
  const again = useCallback(() => setRound((n) => n + 1), []);
  useRefreshOnChange(["memory"], again);
  const shown = useRef<string | null>(null);
  useEffect(() => {
    let live = true;
    if (shown.current !== agentId) setData({ state: "loading" });
    shown.current = agentId;
    fetchAgentMemory(agentId)
      .then((d) => live && setData(d))
      .catch((e: unknown) => live && setData({ state: "error", message: e instanceof Error ? e.message : String(e) }));
    return () => {
      live = false;
    };
  }, [agentId, round]);
  return data;
}

/** Khaneil verifies, disputes or retires one memory. The key makes a double click count once. */
export async function reviewMemory(id: string, action: "verify" | "dispute" | "retire", fetcher: typeof fetch = fetch, note?: string, app = isTauri(), ask?: Ask): Promise<{ ok: boolean; message: string }> {
  const payload = action === "retire" ? { action, note: note ?? "Retired from the Task Center" } : { action };
  const sent = await sendReview(id, payload, `review-${id}-${action}`, action === "verify" ? "verify a memory" : action === "dispute" ? "mark a memory wrong" : "retire a memory", fetcher, app, ask);
  if (!sent.ok) return sent;
  announceChange(["memory"]);
  return { ok: true, message: action === "verify" ? "Verified." : action === "dispute" ? "Marked wrong." : "Retired." };
}

export type MemoryCenterState = { state: "loading" } | { state: "off"; message: string } | { state: "error"; message: string } | { state: "ready"; value: MemoryCenter; readAt: number };

/** The Memory Intelligence Center (GET /api/data/memory/center, Khaneil only). The Mac app reads it with its sync key. */
export async function fetchMemoryCenter(fetcher: typeof fetch = fetch, app = isTauri(), ask?: Ask): Promise<MemoryCenterState> {
  if (app) {
    const r = await readForApp<MemoryCenter>("memory/center", ask);
    return r.state === "ready" ? { state: "ready", value: r.value, readAt: Date.now() } : r;
  }
  if (!isHostedWeb()) return { state: "off", message: "The Memory Intelligence Center shows on the hosted Atlas page and in the Mac app." };
  const r = await fetcher("/api/data/memory/center", { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000) });
  const body = await answerOf(r);
  if (r.status === 503) return { state: "off", message: body.message ?? "The database isn't reachable." };
  if (!r.ok) return { state: "error", message: body.message ?? `The site answered ${r.status}.` };
  return { state: "ready", value: body as unknown as MemoryCenter, readAt: Date.now() };
}

export type LearningLedgerState = { state: "loading" } | { state: "off"; message: string } | { state: "error"; message: string } | { state: "ready"; value: LearningLedger; readAt: number };

/** The learning ledger (GET /api/data/memory/learning, Khaneil only): every lesson from mission to measured result. The Mac app reads it with its sync key. */
export async function fetchLearningLedger(fetcher: typeof fetch = fetch, app = isTauri(), ask?: Ask): Promise<LearningLedgerState> {
  if (app) {
    const r = await readForApp<LearningLedger>("memory/learning", ask);
    return r.state === "ready" ? { state: "ready", value: r.value, readAt: Date.now() } : r;
  }
  if (!isHostedWeb()) return { state: "off", message: "The learning ledger shows on the hosted Atlas page and in the Mac app." };
  const r = await fetcher("/api/data/memory/learning", { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000) });
  const body = await answerOf(r);
  if (r.status === 503) return { state: "off", message: body.message ?? "The database isn't reachable." };
  if (!r.ok) return { state: "error", message: body.message ?? `The site answered ${r.status}.` };
  return { state: "ready", value: body as unknown as LearningLedger, readAt: Date.now() };
}

/** Reads the center when `open` turns true, and again on refresh. */
export function useMemoryCenter(open: boolean): { data: MemoryCenterState; refresh: () => void } {
  const [data, setData] = useState<MemoryCenterState>({ state: "loading" });
  const refresh = useCallback(() => {
    fetchMemoryCenter()
      .then(setData)
      .catch((e: unknown) => setData({ state: "error", message: e instanceof Error && e.name === "TimeoutError" ? "The site didn't answer within 15 seconds." : e instanceof Error ? e.message : String(e) }));
  }, []);
  useEffect(() => {
    if (open) refresh();
  }, [open, refresh]);
  useRefreshOnChange(["memory"], refresh, open);
  return { data, refresh };
}

/** Reads the learning ledger when `open` turns true, after any memory change, and on refresh. */
export function useLearningLedger(open: boolean): { data: LearningLedgerState; refresh: () => void } {
  const [data, setData] = useState<LearningLedgerState>({ state: "loading" });
  const refresh = useCallback(() => {
    fetchLearningLedger()
      .then(setData)
      .catch((e: unknown) => setData({ state: "error", message: e instanceof Error && e.name === "TimeoutError" ? "The site didn't answer within 15 seconds." : e instanceof Error ? e.message : String(e) }));
  }, []);
  useEffect(() => {
    if (open) refresh();
  }, [open, refresh]);
  useRefreshOnChange(["memory"], refresh, open);
  return { data, refresh };
}

/** Ask Memory: an answer built only from stored memories the page may read. */
export async function askMemoryRemote(q: string, fetcher: typeof fetch = fetch, app = isTauri(), ask?: Ask): Promise<{ ok: true; value: AskAnswer } | { ok: false; message: string }> {
  if (app) {
    const r = await readForApp<AskAnswer>(`memory/ask?${appQuery({ q })}`, ask);
    return r.state === "ready" ? { ok: true, value: r.value } : { ok: false, message: r.message };
  }
  const r = await fetcher(`/api/data/memory/ask?q=${encodeURIComponent(q)}`, { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000) });
  const body = await answerOf(r);
  if (!r.ok) return { ok: false, message: body.message ?? `The site answered ${r.status}.` };
  return { ok: true, value: body as unknown as AskAnswer };
}

/** Correct a memory: a new verified row replaces it, and the old text stays on record. */
export async function correctMemory(id: string, fix: { title?: string; content?: string; note?: string }, fetcher: typeof fetch = fetch, app = isTauri(), ask?: Ask): Promise<{ ok: boolean; message: string }> {
  const sent = await sendReview(id, { action: "revise", ...fix }, `revise-${id}-${Date.now()}`, "correct a memory", fetcher, app, ask);
  return sent.ok ? { ok: true, message: "Corrected. The old version stays on record." } : sent;
}

/** One memory review, on the page's owner route or, in the Mac app, through the Rust shell (Touch ID, then the sync key). */
async function sendReview(id: string, payload: unknown, key: string, reason: string, fetcher: typeof fetch, app: boolean, ask?: Ask): Promise<{ ok: true } | { ok: false; message: string }> {
  if (app) {
    const r = await actForApp(`memory/${id}/review`, payload, reason, key, ask);
    return r.ok ? { ok: true } : { ok: false, message: r.body.message ?? `The site answered ${r.status}.` };
  }
  const r = await fetcher(`/api/data/memory/${encodeURIComponent(id)}/review`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json", "idempotency-key": key },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15_000),
  });
  const body = await answerOf(r);
  return r.ok ? { ok: true } : { ok: false, message: body.message ?? `The site answered ${r.status}.` };
}

export type DataHealthState = { state: "loading" } | { state: "off"; message: string } | { state: "error"; message: string } | { state: "ready"; value: DataHealth };

/** The kinds of owner read the Mac app may make with its sync key (src-tauri live.rs app_read_path). */
export type AppRead =
  | "health"
  | "memory"
  | "memory/center"
  | "memory/learning"
  | "memory/intake"
  | `memory/agents/${string}`
  | `memory/ask?${string}`
  | `memory/search?${string}`
  | "ops/control"
  | "ops/autonomy"
  | `agents/config?${string}`
  | `revenue?${string}`
  | "runtime"
  | "limits"
  | "missions"
  | `missions/${string}`
  | "executive"
  | "engineering"
  | `engineering/requests?${string}`;

type Ask = (command: string, args?: Record<string, unknown>) => Promise<unknown>;

/**
 * One of Khaneil's actions from the Mac app (src-tauri live.rs live_owner_act): the Rust shell checks
 * the path against its fixed list, asks for Touch ID when the action decides something, then sends it
 * to /api/hooks/app/<path> with the website sync key. `reason` is the Touch ID prompt's wording.
 */
export async function actForApp(path: string, body: unknown, reason: string, idempotencyKey?: string, ask: Ask = invokeWith): Promise<{ ok: boolean; status: number; body: { message?: string } & Record<string, unknown> }> {
  try {
    const out = (await ask("live_owner_act", { path, body: body ?? {}, reason, idempotencyKey: idempotencyKey ?? null })) as { status: number; body: unknown } | null;
    if (out == null) return { ok: false, status: 0, body: { message: "Turn on website sync in Settings → Website sync to do this from the Mac app." } };
    const b = (out.body && typeof out.body === "object" ? out.body : {}) as { message?: string } & Record<string, unknown>;
    return { ok: out.status >= 200 && out.status < 300, status: out.status, body: b };
  } catch (e) {
    return { ok: false, status: 0, body: { message: e instanceof Error ? e.message : String(e) } };
  }
}

/** A query string the Rust shell accepts (live.rs safe_query): every value percent-encoded, unreserved characters only. */
export const appQuery = (params: Record<string, string>): string =>
  Object.entries(params)
    .map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`)
    .join("&");

/**
 * One of Khaneil's own changes: the page's owner route on the web page or, in the Mac app, the same
 * change through the Rust shell (Touch ID, then the website sync key to /api/hooks/app/<appPath>).
 */
export async function ownerPost(webPath: string, appPath: string, body: unknown, key: string, reason: string, fetcher: typeof fetch = fetch, app = isTauri(), ask?: Ask, timeoutMs = 15_000): Promise<{ ok: boolean; status: number; body: { message?: string } & Record<string, unknown> }> {
  if (app) return actForApp(appPath, body, reason, key, ask);
  const r = await fetcher(webPath, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "idempotency-key": key }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
  return { ok: r.ok, status: r.status, body: await answerOf(r) };
}

/**
 * One of the Mac app's read-only owner reads, through its Rust shell (live_owner_read, which calls
 * /api/hooks/app/<kind> with the website sync key). `off` when website sync isn't set up on this Mac.
 */
export async function readForApp<T>(kind: AppRead, ask: Ask = invokeWith): Promise<{ state: "ready"; value: T } | { state: "off"; message: string } | { state: "error"; message: string }> {
  try {
    const value = await ask("live_owner_read", { kind });
    if (value == null) return { state: "off", message: "The Mac app reads this through website sync. Turn it on in Settings → Website sync." };
    return { state: "ready", value: value as T };
  } catch (e) {
    return { state: "error", message: e instanceof Error ? e.message : String(e) };
  }
}

async function invokeWith(command: string, args?: Record<string, unknown>): Promise<unknown> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke(command, args);
}

/** The data health baseline (GET /api/data/health, Khaneil only). The Mac app reads the same answer with its sync key. */
export async function fetchDataHealth(fetcher: typeof fetch = fetch, app = isTauri(), ask?: (command: string, args?: Record<string, unknown>) => Promise<unknown>): Promise<DataHealthState> {
  if (app) return readForApp<DataHealth>("health", ask);
  if (!isHostedWeb()) return { state: "off", message: "Data health shows on the hosted Atlas page." };
  const r = await fetcher("/api/data/health", { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000) });
  const body = await answerOf(r);
  if (r.status === 503) return { state: "off", message: body.message ?? "The database isn't reachable." };
  if (!r.ok) return { state: "error", message: body.message ?? `The site answered ${r.status}.` };
  return { state: "ready", value: body as unknown as DataHealth };
}

/** Reads data health once when `open` first turns true, and again on `refresh`. */
export function useDataHealth(open: boolean): { data: DataHealthState; refresh: () => void } {
  const [data, setData] = useState<DataHealthState>({ state: "loading" });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!open) return;
    let live = true;
    setData({ state: "loading" });
    fetchDataHealth()
      .then((d) => live && setData(d))
      .catch((e: unknown) => live && setData({ state: "error", message: e instanceof Error ? e.message : String(e) }));
    return () => {
      live = false;
    };
  }, [open, tick]);
  const refresh = useCallback(() => setTick((t) => t + 1), []);
  useRefreshOnChange(["memory", "approval", "run"], refresh, open);
  return { data, refresh };
}

export type MemoryByAgentState = { state: "loading" } | { state: "off"; message: string } | { state: "error"; message: string } | { state: "ready"; value: MemoryByAgent };

/**
 * Live memory counts per agent (GET /api/data/memory/by-agent, Khaneil only), no memory text. The
 * Mac app reads the same answer with its sync key. Intel's graph uses it to show who writes memory.
 */
export async function fetchMemoryByAgent(fetcher: typeof fetch = fetch, app = isTauri(), ask?: (command: string, args?: Record<string, unknown>) => Promise<unknown>): Promise<MemoryByAgentState> {
  if (app) return readForApp<MemoryByAgent>("memory", ask);
  if (!isHostedWeb()) return { state: "off", message: "Memory records show on the hosted Atlas page." };
  const r = await fetcher("/api/data/memory/by-agent", { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000) });
  const body = await answerOf(r);
  if (r.status === 503) return { state: "off", message: body.message ?? "The database isn't reachable." };
  if (!r.ok) return { state: "error", message: body.message ?? `The site answered ${r.status}.` };
  if (!Array.isArray(body.agents)) return { state: "error", message: "The site's answer wasn't memory counts." };
  return { state: "ready", value: body as unknown as MemoryByAgent };
}

/** Reads memory counts when `open` turns true, again on `refresh`, and after any memory change. */
export function useMemoryByAgent(open: boolean): { data: MemoryByAgentState; refresh: () => void } {
  const [data, setData] = useState<MemoryByAgentState>({ state: "loading" });
  const refresh = useCallback(() => {
    fetchMemoryByAgent()
      .then(setData)
      .catch((e: unknown) => setData({ state: "error", message: e instanceof Error ? e.message : String(e) }));
  }, []);
  useEffect(() => {
    if (open) refresh();
  }, [open, refresh]);
  useRefreshOnChange(["memory"], refresh, open);
  return { data, refresh };
}

/**
 * The Stripe-verified payment ledger (atlas.commerce_payments) since `since`, for the revenue Journey
 * card on Business > Overview. The Mac app reads the same totals with its sync key.
 */
export async function fetchCommercePayments(since: string, fetcher: typeof fetch = fetch, app = isTauri(), ask?: Ask): Promise<LedgerState> {
  const q = new URLSearchParams({ since, until: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10) });
  if (app) {
    const r = await readForApp<{ totals: PaymentTotals }>(`revenue?${appQuery(Object.fromEntries(q))}`, ask);
    return r.state === "ready" ? { state: "ready", totals: r.value.totals } : r;
  }
  if (!isHostedWeb()) return { state: "off", message: "Verified revenue shows on the hosted Atlas page and in the Mac app." };
  const r = await fetcher(`/api/data/commerce-payments?${q}`, { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000) });
  const body = await answerOf(r);
  if (r.status === 503) return { state: "off", message: body.message ?? "The payment ledger isn't reachable." };
  if (!r.ok) return { state: "error", message: body.message ?? `The site answered ${r.status}.` };
  return { state: "ready", totals: (body as unknown as { totals: PaymentTotals }).totals };
}

export function useCommercePayments(since: string): LedgerState {
  const [data, setData] = useState<LedgerState>({ state: "loading" });
  useEffect(() => {
    let live = true;
    fetchCommercePayments(since)
      .then((d) => live && setData(d))
      .catch((e: unknown) => live && setData({ state: "error", message: e instanceof Error && e.name === "TimeoutError" ? "The site didn't answer within 15 seconds." : e instanceof Error ? e.message : String(e) }));
    return () => { live = false; };
  }, [since]);
  return data;
}
