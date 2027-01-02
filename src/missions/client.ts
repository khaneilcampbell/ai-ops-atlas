import { holdsSlot } from "./setAside";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { announceChange, onChange } from "../entities/changes";
import type { EntityKind } from "../entities/types";
import { actForApp, readForApp } from "../data/client";
import { RECEIPT_VERSION, type MissionReceipt } from "./receipt";
import type { AgentScorecard, WorkforceMetrics } from "../accountability/workforceScorecard";
import { isHostedWeb, isTauri } from "../lib/env";
import { parseSiteBrief, type SiteBrief } from "../commandCenter/briefing";
import { workKind } from "./departments";
import {
  TERMINAL_MISSION_STATES,
  type MissionDetail,
  type MissionLearning,
  type MissionMode,
  type MissionsOverview,
  type MissionTaskView,
  type MissionView,
} from "./types";

// Mission Control > Organizational Missions: the browser's view of the site's mission engine
// (/api/missions, behind Cloudflare Access). The Mac app reaches the same owner routes with its
// website sync key (/api/hooks/app/missions), after Touch ID for anything that decides something. Nothing here calls n8n or a model: the
// engine dispatches, checks every report and decides every state change.

export type MissionsState =
  | { state: "loading" }
  | { state: "off"; message: string }
  | { state: "not-configured"; message: string }
  | { state: "error"; message: string }
  | { state: "ready"; value: MissionsOverview };

export type DetailState =
  | { state: "loading" }
  | { state: "error"; message: string }
  | { state: "ready"; value: MissionDetail };

/** Moved to adapters.ts so the engine reads the same list. Re-exported for existing imports. */
export { LIVE_WORK } from "./adapters";
import { LIVE_WORK } from "./adapters";

/**
 * One-click objectives for the new-mission form. Each plans to Business Operations work only and
 * fits its budget: the words decide which departments Yusuf involves ("AI", "build" or "marketing"
 * pull in Engineering or Growth), so client.test.ts plans each one with the real planner.
 */
export const STARTERS: readonly { label: string; title: string; objective: string; budgetUsd: number }[] = [
  {
    label: "Competitor research",
    title: "Competitor research",
    objective: "Analyse competitors and alternatives to a reporting tool for small agencies.",
    budgetUsd: 1,
  },
  {
    label: "Market and competitors",
    title: "Market and competitor research",
    objective: "Research the market and competitors for a reporting tool for small agencies.",
    budgetUsd: 1.5,
  },
  {
    label: "Customer requirements",
    title: "Customer requirements",
    objective: "Research the market and draft customer requirements for a reporting tool for small agencies.",
    budgetUsd: 1.5,
  },
];

/** Work Atlas does itself (Yusuf's plan and report) or Khaneil decides: never sent to n8n. */
const inAtlas = (t: Pick<MissionTaskView, "work" | "kind">) =>
  t.kind === "approval_gate" || !!workKind(t.work)?.local;

/** Tasks of a live mission that would be sent to a department with no published step. */
export const notLiveYet = (m: Pick<MissionView, "mode" | "tasks">): MissionTaskView[] =>
  m.mode === "live" ? m.tasks.filter((t) => !inAtlas(t) && !LIVE_WORK.has(t.work)) : [];

const EVERY_MS = 60_000;

async function answerOf(r: Response): Promise<Record<string, unknown> & { message?: string }> {
  return ((await r.json().catch(() => null)) as (Record<string, unknown> & { message?: string }) | null) ?? {};
}

const failed = (e: unknown, seconds: number) =>
  e instanceof Error && e.name === "TimeoutError" ? `The site didn't answer within ${seconds} seconds.` : e instanceof Error ? e.message : String(e);

/** Mission buttons: the web page, and the Mac app (Touch ID, then its sync key; src-tauri live_owner_act). */
export const canRunMissions = (): boolean => isHostedWeb() || isTauri();

export async function fetchMissions(fetcher: typeof fetch = fetch, hosted = isHostedWeb(), app = isTauri(), ask?: (command: string, args?: Record<string, unknown>) => Promise<unknown>): Promise<MissionsState> {
  // The Mac app reads the same overview with its sync key (read-only); missions are still started,
  // approved and stopped on the web page (canRunMissions).
  if (app) {
    const r = await readForApp<MissionsOverview>("missions", ask);
    if (r.state !== "ready") return r.state === "off" ? { state: "off", message: `${r.message} Missions are started and approved on the Atlas web page.` } : r;
    if (!Array.isArray(r.value?.missions)) return { state: "error", message: "The site's answer wasn't a missions overview." };
    return r;
  }
  if (!hosted) return { state: "off", message: "Organizational missions run on the hosted Atlas web page." };
  const r = await fetcher("/api/missions/overview", { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000) });
  const body = await answerOf(r);
  if (r.status === 503) return { state: "not-configured", message: body.message ?? "The mission tables aren't set up yet." };
  if (!r.ok) return { state: "error", message: body.message ?? `The site answered ${r.status}.` };
  if (!Array.isArray(body.missions)) return { state: "error", message: "The site's answer wasn't a missions overview." };
  return { state: "ready", value: body as unknown as MissionsOverview };
}

export type LearningState = { state: "loading" } | { state: "off"; message: string } | { state: "error"; message: string } | { state: "ready"; value: MissionLearning };

/** What live missions taught Atlas (GET /api/missions/learning): scores, lessons to check, memory by type. */
export async function fetchMissionLearning(fetcher: typeof fetch = fetch, hosted = isHostedWeb(), app = isTauri(), ask?: (command: string, args?: Record<string, unknown>) => Promise<unknown>): Promise<LearningState> {
  let body: { message?: string } & Record<string, unknown>;
  if (app) {
    const r = await readForApp<Record<string, unknown>>("missions/learning", ask);
    if (r.state !== "ready") return r;
    body = r.value;
  } else {
    if (!hosted) return { state: "off", message: "Scores and lessons from live missions show on the hosted Atlas page and in the Mac app." };
    const r = await fetcher("/api/missions/learning", { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000) });
    body = await answerOf(r);
    if (r.status === 503) return { state: "off", message: body.message ?? "The database isn't reachable." };
    if (!r.ok) return { state: "error", message: body.message ?? `The site answered ${r.status}.` };
  }
  if (!Array.isArray(body.scores) || !Array.isArray(body.lessons) || typeof body.memory !== "object" || !body.memory)
    return { state: "error", message: "The site's answer wasn't mission learning." };
  return { state: "ready", value: body as unknown as MissionLearning };
}

/** Reads mission learning once, and again on refresh (after Verify or Dismiss). */
export function useMissionLearning(): { data: LearningState; refresh: () => void } {
  const [data, setData] = useState<LearningState>({ state: "loading" });
  const refresh = useCallback(() => {
    fetchMissionLearning()
      .then(setData)
      .catch((e: unknown) => setData({ state: "error", message: failed(e, 15) }));
  }, []);
  useEffect(refresh, [refresh]);
  return { data, refresh };
}

export async function fetchMission(id: string, fetcher: typeof fetch = fetch, app = isTauri(), ask?: (command: string, args?: Record<string, unknown>) => Promise<unknown>): Promise<DetailState> {
  let body: { message?: string } & Record<string, unknown>;
  if (app) {
    const r = await readForApp<Record<string, unknown>>(`missions/${id}`, ask);
    if (r.state !== "ready") return { state: "error", message: r.message };
    body = r.value;
  } else {
    const r = await fetcher(`/api/missions/${encodeURIComponent(id)}`, { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000) });
    body = await answerOf(r);
    if (!r.ok) return { state: "error", message: body.message ?? `The site answered ${r.status}.` };
  }
  if (!body.mission || !Array.isArray(body.events) || !Array.isArray(body.handoffs) || !Array.isArray(body.deliverables))
    return { state: "error", message: "The site's answer wasn't a mission." };
  return { state: "ready", value: body as unknown as MissionDetail };
}

export type ReceiptState = { state: "error"; message: string } | { state: "ready"; value: MissionReceipt };

/**
 * One mission's receipt (src/missions/receipt.ts), read only. The Mac app reads it with the website sync key
 * (/api/hooks/app/missions/<id>/receipt, no Touch ID: it changes nothing); the web page through Access.
 */
export async function fetchMissionReceipt(id: string, fetcher: typeof fetch = fetch, app = isTauri(), ask?: (command: string, args?: Record<string, unknown>) => Promise<unknown>): Promise<ReceiptState> {
  let body: { message?: string } & Record<string, unknown>;
  if (app) {
    const r = await readForApp<Record<string, unknown>>(`missions/${id}/receipt`, ask);
    if (r.state !== "ready") return { state: "error", message: r.message };
    body = r.value;
  } else {
    const r = await fetcher(`/api/missions/${encodeURIComponent(id)}/receipt`, { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000) });
    body = await answerOf(r);
    if (!r.ok) return { state: "error", message: body.message ?? `The site answered ${r.status}.` };
  }
  if (body.version !== RECEIPT_VERSION || typeof body.outcome !== "string" || !Array.isArray(body.actions) || !Array.isArray(body.reasons))
    return { state: "error", message: "The site's answer wasn't a mission receipt." };
  return { state: "ready", value: body as unknown as MissionReceipt };
}

/** The workforce scorecard's method tag (server/accountability/workforce.ts); another shape is refused. */
export const WORKFORCE_METHOD = "atlas-auto002@2";
export interface WorkforceReport {
  method: typeof WORKFORCE_METHOD;
  note: string;
  limitations: string[];
  metrics: WorkforceMetrics;
  agents: AgentScorecard[];
}
export type WorkforceState = { state: "error"; message: string } | { state: "ready"; value: WorkforceReport };

/**
 * The workforce scorecard (ATLAS-AUTO-002), read only. The Mac app reads it with the website sync key
 * (/api/hooks/app/missions/accountability/workforce, no Touch ID: it changes nothing); the web page through Access.
 */
export async function fetchWorkforceScorecard(fetcher: typeof fetch = fetch, app = isTauri(), ask?: (command: string, args?: Record<string, unknown>) => Promise<unknown>): Promise<WorkforceState> {
  let body: { message?: string } & Record<string, unknown>;
  if (app) {
    const r = await readForApp<Record<string, unknown>>("missions/accountability/workforce", ask);
    if (r.state !== "ready") return { state: "error", message: r.message };
    body = r.value;
  } else {
    const r = await fetcher("/api/missions/accountability/workforce", { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000) });
    body = await answerOf(r);
    if (!r.ok) return { state: "error", message: body.message ?? `The site answered ${r.status}.` };
  }
  if (body.method !== WORKFORCE_METHOD || !Array.isArray(body.agents) || !body.metrics || typeof body.metrics !== "object")
    return { state: "error", message: "The site's answer wasn't a workforce scorecard." };
  return { state: "ready", value: { ...(body as unknown as WorkforceReport), limitations: Array.isArray(body.limitations) ? (body.limitations as string[]) : [] } };
}

export type SiteBriefState = { state: "ready"; value: SiteBrief } | { state: "error"; message: string };

/**
 * The site's daily executive brief (ATLAS-CONT-001, GET /api/missions/brief), read only, for Today's
 * briefing (ATLAS-UX-005A). The Mac app reads it with the website sync key
 * (/api/hooks/app/missions/brief, no Touch ID: it changes nothing); the web page through Access.
 */
export async function fetchSiteBrief(fetcher: typeof fetch = fetch, app = isTauri(), ask?: (command: string, args?: Record<string, unknown>) => Promise<unknown>): Promise<SiteBriefState> {
  let body: unknown;
  if (app) {
    const r = await readForApp<Record<string, unknown>>("missions/brief", ask);
    if (r.state !== "ready") return { state: "error", message: r.message };
    body = r.value;
  } else {
    if (!isHostedWeb()) return { state: "error", message: "The daily brief is on the hosted Atlas page and in the Mac app." };
    const r = await fetcher("/api/missions/brief", { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000) });
    const a = await answerOf(r);
    if (!r.ok) return { state: "error", message: a.message ?? `The site answered ${r.status}.` };
    body = a;
  }
  const value = parseSiteBrief(body);
  return value ? { state: "ready", value } : { state: "error", message: "The site's answer wasn't a daily brief." };
}

/** The Touch ID prompt's wording for one mission route (the Mac app); "advance" and "tick" don't ask. */
export function missionReason(path: string): string {
  if (path === "missions") return "create an Atlas mission";
  const action = path.split("/").pop() ?? "";
  const words: Record<string, string> = { start: "start", pause: "pause", resume: "resume", cancel: "stop", accept: "accept", "close-partial": "close", retry: "retry a task in", "free-ai-only": "change the AI rule for" };
  return `${words[action] ?? action} this Atlas mission`;
}

async function post(path: string, body: unknown, fetcher: typeof fetch, app = isTauri(), ask?: (command: string, args?: Record<string, unknown>) => Promise<unknown>): Promise<{ ok: boolean; message: string }> {
  if (app) {
    const r = await actForApp(path === "missions" ? "missions" : `missions/${path}`, body ?? {}, missionReason(path), undefined, ask);
    if (r.ok) announceChange(MISSION_KINDS);
    return r.ok ? { ok: true, message: r.body.message ?? "Done." } : { ok: false, message: r.body.message ?? `The site answered ${r.status}.` };
  }
  const r = await fetcher(`/api/missions/${path}`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
    signal: AbortSignal.timeout(30_000),
  });
  const answer = await answerOf(r);
  if (r.ok) announceChange(MISSION_KINDS);
  return r.ok ? { ok: true, message: answer.message ?? "Done." } : { ok: false, message: answer.message ?? `The site answered ${r.status}.` };
}

/** Test hook: one mission POST as the Mac app sends it. */
export const postForTest = (path: string, body: unknown, fetcher: typeof fetch, ask: (command: string, args?: Record<string, unknown>) => Promise<unknown>) => post(path, body, fetcher, true, ask);

/**
 * Every new mission names its goal or says why it has none (UX-003A). The type makes a caller pick one,
 * so no screen can file a mission that silently counts toward nothing.
 */
export type MissionGoalLink =
  | { /** The goal it works towards (LS-001, BJR-001...). The engine refuses one that isn't active. */ goalCode: string; noGoalReason?: never }
  | { /** Why it serves no goal (8 to 300 characters), kept as its first constraint. */ noGoalReason: string; goalCode?: never };

export type NewMission = {
  objective: string;
  title?: string;
  mode: MissionMode;
  budgetUsd?: number;
  template?: string;
} & MissionGoalLink;

export const createMission = (m: NewMission, fetcher: typeof fetch = fetch) =>
  post(
    "missions",
    {
      objective: m.objective,
      mode: m.mode,
      ...(m.title ? { title: m.title } : {}),
      ...(m.budgetUsd ? { budgetUsd: m.budgetUsd } : {}),
      ...(m.template ? { template: m.template } : {}),
      ...(m.goalCode ? { goalCode: m.goalCode } : {}),
      ...(m.noGoalReason ? { noGoalReason: m.noGoalReason } : {}),
    },
    fetcher,
  );

export type MissionAction = "start" | "pause" | "resume" | "cancel" | "accept" | "close-partial" | "advance";
export const missionAction = (id: string, action: MissionAction, fetcher: typeof fetch = fetch) => post(`${encodeURIComponent(id)}/${action}`, {}, fetcher);
/** "Free AI only for this mission" on or off (ATLAS-CTRL-001 Phase 4). On holds every paid AI step; it never widens anything. */
export const setMissionFreeAiOnly = (id: string, on: boolean, fetcher: typeof fetch = fetch) => post(`${encodeURIComponent(id)}/free-ai-only`, { on }, fetcher);
export const retryMissionTask = (id: string, taskId: string, fetcher: typeof fetch = fetch) =>
  post(`${encodeURIComponent(id)}/tasks/${encodeURIComponent(taskId)}/retry`, {}, fetcher);
export const checkMissionsNow = (fetcher: typeof fetch = fetch) => post("tick", {}, fetcher);

/** What Khaneil can do with a mission in its current state. Mirrors the engine's own checks. */
export function missionButtons(m: Pick<MissionView, "state">): MissionAction[] {
  switch (m.state) {
    case "APPROVED":
      return ["start", "cancel"];
    case "RUNNING":
      return ["pause", "cancel"];
    case "PAUSED":
      return ["resume", "cancel"];
    case "REVIEW":
      return ["accept", "cancel"];
    case "BLOCKED":
      return ["close-partial", "cancel"];
    case "AWAITING_APPROVAL":
    case "DRAFT":
    case "PLANNING":
      return ["cancel"];
    default:
      return [];
  }
}

/** A task Khaneil can send round again: the engine allows it while the mission is running, blocked or in review. */
export const canRetry = (m: Pick<MissionView, "state">, t: Pick<MissionTaskView, "state">) =>
  (m.state === "RUNNING" || m.state === "BLOCKED" || m.state === "REVIEW") && (t.state === "failed" || t.state === "blocked");

/** The approvals this mission waits on: the mission itself, then each task or gate. */
export function pendingApprovals(m: MissionView): { approvalId: string; label: string; taskId: string | null }[] {
  const out: { approvalId: string; label: string; taskId: string | null }[] = [];
  if (m.state === "AWAITING_APPROVAL" && m.approvalId)
    out.push({ approvalId: m.approvalId, label: `Approve the mission (${m.mode === "live" ? `live, up to $${m.budgetUsd.toFixed(2)}` : "dry run, no cost"})`, taskId: null });
  for (const t of m.tasks)
    if (t.state === "awaiting_approval" && t.approvalId)
      out.push({
        approvalId: t.approvalId,
        label: t.kind === "approval_gate" ? t.title : `Let ${t.agentName} run "${t.title}"${m.mode === "live" ? ` (up to $${t.maxCostUsd.toFixed(2)})` : ""}`,
        taskId: t.id,
      });
  return out;
}

/** Columns for the execution graph: a task sits one column after its latest dependency. */
export function graphColumns<T extends Pick<MissionTaskView, "key" | "dependsOn">>(tasks: readonly T[]): T[][] {
  const by = new Map(tasks.map((t) => [t.key, t]));
  const memo = new Map<string, number>();
  const col = (k: string, seen: Set<string>): number => {
    if (memo.has(k)) return memo.get(k)!;
    if (seen.has(k)) return 0; // a cycle never passes the engine's plan check; don't loop if one did
    seen.add(k);
    let c = 0;
    for (const d of by.get(k)?.dependsOn ?? []) if (by.has(d)) c = Math.max(c, col(d, seen) + 1);
    seen.delete(k);
    memo.set(k, c);
    return c;
  };
  const cols: T[][] = [];
  for (const t of tasks) (cols[col(t.key, new Set())] ??= []).push(t);
  return cols.filter(Boolean);
}

export interface MissionsSummary {
  open: MissionView[];
  /** Open missions that hold a slot: a set-aside mission (src/missions/setAside.ts) stays open but frees its slot. */
  slotsUsed: number;
  closed: MissionView[];
  running: number;
  waiting: number;
  blocked: number;
  spentUsd: number;
  line: string;
}

/** Pure counts for the panel header. Same overview in, same numbers out. */
export function summariseMissions(o: MissionsOverview): MissionsSummary {
  const open = o.missions.filter((m) => !TERMINAL_MISSION_STATES.has(m.state));
  const closed = o.missions.filter((m) => TERMINAL_MISSION_STATES.has(m.state));
  const slotsUsed = open.filter((m) => holdsSlot(m)).length;
  const running = open.filter((m) => m.state === "RUNNING").length;
  const waiting = open.reduce((s, m) => s + pendingApprovals(m).length + (m.state === "REVIEW" ? 1 : 0), 0);
  const blocked = open.filter((m) => m.state === "BLOCKED").length;
  const spentUsd = Math.round(o.missions.reduce((s, m) => s + m.spentUsd, 0) * 100) / 100;
  const parts = [
    o.emergencyStop ? "Emergency stop is on" : null,
    `${open.length} open ${open.length === 1 ? "mission" : "missions"}`,
    running ? `${running} running` : null,
    waiting ? `${waiting} waiting for you` : null,
    blocked ? `${blocked} blocked` : null,
    o.live ? "Live missions on" : "Dry runs only",
  ].filter(Boolean);
  return { open, slotsUsed, closed, running, waiting, blocked, spentUsd, line: parts.join(" · ") };
}

/** Kinds a mission write can change; any notice for them makes every missions view read again. */
export const MISSION_KINDS: readonly EntityKind[] = ["mission", "task", "approval"];
const REFRESH_ON: readonly EntityKind[] = [...MISSION_KINDS, "objective", "goal"];

// One overview for every screen that shows missions (Mission Control, Organizational Missions,
// Objectives, the Intelligence Explorer, the command runtime), so they always agree. Read on first
// use, every minute while the window is visible and the hosted page is open, and after any change
// notice for missions, objectives or goals, from this window or another.
let missions: MissionsState = { state: "loading" };
const missionWatchers = new Set<() => void>();
let missionUsers = 0;
let missionTimer: ReturnType<typeof setInterval> | null = null;
let stopNotices: (() => void) | null = null;
let inFlight: Promise<void> | null = null;

function setMissions(next: MissionsState) {
  missions = next;
  missionWatchers.forEach((w) => w());
}

let readAgain = false;

/** Reads the overview once for every subscriber. A call made while a read is running doesn't start a
 *  second one at once; it makes one more read follow, so a change made mid-read is never missed. */
export function refreshMissions(fetcher: typeof fetch = fetch): Promise<void> {
  if (inFlight) {
    readAgain = true;
    return inFlight;
  }
  const read: Promise<void> = fetchMissions(fetcher)
    .then(setMissions, (e: unknown) => setMissions({ state: "error", message: failed(e, 15) }))
    .finally(() => {
      inFlight = null;
      if (readAgain) {
        readAgain = false;
        void refreshMissions(fetcher);
      }
    });
  inFlight = read;
  return read;
}

/** Starts the shared reads for one more subscriber; the returned function stops them for that one. */
export function watchMissions(fetcher: typeof fetch = fetch, hosted = isHostedWeb()): () => void {
  if (missionUsers++ === 0) {
    void refreshMissions(fetcher);
    stopNotices = onChange(REFRESH_ON, () => void refreshMissions(fetcher));
    if (hosted || isTauri()) missionTimer = setInterval(() => (typeof document === "undefined" || document.visibilityState === "visible") && void refreshMissions(fetcher), EVERY_MS);
  }
  return () => {
    if (--missionUsers > 0) return;
    if (missionTimer) clearInterval(missionTimer);
    missionTimer = null;
    stopNotices?.();
    stopNotices = null;
  };
}

export const missionsSnapshot = (): MissionsState => missions;
const subscribeMissions = (w: () => void) => {
  missionWatchers.add(w);
  return () => missionWatchers.delete(w);
};
const refreshShared = () => void refreshMissions();

/** The shared missions overview: the same answer on every screen, refreshed after each action. */
export function useMissions(): { data: MissionsState; refresh: () => void } {
  useEffect(() => watchMissions(), []);
  const data = useSyncExternalStore(subscribeMissions, missionsSnapshot, missionsSnapshot);
  return { data, refresh: refreshShared };
}

/** Test hook: back to a fresh page. */
export function resetMissionsForTest(): void {
  missions = { state: "loading" };
  missionWatchers.clear();
  missionUsers = 0;
  if (missionTimer) clearInterval(missionTimer);
  missionTimer = null;
  stopNotices?.();
  stopNotices = null;
  inFlight = null;
  readAgain = false;
}

/** One mission's history, handoffs and deliverables, read again whenever `version` changes. */
export function useMissionDetail(id: string | null, version: unknown): DetailState | null {
  const [data, setData] = useState<DetailState | null>(null);
  useEffect(() => {
    if (!id) return setData(null);
    let live = true;
    setData((d) => (d?.state === "ready" && d.value.mission.id === id ? d : { state: "loading" }));
    fetchMission(id)
      .then((d) => live && setData(d))
      .catch((e: unknown) => live && setData({ state: "error", message: failed(e, 15) }));
    return () => {
      live = false;
    };
  }, [id, version]);
  return data;
}

/** The workforce scorecard, read once when shown; refresh() reads it again. */
export function useWorkforceScorecard(): { data: WorkforceState | { state: "loading" }; refresh: () => void } {
  const [data, setData] = useState<WorkforceState | { state: "loading" }>({ state: "loading" });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    fetchWorkforceScorecard()
      .then((d) => live && setData(d))
      .catch((e: unknown) => live && setData({ state: "error", message: failed(e, 15) }));
    return () => {
      live = false;
    };
  }, [tick]);
  return { data, refresh: () => setTick((t) => t + 1) };
}

/** A mission's receipt, read again whenever the mission changes (its updatedAt), so it never shows an old outcome. */
export function useMissionReceipt(id: string | null, version: unknown): ReceiptState | { state: "loading" } | null {
  const [data, setData] = useState<ReceiptState | { state: "loading" } | null>(null);
  useEffect(() => {
    if (!id) return setData(null);
    let live = true;
    setData((d) => (d?.state === "ready" && d.value.missionId === id ? d : { state: "loading" }));
    fetchMissionReceipt(id)
      .then((d) => live && setData(d))
      .catch((e: unknown) => live && setData({ state: "error", message: failed(e, 15) }));
    return () => {
      live = false;
    };
  }, [id, version]);
  return data;
}

/**
 * Ask Atlas's AI fallback (server/missions/understandModel.ts): the department work Claude reads in a
 * request the word rules can't match. The Mac app (the main app) asks through the Rust shell with the
 * website sync key, without Touch ID since it changes nothing; the web page asks its own route. null
 * whenever there's no reading, so Atlas keeps its own question.
 */
export async function understandWithAi(text: string, fetcher: typeof fetch = fetch, hosted = isHostedWeb(), app = isTauri(), ask?: (command: string, args?: Record<string, unknown>) => Promise<unknown>): Promise<string[] | null> {
  const body = { text: text.slice(0, 600) };
  const workOf = (b: Record<string, unknown> | null) =>
    b?.state === "read" && Array.isArray(b.work) ? b.work.filter((w): w is string => typeof w === "string") : null;
  if (app) {
    const r = await actForApp("missions/understand", body, "read this request", undefined, ask);
    return r.ok ? workOf(r.body) : null;
  }
  if (!hosted) return null;
  try {
    const r = await fetcher("/api/missions/understand", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
    return r.ok ? workOf((await r.json().catch(() => null)) as Record<string, unknown> | null) : null;
  } catch {
    return null;
  }
}
