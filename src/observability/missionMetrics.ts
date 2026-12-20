import { TERMINAL_MISSION_STATES, type MissionState } from "../missions/types";

// Mission, department and agent operating metrics (ATLAS-OBS-001 sections 13, 14, 16), counted from
// Atlas's own records: atlas.missions, atlas.mission_tasks and atlas.deliverable_reviews. Every rate
// names its numerator and denominator, a rate with no denominator is null ("not available", never 0),
// and a rate on fewer than MIN_SAMPLE items is marked as too small to rank or conclude from.
// Per-agent KPI scoring stays in src/accountability/performance.ts; this adds the cohort view.
// Pure: the same rows always give the same numbers.

export const MIN_SAMPLE = 10;

export interface MissionRow {
  id: string;
  state: MissionState | string;
  coordinator: string | null;
  created_at: string;
  completed_at: string | null;
}
export interface TaskRow {
  id: string;
  mission_id: string;
  agent_id: string | null;
  department: string | null;
  state: string;
  attempts: number | null;
  revisions: number | null;
  cost_usd: number | string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}
export interface ReviewRow {
  mission_id: string | null;
  deliverable_id: string;
  verdict: string;
  test?: boolean | null;
  created_at: string;
}

export interface Rate {
  numerator: number;
  denominator: number;
  /** null when the denominator is 0: no data, which is not the same as 0%. */
  value: number | null;
  /** The denominator is at least MIN_SAMPLE: big enough to rank or draw a conclusion. */
  sampleOk: boolean;
  definition: string;
}

const rate = (numerator: number, denominator: number, definition: string): Rate => ({ numerator, denominator, value: denominator ? numerator / denominator : null, sampleOk: denominator >= MIN_SAMPLE, definition });

/** Median and 90th percentile, or null with no values. */
export function percentiles(values: readonly number[]): { p50: number; p90: number; n: number } | null {
  const v = values.filter((x) => Number.isFinite(x) && x >= 0).sort((a, b) => a - b);
  if (!v.length) return null;
  const at = (q: number) => v[Math.min(v.length - 1, Math.ceil(q * v.length) - 1)];
  return { p50: at(0.5), p90: at(0.9), n: v.length };
}

const ms = (a: string | null, b: string | null) => (a && b ? Date.parse(b) - Date.parse(a) : NaN);

/**
 * A mission's verification standing, from independent reviews only. "passed" can't be written by
 * the rules gate (0022 CHECK), so a pass is a reviewer's verdict with evidence. Test reviews don't count.
 */
export type MissionVerification = "verified" | "failed" | "pending";
export function missionVerification(missionId: string, reviews: readonly ReviewRow[]): MissionVerification {
  const mine = reviews.filter((r) => r.mission_id === missionId && !r.test && r.verdict !== "assigned");
  if (!mine.length) return "pending";
  // The newest verdict per deliverable decides it; every deliverable must have passed.
  const latest = new Map<string, ReviewRow>();
  for (const r of mine) {
    const prev = latest.get(r.deliverable_id);
    if (!prev || Date.parse(r.created_at) >= Date.parse(prev.created_at)) latest.set(r.deliverable_id, r);
  }
  const verdicts = [...latest.values()].map((r) => r.verdict);
  return verdicts.every((v) => v === "passed") ? "verified" : verdicts.some((v) => v === "rejected" || v === "verification_failed" || v === "changes_required") ? "failed" : "pending";
}

export interface OrgMetrics {
  window: { from: string; to: string };
  missions: { total: number; /** Not terminal, blocked included. */ open: number; completed: number; failed: number; cancelled: number; blocked: number };
  /** Verified successful missions / eligible terminal missions (COMPLETED + FAILED; cancelled excluded and counted apart). */
  verifiedSuccess: Rate;
  /** Completed missions whose deliverables have no final independent verdict yet. */
  pendingVerification: number;
  tasks: TaskMetrics;
  departments: Record<string, TaskMetrics>;
  agents: Record<string, TaskMetrics>;
  /** What could not be measured from these records, and why. */
  unavailable: string[];
}

export interface TaskMetrics {
  assigned: number;
  completed: number;
  failed: number;
  /** completed / (completed + failed); open, skipped and cancelled tasks are not in the denominator. */
  completion: Rate;
  /** completed on the first attempt with no revision / completed. */
  firstAttempt: Rate;
  /** Tasks retried at least once / tasks that ran. */
  retried: Rate;
  queueWaitMs: { p50: number; p90: number; n: number } | null;
  activeMs: { p50: number; p90: number; n: number } | null;
  /** Recorded model cost; costs are Atlas estimates unless a provider confirmed them. */
  costUsd: number;
}

function taskMetrics(tasks: readonly TaskRow[]): TaskMetrics {
  const completed = tasks.filter((t) => t.state === "completed");
  const failed = tasks.filter((t) => t.state === "failed");
  const ran = tasks.filter((t) => t.started_at);
  return {
    assigned: tasks.length,
    completed: completed.length,
    failed: failed.length,
    completion: rate(completed.length, completed.length + failed.length, "completed tasks / (completed + failed tasks)"),
    firstAttempt: rate(completed.filter((t) => (t.attempts ?? 1) <= 1 && !(t.revisions ?? 0)).length, completed.length, "completed on attempt 1 with no revision / completed tasks"),
    retried: rate(ran.filter((t) => (t.attempts ?? 1) > 1).length, ran.length, "tasks with more than one attempt / tasks that started"),
    queueWaitMs: percentiles(ran.map((t) => ms(t.created_at, t.started_at))),
    activeMs: percentiles(tasks.map((t) => ms(t.started_at, t.finished_at))),
    costUsd: Math.round(tasks.reduce((s, t) => s + (Number(t.cost_usd) || 0), 0) * 10_000) / 10_000,
  };
}

const group = <T,>(rows: readonly T[], key: (r: T) => string | null) => {
  const out: Record<string, T[]> = {};
  for (const r of rows) {
    const k = key(r) ?? "unassigned";
    (out[k] ??= []).push(r);
  }
  return out;
};

/**
 * The cohort is missions created in [from, to). Tasks count toward the department and agent they were
 * assigned to (contribution); a mission is owned by its coordinator and counted once, however many
 * agents worked on it, so outcomes are never double-counted.
 */
export function orgMetrics(missions: readonly MissionRow[], tasks: readonly TaskRow[], reviews: readonly ReviewRow[], from: string, to: string): OrgMetrics {
  const inWindow = missions.filter((m) => m.created_at >= from && m.created_at < to);
  const ids = new Set(inWindow.map((m) => m.id));
  const myTasks = tasks.filter((t) => ids.has(t.mission_id));
  const n = (s: string) => inWindow.filter((m) => m.state === s).length;
  const completed = inWindow.filter((m) => m.state === "COMPLETED");
  const verified = completed.filter((m) => missionVerification(m.id, reviews) === "verified").length;
  const eligible = completed.length + n("FAILED");
  return {
    window: { from, to },
    missions: { total: inWindow.length, open: inWindow.filter((m) => !TERMINAL_MISSION_STATES.has(m.state as MissionState)).length, completed: completed.length, failed: n("FAILED"), cancelled: n("CANCELLED"), blocked: n("BLOCKED") },
    verifiedSuccess: rate(verified, eligible, "independently verified completed missions / (completed + failed missions); cancelled missions are reported apart, open ones wait"),
    pendingVerification: completed.filter((m) => missionVerification(m.id, reviews) === "pending").length,
    tasks: taskMetrics(myTasks),
    departments: Object.fromEntries(Object.entries(group(myTasks, (t) => t.department)).map(([k, v]) => [k, taskMetrics(v)])),
    agents: Object.fromEntries(Object.entries(group(myTasks, (t) => t.agent_id)).map(([k, v]) => [k, taskMetrics(v)])),
    unavailable: [
      "Approval waiting time: approvals are timed in atlas.approvals, not joined here yet",
      "Time to first token: providers report it only on streaming calls, which Atlas doesn't make",
      "Live retrieval recall: needs labeled answers; offline benchmark figures are in docs/rag",
    ],
  };
}
