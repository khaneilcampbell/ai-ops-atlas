import { department, mayWorkIn, workKind } from "./departments";
import { selectStrategy, type ReliabilityByWork, type TrackRecords } from "./strategy";
import {
  MISSION_LIMITS,
  SATISFIED_TASK_STATES,
  type MissionMode,
  type MissionPlan,
  type MissionTaskPlan,
  type MissionTaskState,
  type NodeKind,
  type Reassignment,
} from "./types";

// The mission execution graph: checking a plan before any task exists, and deciding, from task
// states alone, which tasks are released, skipped, gated or stuck. Every mission gets its own graph
// (templates and Yusuf's composer only produce data); nothing here hardcodes the ATLAS-001 shape.
//
// Supported shapes: sequential steps, parallel branches (several tasks on the same dependency),
// joins (a task on several dependencies), approval gates, reviews that send findings back to the
// work they review, and conditional nodes that run only when a review ended a certain way.

const KEY = /^[a-z][a-z0-9-]{1,39}$/;
const KINDS: readonly NodeKind[] = [
  "work",
  "review",
  "approval_gate",
  "report",
];

export type Check<T> =
  | { ok: true; value: T }
  | { ok: false; problems: string[] };

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const strList = (v: unknown, max: number, len = 300) =>
  Array.isArray(v) &&
  v.length <= max &&
  v.every((x) => typeof x === "string" && x.length > 0 && x.length <= len);

/** Strict shape check. Unknown fields, wrong types and oversized values are refused, never repaired. */
/** Same rule as the database's missions_template_check (migration 0025): PRODUCT-INTEL-001, OPS-CREW-001, ENG-REPO-001. */
export const TEMPLATE_CODE = /^[A-Z]+(-[A-Z]+)*-\d{3}$/;

export function parseMissionPlan(raw: unknown): Check<MissionPlan> {
  const problems: string[] = [];
  if (!isObj(raw))
    return { ok: false, problems: ["The plan isn't an object."] };
  const allowed = new Set([
    "schema",
    "template",
    "summary",
    "departments",
    "tasks",
    "successCriteria",
    "deliverables",
    "estimatedCostUsd",
    "risk",
    "classification",
    "strategy",
  ]);
  for (const k of Object.keys(raw))
    if (!allowed.has(k)) problems.push(`Unknown plan field "${k}".`);
  if (raw.classification !== undefined && raw.classification !== "business" && raw.classification !== "personal")
    problems.push("Classification must be business or personal.");
  if (raw.schema !== "atlas-mission-plan/1")
    problems.push("Unknown plan schema.");
  if (
    raw.template !== null &&
    (typeof raw.template !== "string" || !TEMPLATE_CODE.test(raw.template))
  )
    problems.push("Bad template id.");
  if (
    typeof raw.summary !== "string" ||
    !raw.summary.trim() ||
    raw.summary.length > 1200
  )
    problems.push("The plan needs a summary under 1,200 characters.");
  if (
    !strList(raw.departments, 6, 40) ||
    (raw.departments as unknown[]).length === 0
  )
    problems.push("The plan needs 1 to 6 departments.");
  if (
    !strList(raw.successCriteria, 12) ||
    (raw.successCriteria as unknown[]).length === 0
  )
    problems.push("The plan needs 1 to 12 success criteria.");
  if (
    !strList(raw.deliverables, MISSION_LIMITS.maxDeliverables, 80) ||
    (raw.deliverables as unknown[]).length === 0
  )
    problems.push(`The plan needs 1 to ${MISSION_LIMITS.maxDeliverables} deliverables.`);
  if (
    typeof raw.estimatedCostUsd !== "number" ||
    !Number.isFinite(raw.estimatedCostUsd) ||
    raw.estimatedCostUsd < 0
  )
    problems.push("Bad cost estimate.");
  const risk = raw.risk;
  if (
    !isObj(risk) ||
    !["low", "medium", "high"].includes(String(risk.level)) ||
    !Array.isArray(risk.items) ||
    risk.items.length > 12 ||
    !risk.items.every(
      (i) =>
        isObj(i) &&
        typeof i.risk === "string" &&
        typeof i.mitigation === "string",
    )
  )
    problems.push(
      "The plan needs a risk assessment (level and up to 12 risks with mitigations).",
    );
  if (!Array.isArray(raw.tasks) || raw.tasks.length === 0)
    problems.push("The plan has no tasks.");
  else if (raw.tasks.length > MISSION_LIMITS.maxTasks)
    problems.push(`At most ${MISSION_LIMITS.maxTasks} tasks in a mission.`);
  else
    raw.tasks.forEach((t, i) => {
      const at = `Task ${i + 1}`;
      if (!isObj(t)) return problems.push(`${at} isn't an object.`);
      const tk = new Set([
        "key",
        "title",
        "kind",
        "department",
        "work",
        "agentId",
        "dependsOn",
        "reviews",
        "runIf",
        "authorizes",
        "deliverables",
        "acceptance",
        "maxCostUsd",
        "targets",
      ]);
      for (const k of Object.keys(t))
        if (!tk.has(k)) problems.push(`${at}: unknown field "${k}".`);
      if (typeof t.key !== "string" || !KEY.test(t.key))
        problems.push(`${at}: bad key.`);
      if (
        typeof t.title !== "string" ||
        !t.title.trim() ||
        t.title.length > 200
      )
        problems.push(`${at}: needs a title under 200 characters.`);
      if (!KINDS.includes(t.kind as NodeKind))
        problems.push(`${at}: unknown node kind.`);
      if (
        typeof t.department !== "string" ||
        typeof t.work !== "string" ||
        typeof t.agentId !== "string"
      )
        problems.push(`${at}: needs a department, work kind and agent.`);
      if (!strList(t.dependsOn, MISSION_LIMITS.maxDependencies, 40))
        problems.push(
          `${at}: at most ${MISSION_LIMITS.maxDependencies} dependencies.`,
        );
      if (t.reviews !== undefined && typeof t.reviews !== "string")
        problems.push(`${at}: reviews must be a task key.`);
      if (
        t.runIf !== undefined &&
        !(
          isObj(t.runIf) &&
          typeof t.runIf.task === "string" &&
          (t.runIf.outcome === "passed" ||
            t.runIf.outcome === "changes_requested")
        )
      )
        problems.push(`${at}: bad condition.`);
      if (t.authorizes !== undefined && !strList(t.authorizes, 6, 40))
        problems.push(`${at}: authorizes must list up to 6 task keys.`);
      // Real-world execution (ATLAS-EXEC-001): exact https pages, only on execution work. The site checks
      // each again against the tool's approved sites before anything opens it.
      if (t.targets !== undefined && (!strList(t.targets, 10, 2000) || !(t.targets as string[]).every((u) => /^https:\/\//.test(u)) || !["research.public_extract", "qa.browser_verify"].includes(String(t.work))))
        problems.push(`${at}: targets must list up to 10 https pages, on execution work only.`);
      if (!strList(t.deliverables, 8, 80))
        problems.push(`${at}: bad deliverables.`);
      if (
        !strList(t.acceptance, 10) ||
        (t.acceptance as unknown[]).length === 0
      )
        problems.push(`${at}: needs acceptance criteria.`);
      if (
        typeof t.maxCostUsd !== "number" ||
        !Number.isFinite(t.maxCostUsd) ||
        t.maxCostUsd < 0
      )
        problems.push(`${at}: bad cost cap.`);
    });
  if (problems.length) return { ok: false, problems };
  // A strategy is never taken from the plan as given: checkMissionPlan works it out again.
  const { strategy: _given, ...plan } = raw;
  void _given;
  return { ok: true, value: plan as unknown as MissionPlan };
}

/** Longest dependency chain, or null when there's a cycle. */
export function depthOf(
  tasks: readonly Pick<MissionTaskPlan, "key" | "dependsOn">[],
): number | null {
  const by = new Map(tasks.map((t) => [t.key, t]));
  const memo = new Map<string, number>();
  const visiting = new Set<string>();
  const depth = (k: string): number | null => {
    if (memo.has(k)) return memo.get(k)!;
    if (visiting.has(k)) return null;
    visiting.add(k);
    let d = 1;
    for (const dep of by.get(k)?.dependsOn ?? []) {
      if (!by.has(dep)) continue;
      const x = depth(dep);
      if (x === null) return null;
      d = Math.max(d, x + 1);
    }
    visiting.delete(k);
    memo.set(k, d);
    return d;
  };
  let max = 0;
  for (const t of tasks) {
    const d = depth(t.key);
    if (d === null) return null;
    max = Math.max(max, d);
  }
  return max;
}

/** Every task that depends on `key`, directly or through others. */
export function descendants(
  tasks: readonly Pick<MissionTaskPlan, "key" | "dependsOn">[],
  key: string,
): Set<string> {
  const out = new Set<string>();
  let frontier = [key];
  while (frontier.length) {
    const next: string[] = [];
    for (const t of tasks)
      if (!out.has(t.key) && t.dependsOn.some((d) => frontier.includes(d))) {
        out.add(t.key);
        next.push(t.key);
      }
    frontier = next;
  }
  return out;
}

export interface PlanContext {
  budgetUsd: number;
  /** agent id -> catalog project id (the building it works in). */
  rosterProjects: ReadonlyMap<string, string>;
  /** The mission's mode, for the strategy's assignment checks. Defaults to a dry run. */
  mode?: MissionMode;
  /** Live attempt history per work kind, when known. */
  reliability?: ReliabilityByWork;
  /** Saved scores per agent and work, when known. */
  records?: TrackRecords;
  /** Steps assign.ts gave to a backup, shown with the strategy. */
  reassigned?: readonly Reassignment[];
}

/** Shape, departments, agents, dependencies, reviews, conditions, gates, limits and budget. */
export function checkMissionPlan(
  raw: unknown,
  ctx: PlanContext,
): Check<MissionPlan> {
  const parsed = parseMissionPlan(raw);
  if (!parsed.ok) return parsed;
  const plan = parsed.value;
  const problems: string[] = [];
  const keys = new Set<string>();
  for (const t of plan.tasks) {
    if (keys.has(t.key)) problems.push(`Two tasks share the key "${t.key}".`);
    keys.add(t.key);
  }
  const by = new Map(plan.tasks.map((t) => [t.key, t]));
  const ancestors = (k: string): Set<string> => {
    const out = new Set<string>();
    const walk = (x: string) => {
      for (const d of by.get(x)?.dependsOn ?? [])
        if (!out.has(d)) {
          out.add(d);
          walk(d);
        }
    };
    walk(k);
    return out;
  };
  const used = new Set<string>();
  for (const t of plan.tasks) {
    const dep = department(t.department);
    const w = workKind(t.work);
    if (!dep)
      problems.push(`"${t.title}": unknown department ${t.department}.`);
    if (t.kind === "approval_gate") {
      if (t.work !== "executive.approval")
        problems.push(
          `"${t.title}": an approval gate's work is executive.approval.`,
        );
      if (t.agentId !== "owner")
        problems.push(
          `"${t.title}": an approval gate is decided by Khaneil (agent "owner").`,
        );
      if (t.maxCostUsd !== 0)
        problems.push(`"${t.title}": an approval gate costs nothing.`);
    } else {
      if (!w) problems.push(`"${t.title}": unknown work kind ${t.work}.`);
      if (dep && w && w.department !== dep.id)
        problems.push(
          `"${t.title}": ${w.label} belongs to ${department(w.department)?.name}, not ${dep.name}.`,
        );
      if (w && !w.kinds.includes(t.kind))
        problems.push(`"${t.title}": ${w.label} can't be a ${t.kind} node.`);
      if (w?.anyAgent) {
        // The Oracle infrastructure check: any registry agent, whatever its department (departments.ts anyAgent).
        if (!ctx.rosterProjects.has(t.agentId))
          problems.push(`"${t.title}": ${t.agentId} isn't in the Agent Registry.`);
      } else if (dep && !mayWorkIn(dep, t.agentId, ctx.rosterProjects))
        problems.push(
          `"${t.title}": ${t.agentId} doesn't work in ${dep.name}.`,
        );
      used.add(t.department);
    }
    if (t.maxCostUsd > MISSION_LIMITS.maxTaskCostUsd)
      problems.push(
        `"${t.title}" may cost up to $${t.maxCostUsd}; the limit per task is $${MISSION_LIMITS.maxTaskCostUsd}.`,
      );
    if (t.dependsOn.includes(t.key))
      problems.push(`"${t.title}" depends on itself.`);
    for (const d of t.dependsOn)
      if (!keys.has(d))
        problems.push(
          `"${t.title}" depends on "${d}", which isn't in the plan.`,
        );
    if (t.kind === "review") {
      if (!t.reviews)
        problems.push(`"${t.title}": a review must name the work it reviews.`);
      else if (
        !ancestors(t.key).has(t.reviews) ||
        by.get(t.reviews)?.kind !== "work"
      )
        problems.push(
          `"${t.title}" reviews "${t.reviews}", which isn't earlier work in its path.`,
        );
    } else if (t.reviews)
      problems.push(`"${t.title}": only a review may name work to review.`);
    if (
      t.runIf &&
      (by.get(t.runIf.task)?.kind !== "review" ||
        !ancestors(t.key).has(t.runIf.task))
    )
      problems.push(
        `"${t.title}": its condition must be on an earlier review in its path.`,
      );
    if (t.authorizes?.length) {
      if (t.kind !== "approval_gate")
        problems.push(
          `"${t.title}": only an approval gate may authorize later tasks.`,
        );
      const later = descendants(plan.tasks, t.key);
      for (const a of t.authorizes)
        if (!later.has(a))
          problems.push(
            `"${t.title}" authorizes "${a}", which doesn't come after it.`,
          );
    }
  }
  const reports = plan.tasks.filter((t) => t.kind === "report");
  if (reports.length > 1) problems.push("A mission has at most one report.");
  for (const r of reports)
    if (plan.tasks.some((t) => t.dependsOn.includes(r.key)))
      problems.push("The report must be the last step.");
  const depth = depthOf(plan.tasks);
  if (depth === null) problems.push("The plan's dependencies go in a circle.");
  else if (depth > MISSION_LIMITS.maxDepth)
    problems.push(
      `The plan is ${depth} steps deep; the limit is ${MISSION_LIMITS.maxDepth}.`,
    );
  const total =
    Math.round(plan.tasks.reduce((s, t) => s + t.maxCostUsd, 0) * 100) / 100;
  if (Math.abs(total - plan.estimatedCostUsd) > 0.001)
    problems.push("The plan's cost estimate doesn't match its tasks.");
  if (total > ctx.budgetUsd)
    problems.push(
      `The plan may cost up to $${total.toFixed(2)}, more than the mission's $${ctx.budgetUsd.toFixed(2)} budget.`,
    );
  const listed = new Set(plan.departments);
  for (const d of used)
    if (!listed.has(d as never))
      problems.push(
        `${department(d)?.name ?? d} has tasks but isn't listed as a participating department.`,
      );
  for (const d of plan.departments)
    if (!used.has(d))
      problems.push(`${department(d)?.name ?? d} is listed but has no task.`);
  if (problems.length) return { ok: false, problems };
  // Atlas works out how the checked plan runs (strategy.ts); the plan as submitted has no say in it.
  return {
    ok: true,
    value: { ...plan, strategy: selectStrategy(plan, { mode: ctx.mode ?? "dry_run", reliability: ctx.reliability, records: ctx.records, reassigned: ctx.reassigned }) },
  };
}

// ---- Runtime: what moves next ------------------------------------------------------------------

export interface GraphTask {
  key: string;
  kind: NodeKind;
  dependsOn: string[];
  runIf?: { task: string; outcome: "passed" | "changes_requested" } | null;
  state: MissionTaskState;
  outcome?: "passed" | "changes_requested" | null;
}

export interface NextActions {
  release: string[];
  skip: string[];
  gate: string[];
  /** Pending tasks that can never run as things stand, with the reason. */
  stuck: { key: string; reason: string }[];
}

/** Does `dep` let `t` go ahead? A review that ended with changes requested only feeds tasks conditioned on it. */
function satisfies(dep: GraphTask, t: GraphTask): boolean {
  if (dep.state === "skipped") return true;
  if (dep.state !== "completed") return false;
  if (dep.kind !== "review") return true;
  return dep.outcome === "passed" || t.runIf?.task === dep.key;
}

export function nextActions(tasks: readonly GraphTask[]): NextActions {
  const by = new Map(tasks.map((t) => [t.key, t]));
  const out: NextActions = { release: [], skip: [], gate: [], stuck: [] };
  for (const t of tasks) {
    if (t.state !== "pending") continue;
    const deps = t.dependsOn
      .map((k) => by.get(k))
      .filter((d): d is GraphTask => !!d);
    const dead = deps.find(
      (d) =>
        d.state === "failed" ||
        d.state === "cancelled" ||
        (d.state === "completed" && !satisfies(d, t)),
    );
    if (dead) {
      out.stuck.push({
        key: t.key,
        reason:
          dead.state === "completed"
            ? `"${dead.key}" ended with changes requested`
            : `"${dead.key}" ${dead.state}`,
      });
      continue;
    }
    if (!deps.every((d) => satisfies(d, t))) continue;
    if (t.runIf) {
      const c = by.get(t.runIf.task);
      if (!c || c.state === "skipped" || c.outcome !== t.runIf.outcome) {
        out.skip.push(t.key);
        continue;
      }
    }
    (t.kind === "approval_gate" ? out.gate : out.release).push(t.key);
  }
  return out;
}

const LIVE: ReadonlySet<MissionTaskState> = new Set([
  "ready",
  "dispatching",
  "running",
  "awaiting_approval",
]);

/** settled: every task completed or skipped (with no review left failing). stalled: nothing can move. */
export function graphStatus(tasks: readonly GraphTask[]): {
  settled: boolean;
  stalled: boolean;
  reasons: string[];
} {
  const next = nextActions(tasks);
  const blockedTasks = tasks.filter(
    (t) => t.state === "failed" || t.state === "blocked",
  );
  const failingReview = tasks.filter(
    (t) =>
      t.kind === "review" &&
      t.state === "completed" &&
      t.outcome === "changes_requested" &&
      !tasks.some((x) => x.runIf?.task === t.key),
  );
  const settled =
    tasks.every(
      (t) => SATISFIED_TASK_STATES.has(t.state) || t.state === "cancelled",
    ) &&
    tasks.some((t) => t.state === "completed") &&
    failingReview.length === 0 &&
    !tasks.some((t) => t.state === "cancelled" && t.kind !== "report");
  const moving =
    tasks.some((t) => LIVE.has(t.state)) ||
    next.release.length + next.skip.length + next.gate.length > 0;
  const reasons = [
    ...blockedTasks.map((t) => `"${t.key}" is ${t.state}`),
    ...failingReview.map((t) => `"${t.key}" still requests changes`),
    ...next.stuck.map((s) => `"${s.key}" can't start: ${s.reason}`),
  ];
  return { settled, stalled: !settled && !moving, reasons };
}

/** A review sent work back: the reviewed task reopens, and it plus everything after it resets. */
export function revisionScope(
  tasks: readonly Pick<MissionTaskPlan, "key" | "dependsOn">[],
  reviewed: string,
): { reopen: string; reset: string[] } {
  return { reopen: reviewed, reset: [...descendants(tasks, reviewed)] };
}
