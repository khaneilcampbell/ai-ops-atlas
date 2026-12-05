import { BENJAIRE_OBJECTIVES } from "../business/objectives";
import { agentReadiness, mayTakeWork, type AgentReadiness } from "../missions/agentReadiness";
import { DEPARTMENTS, workKind } from "../missions/departments";
import { allowedTools } from "../missions/governance";
import { MISSION_LIMITS, type MissionMode, type MissionPlan, type MissionRequest, type Priority } from "../missions/types";
import { LIFE_STRATEGY_SEEDS } from "../strategy/seeds";
import type { LifeDomainId } from "../strategy/types";
import { goalStatusOf, moveObjective, OBJECTIVE_OWNER, type ObjectiveEvent, type ObjectiveState } from "./lifecycle";

// Atlas Intelligence 2.0, Phase 1: the Universal Goal Engine (2026-12-05).
//
// Natural-language objective → validated objective record → structured plan → agent capability
// matching → approval-ready mission. It extends what Atlas already has instead of adding a second
// planner: the words are read by the Mission Control intent engine (src/intelligenceCore/intent.ts),
// the plan comes from the missions planner (src/missions/planner.ts) and the mission it prepares is
// the same MissionRequest the missions engine already validates, files for approval and runs.
//
// What this layer adds is the objective itself: the outcome, how success is measured, what Atlas
// assumed, what it doesn't know, which strategic goals it may serve, milestones with verification,
// an explainable team with each agent's readiness, permissions, cost and recorded reliability, and
// the list of things Khaneil approves. Every rule is deterministic: the same words and catalog give
// the same objective, and nothing here sends, approves or starts anything. Phase 1 is dry run only.

export const GOAL_ENGINE_SCHEMA = "atlas-objective/1";

/** What Atlas knows about one catalog agent, from the bundled catalog on main. */
export interface AgentFact {
  id: string;
  name: string;
  /** Persona name from the registry identity, when there is one. */
  person?: string;
  status?: string;
  trigger?: string;
  lastRun?: string | null;
  /** Catalog history entries (hand-recorded on main). Not a run log. */
  history?: { at: string; event: string }[];
  /** Live telemetry, when Atlas observed any. */
  observed?: "working" | "waiting" | "failed" | "stale" | "ready" | "off" | "unknown";
}

export interface GoalEngineInput {
  /** Khaneil's words, unchanged. */
  request: string;
  /** The objective as the intent engine read it (deadline and budget phrases removed). */
  objective: string;
  title: string;
  category: "personal" | "business" | "engineering" | null;
  desiredOutcome: string | null;
  deliverables: string[];
  constraints: string[];
  /** Whether Khaneil named a budget or a deadline; otherwise the values are defaults Atlas assumed. */
  budgetUsd: number;
  budgetStated: boolean;
  deadline: string | null;
  plan: MissionPlan;
  /** Sensitive actions the objective asked for, never planned (labels). */
  held: string[];
  agents: readonly AgentFact[];
  now: number;
}

export interface MissingInfo {
  field: "target" | "baseline" | "deadline" | "budget" | "scope";
  question: string;
  /** Blocking: Atlas can't make a plan worth approving without the answer. */
  blocking: boolean;
}

export interface Alignment {
  code: string;
  title: string;
  source: "Benjaire objective" | "Life strategy";
  /** Words both share. A suggestion for Khaneil, never a confirmed link. */
  matched: string[];
}

export interface Milestone {
  id: string;
  title: string;
  /** Tasks in this milestone run in parallel; the milestone waits for the one before it. */
  taskKeys: string[];
  parallel: boolean;
  dependsOn: string | null;
  deliverables: string[];
  verification: string[];
}

export interface TeamMember {
  agentId: string;
  person: string;
  department: string;
  /** Plan tasks this agent is matched to. */
  tasks: string[];
  capabilities: string[];
  readiness: AgentReadiness;
  readinessReason: string;
  /** Tools it is granted for this work, from the capability grants. */
  tools: string[];
  /** Tools the work needs that it isn't granted. */
  missingTools: string[];
  maxCostUsd: number;
  /** Plain words from the catalog, never an invented score. */
  reliability: string;
  eligible: boolean;
  why: string[];
}

export interface Approval {
  what: string;
  when: "before any work" | "during the mission" | "after the mission";
}

export interface ApprovalPackage {
  ready: boolean;
  blockers: string[];
  approvals: Approval[];
  /** The request the missions engine validates and files for approval. Always a dry run in Phase 1. */
  missionRequest: MissionRequest;
  /** Ties an approval to this exact plan: any change gives a new fingerprint. */
  fingerprint: string;
  expiresAt: string;
}

export interface ObjectiveRecord {
  schema: typeof GOAL_ENGINE_SCHEMA;
  id: string;
  title: string;
  originalRequest: string;
  interpretedIntent: string;
  description: string;
  domain: LifeDomainId | null;
  category: GoalEngineInput["category"];
  priority: Priority;
  strategicAlignment: Alignment[];
  owner: typeof OBJECTIVE_OWNER;
  targetOutcome: string;
  successCriteria: string[];
  baseline: { value: null; note: string };
  budget: { limitUsd: number; estimatedUsd: number; stated: boolean; spentUsd: 0 };
  deadline: string | null;
  constraints: string[];
  assumptions: string[];
  missingInfo: MissingInfo[];
  requiredCapabilities: { work: string; label: string; department: string }[];
  dependencies: string[];
  risks: string[];
  team: TeamMember[];
  executionPlan: { milestones: Milestone[]; tasks: number; parallelGroups: number; problems: string[] };
  approval: ApprovalPackage;
  progress: { done: 0; total: number; method: "milestones" };
  evidence: [];
  finalOutcome: null;
  state: ObjectiveState;
  /** atlas.goals status this would be stored with. */
  goalStatus: ReturnType<typeof goalStatusOf>;
  history: { event: ObjectiveEvent["kind"]; to: ObjectiveState }[];
  mode: "dry_run";
  createdAt: string;
}

// ---- Small deterministic helpers ----------------------------------------------------------------

/** FNV-1a, enough to fingerprint a plan in the browser without crypto. */
export function fingerprintOf(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

const STOP = new Set(["the", "and", "for", "with", "our", "your", "from", "into", "that", "this", "atlas", "help", "build", "make", "find", "research", "new", "more", "best", "get", "plan"]);
const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9$]+/).filter((w) => w.length > 2 && !STOP.has(w)));

const DOMAIN_WORDS: [LifeDomainId, RegExp][] = [
  ["career", /\b(career|job|jobs|role|resume|cv|interview|hiring|promotion|linkedin|portfolio)\b/i],
  ["finance", /\b(savings?|debt|invest\w*|expenses?|spend\w*|costs?|budget\w*|cash ?flow|net worth)\b/i],
  ["business", /\b(benjaire|revenue|customers?|product|launch|sales|market|pricing|business|brand|website|store|shop)\b/i],
  ["wellbeing", /\b(health|fitness|sleep|exercise|wellbeing|stress)\b/i],
  ["impact", /\b(community|mentor\w*|volunteer\w*|donat\w*|impact)\b/i],
];

export function domainOfObjective(text: string): LifeDomainId | null {
  for (const [d, re] of DOMAIN_WORDS) if (re.test(text)) return d;
  return null;
}

const priorityOf = (text: string): Priority =>
  /\b(urgent|asap|critical|immediately|today)\b/i.test(text) ? "high" : /\b(whenever|someday|low priority)\b/i.test(text) ? "low" : "medium";

const MEASURABLE = /(\$\s?\d|\d+\s?(%|percent|customers?|users?|sales|leads?|jobs?|applications?|per (month|week|day)|monthly|weekly))/i;
const METRIC_GOAL = /\b(revenue|profit\w*|income|grow\w*|increase|reduce|cut|lower|save|savings|conversion|traffic|sales)\b/i;

/** Strategic goals the objective may serve: at least two shared words. Suggestions only. */
export function alignmentOf(text: string): Alignment[] {
  const mine = words(text);
  const hits: (Alignment & { n: number })[] = [];
  for (const o of BENJAIRE_OBJECTIVES) {
    const m = [...words(`${o.title} ${o.purpose}`)].filter((w) => mine.has(w));
    if (m.length >= 2) hits.push({ code: o.id, title: o.title, source: "Benjaire objective", matched: m.slice(0, 4), n: m.length });
  }
  for (const s of LIFE_STRATEGY_SEEDS.filter((x) => x.level !== "vision")) {
    const m = [...words(`${s.title} ${s.description}`)].filter((w) => mine.has(w));
    if (m.length >= 2) hits.push({ code: s.code, title: s.title, source: "Life strategy", matched: m.slice(0, 4), n: m.length });
  }
  return hits
    .sort((a, b) => b.n - a.n || a.code.localeCompare(b.code))
    .slice(0, 3)
    .map(({ n: _n, ...a }) => a);
}

/** Groups plan tasks into milestones by dependency level. Null when the plan has a cycle. */
export function milestonesOf(plan: MissionPlan): Milestone[] | null {
  const by = new Map(plan.tasks.map((t) => [t.key, t]));
  const level = new Map<string, number>();
  const visiting = new Set<string>();
  const depth = (k: string): number | null => {
    if (level.has(k)) return level.get(k)!;
    if (visiting.has(k)) return null;
    visiting.add(k);
    let d = 0;
    for (const dep of by.get(k)?.dependsOn ?? []) {
      if (!by.has(dep)) continue;
      const x = depth(dep);
      if (x === null) return null;
      d = Math.max(d, x + 1);
    }
    visiting.delete(k);
    level.set(k, d);
    return d;
  };
  for (const t of plan.tasks) if (depth(t.key) === null) return null;
  const groups: string[][] = [];
  for (const t of plan.tasks) (groups[level.get(t.key)!] ??= []).push(t.key);
  return groups
    .filter((g) => g?.length)
    .map((keys, i) => {
      const tasks = keys.map((k) => by.get(k)!);
      const gate = tasks.find((t) => t.kind === "approval_gate");
      const report = tasks.every((t) => t.kind === "report");
      const review = tasks.every((t) => t.kind === "review");
      const title = gate ? "Your decision" : report ? "Executive report" : review ? "Independent review" : tasks.map((t) => t.title).join(" + ");
      return {
        id: `M${i + 1}`,
        title,
        taskKeys: keys,
        parallel: keys.length > 1,
        dependsOn: i ? `M${i}` : null,
        deliverables: [...new Set(tasks.flatMap((t) => t.deliverables))],
        verification: [...new Set(tasks.flatMap((t) => t.acceptance))],
      };
    });
}

/** Plain words from what the catalog records. No score is invented when there is nothing to count. */
export function reliabilityOf(a: AgentFact | undefined): string {
  if (!a) return "Not in the Agent Registry on main.";
  const h = a.history ?? [];
  const failed = h.filter((e) => /\b(fail\w*|error|broke|red)\b/i.test(e.event)).length;
  const last = a.lastRun ? ` Last recorded run ${a.lastRun.slice(0, 10)}.` : " No recorded run.";
  if (!h.length) return `No run history recorded in Atlas.${last}`;
  return `${h.length} catalog history entr${h.length === 1 ? "y" : "ies"}, ${failed} mention a failure.${last} Not a measured success rate.`;
}

const personOf = (agentId: string, facts: ReadonlyMap<string, AgentFact>) => {
  for (const d of DEPARTMENTS) for (const l of d.leads) if (l.agentId === agentId) return l.person;
  return facts.get(agentId)?.person ?? facts.get(agentId)?.name ?? agentId;
};

/** Explainable team: one row per agent the plan uses, with why it fits and what stops it. */
export function matchTeam(plan: MissionPlan, agents: readonly AgentFact[], mode: MissionMode): TeamMember[] {
  const facts = new Map(agents.map((a) => [a.id, a]));
  const rows = new Map<string, TeamMember>();
  for (const t of plan.tasks) {
    const w = workKind(t.work);
    const fact = facts.get(t.agentId);
    const r = rows.get(t.agentId) ?? {
      agentId: t.agentId,
      person: personOf(t.agentId, facts),
      department: DEPARTMENTS.find((d) => d.id === t.department)?.name ?? t.department,
      tasks: [],
      capabilities: [],
      ...(() => {
        const x = agentReadiness({ catalogStatus: fact?.status, trigger: fact?.trigger, observed: fact?.observed });
        return { readiness: x.status, readinessReason: x.reason };
      })(),
      tools: [],
      missingTools: [],
      maxCostUsd: 0,
      reliability: reliabilityOf(fact),
      eligible: true,
      why: [],
    };
    r.tasks.push(t.title);
    if (w && !r.capabilities.includes(w.label)) r.capabilities.push(w.label);
    const granted = allowedTools(t.work, t.agentId);
    const needed = (w?.tools ?? []).filter((x) => !x.startsWith("model.") && x !== "memory.write_working");
    r.tools = [...new Set([...r.tools, ...granted])];
    r.missingTools = [...new Set([...r.missingTools, ...needed.filter((x) => !granted.includes(x))])];
    r.maxCostUsd = Math.round((r.maxCostUsd + t.maxCostUsd) * 100) / 100;
    rows.set(t.agentId, r);
  }
  for (const r of rows.values()) {
    const local = plan.tasks.filter((t) => t.agentId === r.agentId).every((t) => workKind(t.work)?.local || t.kind === "approval_gate");
    r.why.push(`Leads ${r.department} work the plan needs: ${r.capabilities.join(", ")}.`);
    if (local) r.why.push("Runs inside the Atlas engine: no model call and no outside effect.");
    if (!mayTakeWork(r.readiness)) {
      r.eligible = false;
      r.why.push(`Can't take work: ${r.readinessReason}`);
    } else r.why.push(`${r.readiness}: ${r.readinessReason}`);
    if (r.missingTools.length && mode === "live") {
      r.eligible = false;
      r.why.push(`Not granted ${r.missingTools.join(", ")} for this work.`);
    } else if (r.missingTools.length) r.why.push(`Not granted ${r.missingTools.join(", ")}; fine for a dry run, a live run would need the grant.`);
    r.why.push(r.maxCostUsd ? `Up to $${r.maxCostUsd.toFixed(2)} if run live (dry run costs nothing).` : "No model cost.");
  }
  return [...rows.values()];
}

const NO_SPEND = /\b(no (cost|spend\w*|money)|free only|without spending|\$0\b|zero budget)\b/i;

// ---- The engine ---------------------------------------------------------------------------------

export function buildObjective(i: GoalEngineInput): ObjectiveRecord {
  const createdAt = new Date(i.now).toISOString();
  const text = [i.request, i.desiredOutcome ?? "", ...i.deliverables].join(" ");
  const history: ObjectiveRecord["history"] = [];
  let state = "draft" as ObjectiveState;
  const go = (e: ObjectiveEvent) => {
    const m = moveObjective(state, e);
    if (m.ok) {
      state = m.to;
      history.push({ event: e.kind, to: m.to });
    }
    return m.ok;
  };
  go({ kind: "analyze" });

  // Success criteria: what Khaneil named, then the plan's own, never empty-handed silence.
  const successCriteria = [...new Set([...i.deliverables.map((d) => `${d} delivered with evidence Atlas can check`), ...i.plan.successCriteria])];
  const measurable = MEASURABLE.test(text);
  const missingInfo: MissingInfo[] = [];
  if (!successCriteria.length) missingInfo.push({ field: "scope", question: "What should exist when this is done? Name the result or report you want.", blocking: true });
  if (METRIC_GOAL.test(text) && !measurable)
    missingInfo.push({ field: "target", question: "What number would count as success, and by when? For example $5,000 a month by June.", blocking: false });
  if (METRIC_GOAL.test(text))
    missingInfo.push({ field: "baseline", question: "Where are you today on that number? Atlas has no verified baseline for it.", blocking: false });
  if (!i.deadline) missingInfo.push({ field: "deadline", question: "Is there a date this matters by?", blocking: false });
  if (!i.budgetStated) missingInfo.push({ field: "budget", question: `Atlas assumed a $${i.budgetUsd.toFixed(2)} ceiling. Is that right?`, blocking: false });

  const assumptions = [
    "Dry run: agents simulate their steps, nothing outside Atlas changes and nothing is spent.",
    ...(i.budgetStated ? [] : [`Budget ceiling of $${i.budgetUsd.toFixed(2)}, the default for one mission.`]),
    ...(i.deadline ? [] : ["No deadline: the mission has the engine's 72-hour limit once started."]),
    "Research is read-only and its findings are hypotheses until verified.",
    ...(i.held.length ? [`Left for you, never planned: ${i.held.join(", ")}.`] : []),
  ];

  const milestones = milestonesOf(i.plan);
  // Phase 1 objectives are dry runs whatever mode Mission Control drafted, so the team is checked for one.
  const team = matchTeam(i.plan, i.agents, "dry_run");
  const problems: string[] = [];
  if (!milestones) problems.push("The plan's dependencies form a loop, so it has no order to run in.");
  const keys = new Set(i.plan.tasks.map((t) => t.key));
  for (const t of i.plan.tasks) for (const d of t.dependsOn) if (!keys.has(d)) problems.push(`"${t.title}" waits on a step that isn't in the plan (${d}).`);
  if (i.plan.tasks.length > MISSION_LIMITS.maxTasks) problems.push(`The plan has ${i.plan.tasks.length} steps; one mission allows ${MISSION_LIMITS.maxTasks}.`);
  for (const t of i.plan.tasks) if (!workKind(t.work)) problems.push(`No department offers "${t.title}" (${t.work}); Atlas won't invent the capability.`);
  for (const m of team.filter((x) => !x.eligible)) problems.push(`${m.person} can't take this work: ${m.why.find((w) => w.startsWith("Can't") || w.startsWith("Not granted")) ?? m.readinessReason}`);
  // Conflicting constraints are named, not silently resolved. A dry run spends nothing, so they
  // don't block it, but a live run later would have to settle them first.
  if (i.plan.estimatedCostUsd > i.budgetUsd)
    missingInfo.push({ field: "budget", question: `A live run could cost $${i.plan.estimatedCostUsd.toFixed(2)}, more than the $${i.budgetUsd.toFixed(2)} budget. Raise it or narrow the objective before going live.`, blocking: false });
  if (i.constraints.some((c) => NO_SPEND.test(c)) && i.plan.estimatedCostUsd > 0)
    assumptions.push("You asked for no spending; a live run would use paid model calls, so this stays a dry run.");

  const blockingInfo = missingInfo.filter((m) => m.blocking);
  const gates = i.plan.tasks.filter((t) => t.kind === "approval_gate").map((t) => t.title);
  const approvals: Approval[] = [
    { what: `Approve the objective and its ${i.plan.tasks.length}-step plan as a dry run, up to $${i.budgetUsd.toFixed(2)}`, when: "before any work" },
    ...gates.map((g) => ({ what: g, when: "during the mission" as const })),
    ...i.held.map((h) => ({ what: h, when: "after the mission" as const })),
  ];
  const missionRequest: MissionRequest = {
    objective: i.objective,
    title: i.title,
    priority: priorityOf(i.request),
    ...(i.desiredOutcome ? { desiredOutcome: i.desiredOutcome } : {}),
    budgetUsd: i.budgetUsd,
    ...(i.deadline ? { deadline: i.deadline } : {}),
    deliverables: i.deliverables,
    constraints: i.constraints,
    autonomy: 1,
    mode: "dry_run",
    classification: i.category === "personal" ? "personal" : "business",
  };
  const fingerprint = fingerprintOf(JSON.stringify({ r: missionRequest, t: i.plan.tasks.map((t) => [t.key, t.work, t.agentId, t.dependsOn]) }));
  const blockers = [...problems, ...blockingInfo.map((m) => m.question)];

  if (blockingInfo.length) go({ kind: "need_info", questions: blockingInfo.map((m) => m.question) });
  else {
    go({ kind: "plan" });
    if (problems.length) go({ kind: "plan_blocked", reason: problems[0] });
    else go({ kind: "plan_ready", approvalReady: true });
  }

  const caps = new Map<string, { work: string; label: string; department: string }>();
  for (const t of i.plan.tasks) {
    const w = workKind(t.work);
    if (w && !w.local && t.kind !== "approval_gate") caps.set(t.work, { work: t.work, label: w.label, department: DEPARTMENTS.find((d) => d.id === w.department)?.name ?? w.department });
  }
  const domain = domainOfObjective(text);
  const interpretedIntent = `${i.category ? `A ${i.category} objective` : "An objective"}${domain && domain !== i.category ? ` (${domain})` : ""}: ${i.objective}`;
  return {
    schema: GOAL_ENGINE_SCHEMA,
    id: `obj-${fingerprintOf(`${i.request}|${createdAt}`)}`,
    title: i.title,
    originalRequest: i.request,
    interpretedIntent,
    description: i.plan.summary,
    domain,
    category: i.category,
    priority: missionRequest.priority!,
    strategicAlignment: alignmentOf(text),
    owner: OBJECTIVE_OWNER,
    targetOutcome: i.desiredOutcome ?? (i.deliverables.length ? `${i.deliverables.join(", ")} delivered and verified` : i.objective),
    successCriteria,
    baseline: { value: null, note: METRIC_GOAL.test(text) ? "No verified baseline in Atlas yet." : "Not a numeric objective; progress is measured by milestones." },
    budget: { limitUsd: i.budgetUsd, estimatedUsd: i.plan.estimatedCostUsd, stated: i.budgetStated, spentUsd: 0 },
    deadline: i.deadline,
    constraints: i.constraints,
    assumptions,
    missingInfo,
    requiredCapabilities: [...caps.values()],
    dependencies: i.plan.tasks.flatMap((t) => t.dependsOn.map((d) => `${t.key} after ${d}`)),
    risks: [...i.plan.risk.items.map((r) => `${r.risk} Mitigation: ${r.mitigation}`)],
    team,
    executionPlan: { milestones: milestones ?? [], tasks: i.plan.tasks.length, parallelGroups: (milestones ?? []).filter((m) => m.parallel).length, problems },
    approval: {
      ready: (state as ObjectiveState) === "awaiting_approval",
      blockers,
      approvals,
      missionRequest,
      fingerprint,
      expiresAt: new Date(i.now + MISSION_LIMITS.approvalTtlHours * 3_600_000).toISOString(),
    },
    progress: { done: 0, total: (milestones ?? []).length, method: "milestones" },
    evidence: [],
    finalOutcome: null,
    state,
    goalStatus: goalStatusOf(state),
    history,
    mode: "dry_run",
    createdAt,
  };
}

/** Problems with a record read back from storage or proposed by anything other than this engine. */
export function objectiveProblems(v: unknown): string[] {
  const o = (v && typeof v === "object" ? v : {}) as Partial<ObjectiveRecord>;
  const p: string[] = [];
  if (o.schema !== GOAL_ENGINE_SCHEMA) p.push("Unknown objective schema.");
  if (typeof o.title !== "string" || !o.title.trim()) p.push("The objective has no title.");
  if (typeof o.originalRequest !== "string") p.push("The original request is missing.");
  if (o.owner !== OBJECTIVE_OWNER) p.push(`The owner must be ${OBJECTIVE_OWNER}.`);
  if (o.mode !== "dry_run") p.push("Phase 1 objectives are dry runs.");
  if (!Array.isArray(o.successCriteria)) p.push("Success criteria are missing.");
  if (o.approval && o.approval.missionRequest?.mode !== "dry_run") p.push("The prepared mission must be a dry run.");
  if (o.approval?.ready && o.state !== "awaiting_approval") p.push("Only an objective waiting for approval can be approval-ready.");
  return p;
}
