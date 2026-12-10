import { AGENT_GRANTS } from "../intelligence/capabilities";
import { hasLiveAdapter, modelCallsFor, unavailableReason } from "./adapters";
import { department, workKind } from "./departments";
import {
  EXECUTION_STRATEGIES,
  MISSION_LIMITS,
  type AssignmentCheck,
  type ExecutionStrategy,
  type MissionMode,
  type MissionPlan,
  type MissionTaskPlan,
  type Reassignment,
  type StrategyDecision,
  type TrackRecord,
} from "./types";

// Execution-strategy selection (Atlas Intelligence Architecture 2.0, Phase 2 step 1, 2026-12-10).
//
// Deterministic: the same checked plan always gets the same decision, and no model is called. A model
// may suggest work (modelPlan.ts); Atlas decides how it runs. The rule is "the simplest strategy the
// plan needs": a fixed workflow when nothing needs reasoning, one agent when one agent can do it all,
// and more agents only when the plan has independent work, independent review or several departments.
// Having more agents available is never a reason to use them.
//
// It also checks every assignment against what is really available (tool grants in
// src/intelligence/capabilities.ts and verified n8n adapters in adapters.ts), so a plan shows, before
// Khaneil approves it, which live steps would not be sent. It changes no assignment and refuses
// nothing: the engine's existing checks still decide what runs (governance.ts, adapters.ts). Picking a
// backup when the usual lead can't do a step is assign.ts, which runs before this.

/** Live attempt history per work kind, when Atlas has it. Missing work means "no record", never 0%. */
export type ReliabilityByWork = ReadonlyMap<string, { sent: number; succeeded: number }>;

/** Saved scores per agent and work, keyed by recordKey(agentId, work). Missing means "no record". */
export type TrackRecords = ReadonlyMap<string, TrackRecord>;
export const recordKey = (agentId: string, work: string): string => `${agentId}|${work}`;

export interface StrategyContext {
  mode: MissionMode;
  reliability?: ReliabilityByWork;
  records?: TrackRecords;
  /** Steps Atlas already gave to a backup (assign.ts), shown with the decision. */
  reassigned?: readonly Reassignment[];
}

const COORDINATION = new Set(["mission.plan", "mission.report"]);

const LABEL: Record<ExecutionStrategy, string> = {
  deterministic_workflow: "Deterministic workflow",
  single_agent: "Single agent",
  sequential_pipeline: "Sequential pipeline",
  parallel_workers: "Parallel workers",
  generator_verifier: "Generator and verifier",
  hierarchical_mission: "Hierarchical mission",
};
export const strategyLabel = (s: ExecutionStrategy): string => LABEL[s];

/** Tasks that do the mission's work: not approval gates, not the coordinator's plan and report steps. */
function workTasks(plan: MissionPlan): MissionTaskPlan[] {
  return plan.tasks.filter((t) => t.kind !== "approval_gate" && !COORDINATION.has(t.work));
}

/** Depth of each task in the whole graph (1 = no dependencies). Plans reaching here are acyclic. */
function levels(tasks: readonly MissionTaskPlan[]): Map<string, number> {
  const by = new Map(tasks.map((t) => [t.key, t]));
  const memo = new Map<string, number>();
  const at = (k: string, seen: Set<string>): number => {
    if (memo.has(k)) return memo.get(k)!;
    if (seen.has(k)) return 1;
    seen.add(k);
    let d = 1;
    for (const dep of by.get(k)?.dependsOn ?? []) if (by.has(dep)) d = Math.max(d, at(dep, seen) + 1);
    memo.set(k, d);
    return d;
  };
  for (const t of tasks) at(t.key, new Set());
  return memo;
}

/** Longest chain of work tasks where each waits (directly or through gates) on the one before. */
function longestWorkChain(plan: MissionPlan, work: Set<string>): number {
  const by = new Map(plan.tasks.map((t) => [t.key, t]));
  const memo = new Map<string, number>();
  const chain = (k: string, seen: Set<string>): number => {
    if (memo.has(k)) return memo.get(k)!;
    if (seen.has(k)) return 0;
    seen.add(k);
    let best = 0;
    for (const dep of by.get(k)?.dependsOn ?? []) if (by.has(dep)) best = Math.max(best, chain(dep, seen));
    const v = best + (work.has(k) ? 1 : 0);
    memo.set(k, v);
    return v;
  };
  let max = 0;
  for (const t of plan.tasks) max = Math.max(max, chain(t.key, new Set()));
  return max;
}

/** Whether the named agent can do this task in this mode, and who else in the department could. */
export function checkAssignment(t: MissionTaskPlan, ctx: StrategyContext): AssignmentCheck {
  const w = workKind(t.work);
  const needed = w?.tools ?? [];
  const granted = new Set(AGENT_GRANTS[t.agentId] ?? []);
  const held = needed.filter((x) => granted.has(x));
  const record = ctx.reliability?.get(t.work);
  const reliability = record && record.sent > 0 ? Math.round((record.succeeded / record.sent) * 100) / 100 : null;
  const dep = w ? department(w.department) : undefined;
  const capableAlternates = (dep?.leads ?? [])
    .map((l) => l.agentId)
    .filter((id) => id !== t.agentId)
    .filter((id) => {
      const g = new Set(AGENT_GRANTS[id] ?? []);
      return needed.length > 0 && needed.every((x) => g.has(x));
    });
  const trackRecord = ctx.records?.get(recordKey(t.agentId, t.work)) ?? null;
  const base = { task: t.key, work: t.work, agentId: t.agentId, toolsNeeded: [...needed], toolsHeld: held, capableAlternates, reliability, trackRecord };
  if (!w) return { ...base, status: "blocked", reason: `Unknown work kind ${t.work}.`, liveAdapter: false };
  if (w.local) return { ...base, status: "ready", reason: "Runs inside Atlas's own code; no model and no outside call.", liveAdapter: true };
  const adapter = hasLiveAdapter(t.work);
  const live = ctx.mode === "live";
  const notLive = (reason: string): AssignmentCheck =>
    live ? { ...base, status: "blocked", reason, liveAdapter: adapter } : { ...base, status: "dry_run_only", reason: `Fine for a dry run. Live: ${reason}`, liveAdapter: adapter };
  if (!granted.size) return notLive(`${t.agentId} has no tool grants in Atlas yet (Khaneil approves new grants).`);
  if (!held.length) return notLive(`${t.agentId} isn't granted any tool ${w.label} needs (${needed.join(", ")}).`);
  if (!adapter) return notLive(unavailableReason(t.work, w.department));
  const missing = needed.filter((x) => !granted.has(x));
  return {
    ...base,
    status: "ready",
    reason: missing.length
      ? `Ready with ${held.length} of ${needed.length} tools; it runs without ${missing.join(", ")}.`
      : "Ready: holds every tool this work needs and a verified adapter runs it.",
    liveAdapter: adapter,
  };
}

/** Pick the simplest execution strategy the checked plan needs, and record why. */
export function selectStrategy(plan: MissionPlan, ctx: StrategyContext): StrategyDecision {
  const work = workTasks(plan);
  const workKeys = new Set(work.map((t) => t.key));
  const reviews = work.filter((t) => t.kind === "review");
  const producers = work.filter((t) => t.kind !== "review");
  const agents = new Set(work.map((t) => t.agentId));
  const departments = new Set(work.map((t) => t.department).filter((d) => d !== "agent_operations"));
  const gates = plan.tasks.filter((t) => t.kind === "approval_gate").length;
  const modelSteps = work.filter((t) => !workKind(t.work)?.local).length;
  const lv = levels(plan.tasks);
  // Parallel means different agents working at the same time; one agent's two steps run one after another.
  const perLevel = new Map<number, Set<string>>();
  for (const t of producers) {
    const l = lv.get(t.key) ?? 1;
    perLevel.set(l, (perLevel.get(l) ?? new Set()).add(t.agentId));
  }
  const maxParallel = Math.max(0, ...[...perLevel.values()].map((x) => x.size));
  const longestChain = longestWorkChain(plan, workKeys);

  // What the plan needs, from most to least involved. The first need found sets the strategy, so the
  // choice is the least involved strategy that still covers everything the plan asks for.
  const needs: [ExecutionStrategy, boolean, string][] = [
    [
      "hierarchical_mission",
      departments.size >= 3 || (gates > 0 && departments.size >= 2),
      `${departments.size} departments${gates ? ` and ${gates} approval gate${gates > 1 ? "s" : ""}` : ""} need Yusuf to coordinate them.`,
    ],
    ["generator_verifier", reviews.length > 0, `${reviews.length} independent review step${reviews.length > 1 ? "s" : ""} check the work before anything uses it.`],
    ["parallel_workers", maxParallel >= 2, `${maxParallel} agents have work that doesn't depend on each other, so they can do it at the same time.`],
    ["sequential_pipeline", producers.length >= 2, `${producers.length} steps where later ones use the verified output of earlier ones.`],
    ["single_agent", modelSteps > 0, "One bounded piece of work that one qualified agent can do."],
    ["deterministic_workflow", true, "No step needs reasoning: Atlas's own code or a fixed workflow does it."],
  ];
  let selected: ExecutionStrategy = "deterministic_workflow";
  let because = needs[needs.length - 1][2];
  for (const [s, need, why] of needs)
    if (need) {
      selected = s;
      because = why;
      break;
    }
  // Several steps all done by one agent, with no review and one department, stay with that agent.
  if ((selected === "sequential_pipeline" || selected === "parallel_workers") && agents.size === 1 && reviews.length === 0) {
    selected = "single_agent";
    because = `${producers.length} steps, all for ${[...agents][0]}, so one agent does them in order.`;
  }

  const rank = (s: ExecutionStrategy) => EXECUTION_STRATEGIES.indexOf(s);
  const alternatives = EXECUTION_STRATEGIES.filter((s) => s !== selected).map((s) => ({
    strategy: s,
    whyNot:
      rank(s) > rank(selected)
        ? `More than this plan needs (${LABEL[s].toLowerCase()} adds coordination and cost without covering anything ${LABEL[selected].toLowerCase()} misses).`
        : `Not enough: ${needs.find(([x, need]) => need && rank(x) > rank(s))?.[2] ?? "the plan needs more than this."}`,
  }));

  const warnings: string[] = [];
  const by = new Map(plan.tasks.map((t) => [t.key, t]));
  for (const r of reviews) {
    const maker = r.reviews ? by.get(r.reviews) : undefined;
    if (maker && maker.agentId === r.agentId)
      warnings.push(`"${r.title}" is reviewed by ${r.agentId}, who also did the work, so it isn't independent.`);
  }
  const assignments = work.map((t) => checkAssignment(t, ctx));
  const blocked = assignments.filter((a) => a.status === "blocked");
  if (blocked.length)
    warnings.push(`${blocked.length} live step${blocked.length > 1 ? "s" : ""} won't be sent: ${blocked.map((a) => a.task).join(", ")}. Nothing is spent on them.`);
  if (selected === "generator_verifier" || selected === "hierarchical_mission") {
    if (!reviews.length && plan.risk.level !== "low")
      warnings.push("This plan has no independent review step although its risk isn't low.");
  }
  const estimatedModelCalls = work.filter((t) => !workKind(t.work)?.local).reduce((s, t) => s + modelCallsFor(t.work), 0);
  if (estimatedModelCalls > MISSION_LIMITS.maxModelCallsPerMission)
    warnings.push(`One pass needs about ${estimatedModelCalls} model calls; a live mission may make ${MISSION_LIMITS.maxModelCallsPerMission}.`);

  const policies = [
    `Mission limits: $${MISSION_LIMITS.maxTaskCostUsd} a step, ${MISSION_LIMITS.maxAttempts} tries a step, ${MISSION_LIMITS.maxModelCallsPerMission} model calls and ${MISSION_LIMITS.maxMissionHours} hours a live mission.`,
    gates ? `${gates} approval gate${gates > 1 ? "s" : ""}: Khaneil decides before the work after ${gates > 1 ? "them" : "it"} starts.` : "Khaneil approves the whole plan before anything runs.",
    ctx.mode === "live"
      ? "Live: only work with a verified n8n adapter and the agent's own tool grants is sent."
      : "Dry run: nothing leaves Atlas, nothing is spent, and results are labelled simulated.",
    "Sensitive actions (spending, publishing, sending, deploying, merging, deleting) are never planned as tasks.",
  ];
  if (reviews.length) policies.push("A review can send work back at most twice before the mission waits for Khaneil.");

  const reliabilityKnown = assignments.filter((a) => a.reliability !== null).length;
  const rationale = [
    because,
    `${work.length} work step${work.length === 1 ? "" : "s"} for ${agents.size} agent${agents.size === 1 ? "" : "s"}; ${modelSteps} need${modelSteps === 1 ? "s" : ""} a model or an outside call.`,
    reliabilityKnown
      ? `Past live results are known for ${reliabilityKnown} of ${assignments.length} steps.`
      : "No past live results for this work yet, so reliability isn't part of the choice.",
  ];
  const reassigned = [...(ctx.reassigned ?? [])];
  if (reassigned.length)
    rationale.push(`${reassigned.length} step${reassigned.length === 1 ? " was" : "s were"} given to a capable backup because the usual lead couldn't do ${reassigned.length === 1 ? "it" : "them"}.`);

  return {
    schema: "atlas-strategy/1",
    selected,
    alternatives,
    rationale,
    signals: {
      workTasks: work.length,
      reviewTasks: reviews.length,
      agents: agents.size,
      departments: departments.size,
      approvalGates: gates,
      maxParallel,
      longestChain,
      modelSteps,
    },
    estimatedCostUsd: plan.estimatedCostUsd,
    estimatedModelCalls,
    dependencies: plan.tasks.filter((t) => t.dependsOn.length).map((t) => ({ task: t.key, dependsOn: [...t.dependsOn] })),
    policies,
    assignments,
    ...(reassigned.length ? { reassigned } : {}),
    warnings,
  };
}
