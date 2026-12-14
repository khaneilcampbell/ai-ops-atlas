import { useCallback, useEffect, useState } from "react";
import { isHostedWeb, isTauri } from "../lib/env";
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
// (/api/missions, behind Cloudflare Access). Only the hosted web page talks to it; the Mac app has
// no route to the engine and says where to go instead. Nothing here calls n8n or a model: the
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

export const canRunMissions = (): boolean => isHostedWeb();

export async function fetchMissions(fetcher: typeof fetch = fetch, hosted = isHostedWeb(), app = isTauri()): Promise<MissionsState> {
  if (app) return { state: "off", message: "Organizational missions run on the Atlas web page. Open it there to start, approve and follow them." };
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
export async function fetchMissionLearning(fetcher: typeof fetch = fetch, hosted = isHostedWeb()): Promise<LearningState> {
  if (!hosted) return { state: "off", message: "Scores and lessons from live missions show on the Atlas web page." };
  const r = await fetcher("/api/missions/learning", { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000) });
  const body = await answerOf(r);
  if (r.status === 503) return { state: "off", message: body.message ?? "The database isn't reachable." };
  if (!r.ok) return { state: "error", message: body.message ?? `The site answered ${r.status}.` };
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

export async function fetchMission(id: string, fetcher: typeof fetch = fetch): Promise<DetailState> {
  const r = await fetcher(`/api/missions/${encodeURIComponent(id)}`, { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000) });
  const body = await answerOf(r);
  if (!r.ok) return { state: "error", message: body.message ?? `The site answered ${r.status}.` };
  if (!body.mission || !Array.isArray(body.events) || !Array.isArray(body.handoffs) || !Array.isArray(body.deliverables))
    return { state: "error", message: "The site's answer wasn't a mission." };
  return { state: "ready", value: body as unknown as MissionDetail };
}

async function post(path: string, body: unknown, fetcher: typeof fetch): Promise<{ ok: boolean; message: string }> {
  const r = await fetcher(`/api/missions/${path}`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
    signal: AbortSignal.timeout(30_000),
  });
  const answer = await answerOf(r);
  return r.ok ? { ok: true, message: answer.message ?? "Done." } : { ok: false, message: answer.message ?? `The site answered ${r.status}.` };
}

export interface NewMission {
  objective: string;
  title?: string;
  mode: MissionMode;
  budgetUsd?: number;
  template?: string;
  /** The strategic objective it works towards (BJR-001...). The engine refuses one that isn't active. */
  goalCode?: string;
  /** Why it serves no goal, when no goal is picked. */
  noGoalReason?: string;
}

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
  return { open, closed, running, waiting, blocked, spentUsd, line: parts.join(" · ") };
}

/** Reads the overview on open, every minute while visible, and after each action. */
export function useMissions(): { data: MissionsState; refresh: () => void } {
  const [data, setData] = useState<MissionsState>({ state: "loading" });
  const refresh = useCallback(() => {
    fetchMissions()
      .then(setData)
      .catch((e: unknown) => setData({ state: "error", message: failed(e, 15) }));
  }, []);
  useEffect(() => {
    refresh();
    if (!isHostedWeb()) return;
    const t = setInterval(() => document.visibilityState === "visible" && refresh(), EVERY_MS);
    return () => clearInterval(t);
  }, [refresh]);
  return { data, refresh };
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
