import { mayTakeWork, type AgentReadiness } from "./agentReadiness";
import { department, mayWorkIn, workKind } from "./departments";
import { checkAssignment, recordKey, type ReliabilityByWork, type TrackRecords } from "./strategy";
import type { MissionMode, MissionPlan, MissionTaskPlan, Reassignment } from "./types";

// Smarter agent picking (Atlas Intelligence Architecture 2.0, roadmap row 6, 2026-12-10).
//
// The planner gives every step to its work kind's usual lead (departments.ts WorkKind.lead). That stays
// the rule: a working lead is never swapped out for a better score. Only when the lead can't do the step
// (paused or unconfigured, or, live, missing the tools it needs) does Atlas give it to another member
// of the same department who can, before Khaneil sees the plan. Among those it prefers the best saved
// track record (atlas.mission_evaluations), then the department's own order, so the same inputs always
// give the same plan. A review is never given to the agent whose work it checks, and work is never
// given to the agent who reviews it. With no capable backup the step keeps its lead and the existing
// checks explain why it can't run. Deterministic; no model is called; nothing outside the plan changes.

export interface AssignContext {
  mode: MissionMode;
  rosterProjects: ReadonlyMap<string, string>;
  readiness: (agentId: string) => AgentReadiness;
  reliability?: ReliabilityByWork;
  records?: TrackRecords;
}

export interface Assigned {
  plan: MissionPlan;
  reassigned: Reassignment[];
}

/** Why the step's current agent can't do it, or null when it can. */
function cannot(t: MissionTaskPlan, ctx: AssignContext): string | null {
  const ready = ctx.readiness(t.agentId);
  if (!mayTakeWork(ready)) return `${t.agentId} is ${ready}`;
  const check = checkAssignment(t, ctx);
  // Only an agent problem is fixed by another agent: an unbuilt adapter blocks every agent alike.
  if (check.status === "blocked" && check.toolsHeld.length < check.toolsNeeded.length) return check.reason;
  return null;
}

/** Backups best first: higher average saved score, then more scored steps, then the department's order. */
export function rankBackups(ids: readonly string[], work: string, records?: TrackRecords): string[] {
  return [...ids].sort((a, b) => {
    const ra = records?.get(recordKey(a, work));
    const rb = records?.get(recordKey(b, work));
    const sa = ra?.avgScore ?? -1;
    const sb = rb?.avgScore ?? -1;
    if (sa !== sb) return sb - sa;
    return (rb?.scored ?? 0) - (ra?.scored ?? 0);
  });
}

/** The plan with each step a lead can't do given to a capable backup, and what changed. */
export function assignAgents(plan: MissionPlan, ctx: AssignContext): Assigned {
  const tasks = plan.tasks.map((t) => ({ ...t }));
  const by = new Map(tasks.map((t) => [t.key, t]));
  const reassigned: Reassignment[] = [];
  // Work first, then reviews, so a review sees who finally does the work it checks.
  const order = [...tasks.filter((t) => t.kind !== "review"), ...tasks.filter((t) => t.kind === "review")];
  for (const t of order) {
    if (t.kind === "approval_gate" || workKind(t.work)?.local) continue;
    const why = cannot(t, ctx);
    if (!why) continue;
    const dep = department(t.department);
    if (!dep) continue;
    const excluded = new Set<string>([t.agentId]);
    if (t.kind === "review" && t.reviews) excluded.add(by.get(t.reviews)?.agentId ?? "");
    for (const r of tasks) if (r.kind === "review" && r.reviews === t.key) excluded.add(r.agentId);
    const candidates = checkAssignment(t, ctx)
      .capableAlternates.filter((id) => !excluded.has(id) && mayWorkIn(dep, id, ctx.rosterProjects))
      .filter((id) => cannot({ ...t, agentId: id }, ctx) === null);
    const pick = rankBackups(candidates, t.work, ctx.records)[0];
    if (!pick) continue;
    const rec = ctx.records?.get(recordKey(pick, t.work));
    reassigned.push({
      task: t.key,
      work: t.work,
      from: t.agentId,
      to: pick,
      reason: `${why}; ${pick} holds every tool this work needs${rec?.avgScore != null ? ` and scored ${rec.avgScore} on average over ${rec.scored} past step${rec.scored === 1 ? "" : "s"}` : ""}.`.slice(0, 400),
    });
    t.agentId = pick;
  }
  return { plan: { ...plan, tasks }, reassigned };
}
