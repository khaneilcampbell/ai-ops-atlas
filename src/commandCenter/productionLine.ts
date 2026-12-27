// Atlas's production line on Mission Control Overview (Khaneil picked design A, 2026-12-17).
// Every mission moves through the same seven stages: goal, plan, approve, run, review, deliver,
// learn. This reads the records that already own each stage (atlas.goals through Compass, the
// missions and their steps) and says how much sits in each one, what is running now, and what
// looks off. Nothing is stored or invented: a stage whose source can't be read here says so.

import type { CardMission, MissionTaskView, MissionView } from "../missions/types";
import { TERMINAL_MISSION_STATES, TERMINAL_TASK_STATES } from "../missions/types";
import type { StoredGoalRow } from "../strategy/stored";
import type { PendingApprovalRow } from "../strategy/decisions";
import type { DecisionView } from "../decisions/types";
import type { Source } from "./today";
import { formatDateTime } from "../lib/timezone";

export type StageId = "goal" | "plan" | "approve" | "run" | "review" | "deliver" | "learn";

export interface Stage {
  id: StageId;
  label: string;
  /** null when the stage's source can't be read here. */
  count: number | null;
  note: string;
  /** Work is moving through this stage right now. */
  live: boolean;
}

export type Segment = "done" | "active" | "todo" | "bad";

export interface RunningMission {
  id: string;
  code: string;
  title: string;
  state: MissionView["state"];
  /** What the mission is doing now, in one line. */
  headline: string;
  segments: Segment[];
  done: number;
  total: number;
  active: number;
  /** The steps still to come, by title. */
  remaining: string[];
  spent: number;
  budget: number;
  /** Spent so far plus what the unfinished steps may still cost (each step's cap minus its spend). */
  projected: number;
  /** The next place Khaneil is needed, or null when the mission needs nothing from him. */
  nextForYou: { title: string; stepsAway: number } | null;
  /** The mission as the truth words read it (UX-003): word and reason come from goalCard missionLine. */
  card: CardMission;
}

export type WatchKind = "Cost" | "Budget" | "Stalled" | "Retrying" | "Blocked";

export interface Watchout {
  id: string;
  kind: WatchKind;
  /** Cost and budget overruns, blocked steps: worth a look today. */
  serious: boolean;
  title: string;
  detail: string;
  missionId: string;
}

export interface ProductionLine {
  stages: Stage[];
  running: RunningMission[];
  watchouts: Watchout[];
  missing: string[];
  /** Decisions waiting on Khaneil's approval, so the Approve stage can open them first. */
  waitingDecisions: number;
}

export interface LineInputs {
  now: Date;
  goals: Source<StoredGoalRow>;
  missions: Source<MissionView>;
  approvals: Source<PendingApprovalRow>;
  /** Decisions: the ones awaiting approval wait on Khaneil, as in Today's "What needs you". */
  decisions: Source<DecisionView>;
  /** GitHub re-run proposals waiting in "Awaiting your approval". */
  reruns: number;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** A step still running after this long is called stalled. Real steps finish in minutes. */
export const STALLED_AFTER_HOURS = 2;
/** A step that has been tried this many times without finishing is worth a look. */
export const RETRY_WARN = 3;
/** Share of the budget after which a live mission gets a watch-out. */
export const BUDGET_WARN = 0.85;

const LIVE = new Set<MissionView["state"]>(["APPROVED", "RUNNING", "BLOCKED", "PAUSED", "REVIEW"]);
const ACTIVE_TASK = new Set<MissionTaskView["state"]>(["ready", "dispatching", "running"]);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const money = (v: number) => `$${v.toFixed(2)}`;
const open = (t: MissionTaskView) => !TERMINAL_TASK_STATES.has(t.state);
/** A step that has started work: running now, or a retry waiting on the heartbeat. */
const working = (t: MissionTaskView) => ACTIVE_TASK.has(t.state) || (t.state === "pending" && t.attempts > 0);

function segment(t: MissionTaskView): Segment {
  if (t.state === "completed" || t.state === "skipped") return "done";
  if (t.state === "failed" || t.state === "blocked") return "bad";
  if (working(t) || t.state === "awaiting_approval") return "active";
  return "todo";
}

export function runningMission(m: MissionView): RunningMission {
  const tasks = m.tasks;
  const doing = tasks.filter((t) => working(t) || t.state === "awaiting_approval");
  const waiting = tasks.filter(open);
  const gateIndex = waiting.findIndex((t) => t.kind === "approval_gate" || t.state === "awaiting_approval");
  const projected = m.spentUsd + waiting.reduce((s, t) => s + Math.max(0, t.maxCostUsd - t.costUsd), 0);
  const nextForYou =
    m.state === "REVIEW" || m.state === "AWAITING_APPROVAL"
      ? { title: m.state === "REVIEW" ? "Accept or send back the result" : "Approve the plan", stepsAway: 0 }
      : gateIndex >= 0
        ? { title: waiting[gateIndex].title, stepsAway: gateIndex }
        : waiting.length
          ? { title: "Accept the finished mission in Review", stepsAway: waiting.length }
          : null;
  const headline =
    m.state === "BLOCKED" || m.state === "PAUSED"
      ? `${m.state === "BLOCKED" ? "Blocked" : "Paused"}${m.stateReason ? `: ${m.stateReason}` : ""}`
      : m.state === "REVIEW"
        ? "Finished and waiting for your review"
        : m.state === "APPROVED"
          ? "Approved, starting on the next heartbeat"
          : doing.length
            ? `${doing.map((t) => t.title).slice(0, 2).join(" · ")}${doing.length > 2 ? ` and ${doing.length - 2} more` : ""}`
            : "Waiting for the next heartbeat";
  return {
    card: { id: m.id, code: m.code, title: m.title, state: m.state, goalId: m.goalId, createdAt: m.createdAt, progress: m.progress, budgetUsd: m.budgetUsd, spentUsd: m.spentUsd, mode: m.mode },    id: m.id,
    code: m.code,
    title: m.title,
    state: m.state,
    headline,
    segments: tasks.map(segment),
    done: tasks.filter((t) => t.state === "completed" || t.state === "skipped").length,
    total: tasks.length,
    active: doing.length,
    remaining: waiting.filter((t) => !doing.includes(t)).map((t) => t.title),
    spent: m.spentUsd,
    budget: m.budgetUsd,
    projected: Math.round(projected * 100) / 100,
    nextForYou,
  };
}

/** What looks off in the live missions: overspent steps and budgets, stalls, retries, blocks. */
export function watchouts(missions: readonly MissionView[], now: Date): Watchout[] {
  const out: Watchout[] = [];
  for (const m of missions) {
    if (!LIVE.has(m.state)) continue;
    const over = m.tasks.filter((t) => t.maxCostUsd > 0 && t.costUsd > t.maxCostUsd + 0.005);
    if (over.length) {
      out.push({
        id: `cost:${m.id}`,
        kind: "Cost",
        serious: true,
        title: `${m.code}: ${over.length === 1 ? "1 step went over its cost cap" : `${over.length} steps went over their cost caps`}`,
        detail: over.map((t) => `${t.title} ${money(t.costUsd)} of ${money(t.maxCostUsd)}${t.attempts > 1 ? ` (${plural(t.attempts, "try", "tries")})` : ""}`).join(" · "),
        missionId: m.id,
      });
    }
    if (m.budgetUsd > 0 && m.spentUsd >= m.budgetUsd * BUDGET_WARN) {
      out.push({ id: `budget:${m.id}`, kind: "Budget", serious: true, title: `${m.code} has used ${Math.round((m.spentUsd / m.budgetUsd) * 100)}% of its budget`, detail: `${money(m.spentUsd)} of ${money(m.budgetUsd)} · ${plural(m.tasks.filter(open).length, "step")} still to run`, missionId: m.id });
    }
    // A step already listed for its cost isn't listed again for its retries; the cost line shows the tries.
    for (const t of m.tasks) {
      if (t.state === "blocked" || t.state === "failed") {
        out.push({ id: `blocked:${t.id}`, kind: "Blocked", serious: true, title: `${m.code}: ${t.title}`, detail: t.blockedReason ?? t.error ?? (t.state === "failed" ? "Failed" : "Blocked"), missionId: m.id });
        continue;
      }
      const ran = t.startedAt ? now.getTime() - Date.parse(t.startedAt) : 0;
      if (ACTIVE_TASK.has(t.state) && t.startedAt && ran > STALLED_AFTER_HOURS * HOUR) {
        out.push({ id: `stalled:${t.id}`, kind: "Stalled", serious: false, title: `${m.code}: ${t.title} has been running ${ran >= DAY ? plural(Math.floor(ran / DAY), "day") : plural(Math.floor(ran / HOUR), "hour")}`, detail: `Started ${formatDateTime(t.startedAt)} · ${t.agentName || t.agentId}`, missionId: m.id });
      } else if (open(t) && t.attempts >= RETRY_WARN && !over.includes(t)) {
        out.push({ id: `retry:${t.id}`, kind: "Retrying", serious: false, title: `${m.code}: ${t.title} has been tried ${t.attempts} times`, detail: t.error ? `Last error: ${t.error}` : "Still not finished", missionId: m.id });
      }
    }
  }
  const order: Record<WatchKind, number> = { Blocked: 0, Cost: 1, Budget: 2, Stalled: 3, Retrying: 4 };
  return out.sort((a, b) => order[a.kind] - order[b.kind]);
}

export function buildProductionLine(i: LineInputs): ProductionLine {
  const missing = [i.goals, i.missions].flatMap((s, n) => (s.ok ? [] : [`${["Goals", "Missions"][n]}: ${s.why}`]));
  const ms = i.missions.ok ? i.missions.rows : null;
  const count = (f: (m: MissionView) => boolean) => (ms ? ms.filter(f).length : null);
  const week = i.now.getTime() - 7 * DAY;
  const month = i.now.getTime() - 30 * DAY;
  const openTasks = (ms ?? []).filter((m) => !TERMINAL_MISSION_STATES.has(m.state)).flatMap((m) => m.tasks);

  const goals = i.goals.ok ? i.goals.rows.filter((g) => !g.archived_at) : null;
  const active = goals?.filter((g) => g.status === "active").length ?? null;
  const proposed = goals?.filter((g) => g.status === "proposed").length ?? 0;

  const gates = ms ? ms.filter((m) => m.state === "AWAITING_APPROVAL").length + openTasks.filter((t) => t.state === "awaiting_approval").length : null;
  const waitingDecisionRows = i.decisions.ok ? i.decisions.rows.filter((d) => d.state === "awaiting_approval") : [];
  // An approval row behind a mission gate or a decision is counted once, on its owner (ATLAS-UX-002).
  const owned = new Set([
    ...(ms ?? []).filter((m) => m.state === "AWAITING_APPROVAL").map((m) => m.approvalId),
    ...openTasks.filter((t) => t.state === "awaiting_approval").map((t) => t.approvalId),
    ...waitingDecisionRows.map((d) => d.approvalId),
  ].filter((id): id is string => !!id));
  const approvals = i.approvals.ok ? i.approvals.rows.filter((a) => !owned.has(a.id)).length : 0;
  const waitingDecisions = waitingDecisionRows.length;
  const waiting = gates === null ? null : gates + approvals + waitingDecisions + i.reruns;
  const unreadApprovals = [i.approvals.ok ? "" : "Compass approvals", i.decisions.ok ? "" : "decisions"].filter(Boolean);
  const runningMs = ms?.filter((m) => m.state === "RUNNING" || m.state === "APPROVED" || m.state === "BLOCKED" || m.state === "PAUSED") ?? [];
  const reviewing = openTasks.filter((t) => t.kind === "review" && working(t));
  const inReview = count((m) => m.state === "REVIEW");
  const delivered = (ms ?? []).flatMap((m) => m.tasks.filter((t) => t.state === "completed" && t.finishedAt && Date.parse(t.finishedAt) >= week).map((t) => ({ m, n: t.deliverables.length })));
  const deliveredCount = delivered.reduce((s, d) => s + d.n, 0);
  const deliveredFrom = [...new Set(delivered.filter((d) => d.n).map((d) => d.m.code))];
  const learned = count((m) => m.state === "COMPLETED" && m.completedAt != null && Date.parse(m.completedAt) >= month);

  const first = runningMs[0];
  // Why a source can't be read is said once in the page's banner (Dec 21), so each stage stays short.
  const UNREAD = "not reached";
  const stages: Stage[] = [
    { id: "goal", label: "Goal", count: active, note: goals ? `active ${active === 1 ? "goal" : "goals"}${proposed ? ` · ${proposed} proposed` : ""}` : UNREAD, live: false },
    { id: "plan", label: "Plan", count: count((m) => m.state === "DRAFT" || m.state === "PLANNING"), note: ms ? "missions being planned" : UNREAD, live: false },
    {
      id: "approve",
      label: "Approve",
      count: waiting,
      note:
        gates === null
          ? UNREAD
          : [
              "waiting on you",
              waitingDecisions ? plural(waitingDecisions, "decision") : "",
              approvals ? `${approvals} from Compass` : "",
              i.reruns ? plural(i.reruns, "re-run") : "",
              unreadApprovals.length ? `${unreadApprovals.join(" and ")} not reached` : "",
            ]
              .filter(Boolean)
              .join(" · "),
      live: (waiting ?? 0) > 0,
    },
    { id: "run", label: "Run", count: ms ? runningMs.length : null, note: !ms ? UNREAD : first ? `${first.code} · ${first.tasks.filter((t) => t.state === "completed" || t.state === "skipped").length} of ${first.tasks.length} steps` : "nothing running", live: runningMs.length > 0 },
    { id: "review", label: "Review", count: ms ? reviewing.length + (inReview ?? 0) : null, note: !ms ? UNREAD : [reviewing.length ? `${plural(reviewing.length, "review step")} ${reviewing.some((t) => t.attempts > 1) ? "retrying" : "running"}` : "", inReview ? `${plural(inReview, "mission")} waiting for your review` : ""].filter(Boolean).join(" · ") || "no review running", live: reviewing.length + (inReview ?? 0) > 0 },
    { id: "deliver", label: "Deliver", count: ms ? deliveredCount : null, note: !ms ? UNREAD : deliveredCount ? `deliverables this week · ${deliveredFrom.join(", ")}` : "no deliverables this week", live: false },
    { id: "learn", label: "Learn", count: learned, note: ms ? `${learned === 1 ? "mission" : "missions"} completed · 30 days · lessons saved to memory` : UNREAD, live: false },
  ];

  return {
    stages,
    // A mission in Review already sits in "Needs you", so it is not repeated here.
    running: (ms ?? []).filter((m) => LIVE.has(m.state) && m.state !== "REVIEW").map(runningMission),
    watchouts: ms ? watchouts(ms, i.now) : [],
    missing,
    waitingDecisions,
  };
}

/** One line for the "Missions and approvals" fold, from the shared missions store. */
export function missionsSummary(missions: readonly MissionView[]): string {
  const live = missions.filter((m) => m.state === "RUNNING" || m.state === "APPROVED" || m.state === "BLOCKED" || m.state === "PAUSED").length;
  const waiting = missions.filter((m) => m.state === "AWAITING_APPROVAL" || m.state === "REVIEW").length + missions.filter((m) => !TERMINAL_MISSION_STATES.has(m.state)).reduce((s, m) => s + m.progress.awaitingApproval, 0);
  const done = missions.filter((m) => m.state === "COMPLETED").length;
  return `${live} running · ${waiting} waiting on you · ${done} completed · executive control, approval queue`;
}
