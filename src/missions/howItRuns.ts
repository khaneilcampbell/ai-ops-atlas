// "How it will run": the box above Approve in Missions (design 1A, Khaneil Dec 10). It reads the
// strategy Atlas's own code worked out for the plan (strategy.ts, saved in plan.strategy) and turns it
// into a few plain lines: the strategy and why, steps given to a backup, which steps can really run,
// and each warning. It adds nothing: every fact comes from the saved decision. Plans made before
// 2026-12-10 have no strategy, so there is no box for them.

import { strategyLabel } from "./strategy";
import type { AssignmentCheck, MissionPlan } from "./types";

export type RunGroupStatus = AssignmentCheck["status"];

export interface HowItRuns {
  /** "Hierarchical mission" */
  strategy: string;
  /** The first reason the strategy was picked. */
  why: string;
  /** Every simpler or other strategy, with why it wasn't chosen. */
  whyNot: { strategy: string; reason: string }[];
  backups: { task: string; from: string; to: string; reason: string; avgScore: number | null }[];
  /** Work steps grouped by whether they can run: ready first, then dry run only, then blocked. */
  groups: { status: RunGroupStatus; tasks: string[]; reason: string }[];
  warnings: string[];
  /** The mission limits line ("Mission limits: $1 a step, ..."). */
  limits: string | null;
}

const ORDER: RunGroupStatus[] = ["ready", "dry_run_only", "blocked"];

const GROUP_REASON: Record<RunGroupStatus, string> = {
  ready: "verified adapter and tools, or Atlas's own code",
  dry_run_only: "no live workflow or tools yet, so they only run in a dry run",
  blocked: "won't be sent live; nothing is spent on them",
};

export function howItRuns(plan: MissionPlan | null | undefined): HowItRuns | null {
  const s = plan?.strategy;
  if (!plan || !s) return null;
  const title = new Map(plan.tasks.map((t) => [t.key, t.title]));
  const name = (key: string) => title.get(key) ?? key;
  const record = new Map(s.assignments.map((a) => [a.task, a.trackRecord?.avgScore ?? null]));
  const groups = ORDER.map((status) => ({
    status,
    tasks: s.assignments.filter((a) => a.status === status && title.has(a.task)).map((a) => name(a.task)),
    reason: GROUP_REASON[status],
  })).filter((g) => g.tasks.length > 0);
  return {
    strategy: strategyLabel(s.selected),
    why: s.rationale[0] ?? "",
    whyNot: s.alternatives.map((a) => ({ strategy: strategyLabel(a.strategy), reason: a.whyNot })),
    backups: (s.reassigned ?? []).map((r) => ({ task: name(r.task), from: r.from, to: r.to, reason: r.reason, avgScore: record.get(r.task) ?? null })),
    groups,
    warnings: [...s.warnings],
    limits: s.policies.find((p) => p.startsWith("Mission limits")) ?? null,
  };
}
