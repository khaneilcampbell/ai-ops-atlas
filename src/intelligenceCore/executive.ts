import { planMission, validateMissionRequest } from "../missions/planner";
import { DEPARTMENTS } from "../missions/departments";
import { sensitiveActionsAsked, SENSITIVE_ACTIONS, type SensitiveAction } from "../missions/governance";
import type { MissionPlan } from "../missions/types";
import type { OperationalState, SourceId, Freshness } from "./types";

// Executive Intelligence (Phase 2): Khaneil writes an objective in plain words; Atlas finds the
// relevant context in the Intelligence Core's verified state, and either answers from that data
// (questions about the organization) or drafts a mission plan with Yusuf's existing planner
// (work that needs agents). Nothing here calls a model or starts work. A plan is a preview: it
// becomes work only when Khaneil sends it to the missions engine, which then asks for its own
// approval in the Task Center, so a drafted plan can never authorize anything by itself.

export type IntentId =
  | "brief"
  | "business-review"
  | "opportunities"
  | "projects"
  | "risks"
  | "priorities"
  | "engineering"
  | "failed-workflows"
  | "strategy-meeting"
  | "mission";

export interface Intent {
  id: IntentId;
  label: string;
  /** An example request, shown as a starter. */
  example: string;
  /** answer: read from Atlas now, no agents. mission: needs agents, drafted as a mission. */
  kind: "answer" | "mission";
  match: RegExp;
  /** For missions: the objective handed to the planner, written so its department rules apply. */
  objective?: string;
}

export const INTENTS: readonly Intent[] = [
  { id: "brief", label: "Brief me", example: "Brief me on Atlas today.", kind: "answer", match: /\b(brief|briefing|catch me up|what('?s| is) happening|status of atlas|today)\b/i },
  { id: "failed-workflows", label: "Failed workflows", example: "Investigate failed workflows.", kind: "answer", match: /\b(fail(ed|ing|ures?)?|broken|errors?)\b.*\b(workflows?|runs?|n8n|automations?)\b|\b(workflows?|n8n)\b.*\bfail/i },
  { id: "risks", label: "Operational risks", example: "Identify operational risks.", kind: "answer", match: /\b(risks?|incidents?|threats?|what could go wrong|exposure)\b/i },
  { id: "priorities", label: "Organize priorities", example: "Organize my priorities.", kind: "answer", match: /\b(priorit(y|ies|ise|ize)|what should i do|to-?do|focus)\b/i },
  { id: "projects", label: "Active projects", example: "Review all active projects.", kind: "answer", match: /\b(projects?|repositor(y|ies)|repos?|ci|builds?)\b/i },
  { id: "business-review", label: "Business operations", example: "Review my business operations.", kind: "answer", match: /\b(business|operations|revenue|spend|costs?|outputs?)\b/i },
  {
    id: "opportunities",
    label: "Benjaire opportunities",
    example: "Find opportunities for Benjaire.",
    kind: "mission",
    match: /\b(opportunit(y|ies)|new products?|market|ideas?)\b/i,
    objective: "Research and evaluate new product opportunities for Benjaire: market research, competitors, customer requirements and a recommendation for Khaneil.",
  },
  {
    id: "engineering",
    label: "Coordinate engineering",
    example: "Coordinate the engineering team.",
    kind: "mission",
    match: /\b(engineer(ing)?|developers?|code|technical|feasibility)\b/i,
    objective: "Coordinate the engineering team: technical feasibility review of current priorities, with findings and recommended next steps for Khaneil.",
  },
  {
    id: "strategy-meeting",
    label: "Prepare a strategy meeting",
    example: "Prepare a strategy meeting.",
    kind: "mission",
    match: /\b(strategy|meeting|board|plan(ning)? session)\b/i,
    objective: "Prepare an executive strategy meeting: research the current business position and market, and consolidate a decision-support report for Khaneil.",
  },
];

const MISSION_INTENT: Intent = { id: "mission", label: "Mission", example: "", kind: "mission", match: /$^/ };

/** The first intent whose words appear, checked in table order; anything else becomes a mission. */
export function interpret(text: string): Intent {
  const t = text.replace(/\s+/g, " ").trim();
  return INTENTS.find((i) => i.match.test(t)) ?? MISSION_INTENT;
}

// ---- Plans ----------------------------------------------------------------------------------

export interface Finding {
  text: string;
  source: SourceId;
  freshness: Freshness;
}

export interface PlanStep {
  key: string;
  title: string;
  /** Who: an agent id, or "atlas" for reads Atlas does itself. */
  owner: string;
  ownerLabel: string;
  dependsOn: string[];
  kind: "read" | "work" | "approval" | "review" | "report";
}

export interface ExecutivePlan {
  request: string;
  intent: IntentId;
  intentLabel: string;
  kind: "answer" | "mission";
  /** The Core sources the plan used, with how fresh each was. */
  context: { source: SourceId; label: string; freshness: Freshness }[];
  steps: PlanStep[];
  /** For answers: grounded lines, each tied to its source. */
  findings: Finding[];
  risks: string[];
  /** Sensitive actions the request asked for: never planned, left for Khaneil to do himself. */
  held: { action: SensitiveAction; label: string }[];
  /** The mission the plan would send (missions engine format), when it is a mission. */
  mission: { objective: string; title: string; plan: MissionPlan; budgetUsd: number } | null;
  approval: { required: boolean; reason: string };
  /** Why the plan can't go further, when it can't. */
  problems: string[];
}

const SOURCES: Record<IntentId, SourceId[]> = {
  brief: ["missions", "tasks", "approvals", "workflows", "health", "outputs", "usage", "agents"],
  "business-review": ["missions", "outputs", "usage", "workflows"],
  opportunities: ["missions", "outputs", "agents"],
  projects: ["repositories", "tasks", "missions"],
  risks: ["health", "workflows", "repositories", "missions", "approvals"],
  priorities: ["approvals", "tasks", "missions", "health"],
  engineering: ["repositories", "tasks", "agents"],
  "failed-workflows": ["workflows", "health"],
  "strategy-meeting": ["missions", "outputs", "usage", "agents"],
  mission: ["missions", "agents", "approvals"],
};

const deptLead = new Map(DEPARTMENTS.map((d) => [d.id, d]));
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function contextOf(intent: IntentId, s: OperationalState) {
  return SOURCES[intent].map((id) => {
    const src = s.sources.find((x) => x.id === id);
    return { source: id, label: src?.label ?? id, freshness: src?.freshness ?? ("unavailable" as Freshness) };
  });
}

function fr(s: OperationalState, id: SourceId): Freshness {
  return s.sources.find((x) => x.id === id)?.freshness ?? "unavailable";
}

/** Grounded findings for answer intents. Every line is a count or a record from one source. */
export function findingsFor(intent: IntentId, s: OperationalState): Finding[] {
  const out: Finding[] = [];
  const add = (source: SourceId, text: string) => out.push({ text, source, freshness: fr(s, source) });
  const unavailable = (source: SourceId, what: string) => add(source, `${what}: unavailable here, so not included.`);

  const missions = () => {
    if (!s.missions) return unavailable("missions", "Missions");
    add("missions", `${plural(s.missions.open, "open mission")}, ${s.missions.running} running, ${s.missions.waiting} waiting for Khaneil, ${s.missions.blocked} blocked; $${s.missions.spentUsd.toFixed(2)} spent.`);
    for (const m of s.missions.active.slice(0, 3)) add("missions", `${m.code} ${m.title}: ${m.state}, ${m.done}/${m.total} tasks${m.dryRun ? ", dry run" : ""}.`);
  };
  const tasks = () => {
    if (!s.tasks) return unavailable("tasks", "Task Center");
    add("tasks", `Task Center: ${s.tasks.running} running, ${s.tasks.queued} queued, ${s.tasks.blocked} blocked, ${s.tasks.awaitingApproval} awaiting approval; last 24 h ${s.tasks.completed24h} completed, ${s.tasks.failed24h} failed.`);
  };
  const approvals = () => {
    if (!s.approvals.length) add("approvals", "Nothing is waiting for Khaneil in the sources that could be read.");
    else for (const a of s.approvals.slice(0, 5)) add("approvals", `Waiting for Khaneil: ${a.label}.`);
  };
  const workflows = (detail: boolean) => {
    if (!s.workflows) return unavailable("workflows", "n8n");
    add("workflows", `n8n: ${s.workflows.published} published workflows, ${s.workflows.running} running now, ${s.workflows.failures24h} failed runs in 24 h.`);
    if (detail)
      for (const r of s.workflows.recent.filter((r) => r.status === "error" || r.status === "crashed").slice(0, 6))
        add("workflows", `${r.workflowName} run ${r.runId} ${r.status}${r.stoppedAt ? ` at ${r.stoppedAt}` : ""}.`);
  };
  const health = () => {
    if (!s.services.length) return unavailable("health", "Site health");
    const bad = s.services.filter((x) => x.state !== "healthy");
    add("health", bad.length ? `Services not healthy: ${bad.map((b) => `${b.label} (${b.state})`).join(", ")}.` : `All ${s.services.length} checked services healthy.`);
  };
  const incidents = () => {
    if (!s.incidents.length) add("health", "No open incidents in the sources that could be read.");
    for (const i of s.incidents.slice(0, 6)) add(i.source, `${i.severity === "critical" ? "Critical" : i.severity === "major" ? "Major" : "Minor"}: ${i.title}. ${i.detail}`);
  };
  const outputs = () => {
    if (!s.outputs) return unavailable("outputs", "Output Library");
    if (!s.outputs.length) add("outputs", "No outputs in the Output Library yet.");
    for (const o of s.outputs.slice(0, 3)) add("outputs", `Output: ${o.title} v${o.version} from ${o.agent} (${o.approval.replace("_", " ")})${o.sample ? ", development example" : ""}.`);
  };
  const usage = () => {
    if (!s.usage) return unavailable("usage", "AI usage");
    const u = s.usage;
    add("usage", `AI spend: ${u.todayUsd === null ? "unknown" : `$${u.todayUsd.toFixed(2)}`} today, ${u.monthUsd === null ? "unknown" : `$${u.monthUsd.toFixed(2)}`} this month${u.estimated ? " (partly estimated)" : ""}${u.unpricedThisMonth ? `; ${u.unpricedThisMonth} records have no price` : ""}.`);
  };
  const repos = () => {
    if (!s.repositories) return unavailable("repositories", "Repositories");
    add("repositories", `Repositories: ${s.repositories.checked} of ${s.repositories.total} checked, ${s.repositories.passing} passing CI${s.repositories.failing.length ? `, failing: ${s.repositories.failing.join(", ")}` : ""}.`);
  };
  const agents = () => add("agents", `Agents: ${s.agents.working} working, ${s.agents.available} available, ${s.agents.unknown} not verified, of ${s.agents.total}.`);

  switch (intent) {
    case "brief":
      incidents();
      approvals();
      missions();
      tasks();
      workflows(false);
      outputs();
      usage();
      agents();
      break;
    case "business-review":
      missions();
      outputs();
      usage();
      workflows(false);
      break;
    case "projects":
      repos();
      tasks();
      missions();
      break;
    case "risks":
      incidents();
      health();
      if (s.missions?.emergencyStop) add("missions", `Emergency stop is on: ${s.missions.emergencyStop}.`);
      approvals();
      break;
    case "priorities": {
      // Fixed order: critical incidents, then what waits for Khaneil, then blocked work, then failures.
      const crit = s.incidents.filter((i) => i.severity === "critical");
      crit.forEach((i, n) => add(i.source, `${n + 1}. Fix: ${i.title}.`));
      s.approvals.slice(0, 5).forEach((a, n) => add("approvals", `${crit.length + n + 1}. Decide: ${a.label}.`));
      const next = crit.length + Math.min(5, s.approvals.length) + 1;
      if (s.missions?.blocked) add("missions", `${next}. Unblock ${plural(s.missions.blocked, "mission")}.`);
      if (s.tasks?.blocked) add("tasks", `${next + (s.missions?.blocked ? 1 : 0)}. Unblock ${plural(s.tasks.blocked, "task")}.`);
      if (s.workflows?.failures24h) add("workflows", `Then: look at ${plural(s.workflows.failures24h, "failed n8n run")} from the last 24 h.`);
      if (!out.length) add("approvals", "Nothing urgent in the sources that could be read.");
      break;
    }
    case "failed-workflows":
      workflows(true);
      if (s.workflows && !s.workflows.recent.some((r) => r.status === "error" || r.status === "crashed")) add("workflows", "No failed run among the recent n8n runs.");
      health();
      break;
    default:
      break;
  }
  return out;
}

function missionPlan(objective: string, now: number) {
  const req = validateMissionRequest({ objective, mode: "dry_run" }, now);
  if (!req.ok) return { problems: req.problems, value: null };
  const planned = planMission(req.value);
  if (!planned.ok) return { problems: [planned.reason], value: null };
  return { problems: [], value: { req: req.value, planned: planned.value } };
}

/**
 * The lifecycle's first five steps: receive the objective, retrieve context, generate the plan,
 * identify dependencies and risks, validate permissions. The rest (approval, dispatch, monitoring,
 * consolidation, presentation) happen through the missions engine and are tracked by the request record.
 */
export function buildExecutivePlan(request: string, state: OperationalState, now: number): ExecutivePlan {
  const intent = interpret(request);
  const heldActions = sensitiveActionsAsked(request);
  const held = heldActions.map((a) => ({ action: a, label: SENSITIVE_ACTIONS[a].label }));
  const base = { request, intent: intent.id, intentLabel: intent.label, kind: intent.kind, context: contextOf(intent.id, state), held };

  if (intent.kind === "answer") {
    const findings = findingsFor(intent.id, state);
    const stale = base.context.filter((c) => c.freshness === "stale" || c.freshness === "unavailable");
    return {
      ...base,
      steps: base.context.map((c, i) => ({ key: `read-${i}`, title: `Read ${c.label}`, owner: "atlas", ownerLabel: "Atlas (no model)", dependsOn: [], kind: "read" })),
      findings,
      risks: stale.length ? [`Based partly on stale or unavailable sources: ${stale.map((c) => c.label).join(", ")}.`] : [],
      mission: null,
      approval: { required: false, reason: "Read only: nothing runs, nothing is sent." },
      problems: [],
    };
  }

  const objective = intent.objective ?? request;
  const drafted = missionPlan(objective, now);
  if (!drafted.value)
    return { ...base, steps: [], findings: [], risks: [], mission: null, approval: { required: true, reason: "Every mission needs Khaneil's approval." }, problems: drafted.problems };
  const { plan, heldForOwner } = drafted.value.planned;
  const steps: PlanStep[] = plan.tasks.map((t) => ({
    key: t.key,
    title: t.title,
    owner: t.agentId,
    ownerLabel: `${deptLead.get(t.department)?.name ?? t.department}`,
    dependsOn: t.dependsOn,
    kind: t.kind === "approval_gate" ? "approval" : t.kind === "review" ? "review" : t.kind === "report" ? "report" : "work",
  }));
  const allHeld = [...new Set([...heldActions, ...heldForOwner])].map((a) => ({ action: a, label: SENSITIVE_ACTIONS[a].label }));
  const risks = [
    ...plan.risk.items.map((r) => `${r.risk} (${r.mitigation})`),
    ...(state.missions?.emergencyStop ? [`Emergency stop is on: the engine will hold every send (${state.missions.emergencyStop}).`] : []),
    ...(state.missions && !state.missions.live ? ["Live missions are off on the site: this runs as a dry run (simulated work, nothing spent)."] : []),
  ];
  return {
    ...base,
    held: allHeld,
    steps,
    findings: [],
    risks,
    mission: { objective, title: drafted.value.req.title, plan, budgetUsd: drafted.value.req.budgetUsd },
    approval: { required: true, reason: "A plan is a preview. Sending it creates a mission that waits for Khaneil's approval in the Task Center before any agent starts." },
    problems: state.missions ? [] : ["The missions engine can't be reached from here (it runs on the hosted web page), so this plan can be previewed but not sent."],
  };
}

// ---- Request lifecycle -------------------------------------------------------------------------

export const REQUEST_STATES = ["RECEIVED", "PLANNED", "AWAITING_APPROVAL", "DISPATCHED", "MONITORING", "CONSOLIDATED", "PRESENTED", "REFUSED", "CANCELLED"] as const;
export type RequestState = (typeof REQUEST_STATES)[number];

const NEXT: Record<RequestState, readonly RequestState[]> = {
  RECEIVED: ["PLANNED", "REFUSED"],
  PLANNED: ["PRESENTED", "AWAITING_APPROVAL", "CANCELLED"],
  AWAITING_APPROVAL: ["DISPATCHED", "CANCELLED", "REFUSED"],
  DISPATCHED: ["MONITORING", "REFUSED", "CANCELLED"],
  MONITORING: ["CONSOLIDATED", "CANCELLED", "REFUSED"],
  CONSOLIDATED: ["PRESENTED"],
  PRESENTED: [],
  REFUSED: [],
  CANCELLED: [],
};

export interface AuditEntry {
  at: string;
  from: RequestState | null;
  to: RequestState;
  /** Who moved it: Khaneil's own button, or Atlas reading the engine. Never a model. */
  actor: "Khaneil" | "Atlas";
  note: string;
}

export interface ExecutiveRequest {
  id: string;
  text: string;
  createdAt: string;
  state: RequestState;
  plan: ExecutivePlan;
  missionId: string | null;
  audit: AuditEntry[];
}

export class TransitionError extends Error {}

/** One state change, checked against the lifecycle; an illegal move throws and changes nothing. */
export function transition(r: ExecutiveRequest, to: RequestState, actor: AuditEntry["actor"], note: string, at: string, patch: Partial<Pick<ExecutiveRequest, "missionId">> = {}): ExecutiveRequest {
  if (!NEXT[r.state].includes(to)) throw new TransitionError(`A request can't go from ${r.state} to ${to}.`);
  return { ...r, ...patch, state: to, audit: [...r.audit, { at, from: r.state, to, actor, note }] };
}

/** Receive, plan, and either present an answer or wait for Khaneil to send the mission. */
export function newRequest(text: string, state: OperationalState, now: number): ExecutiveRequest {
  const at = new Date(now).toISOString();
  const plan = buildExecutivePlan(text, state, now);
  const id = `exec-${now.toString(36)}-${Math.abs(hash(text)).toString(36)}`;
  let r: ExecutiveRequest = { id, text, createdAt: at, state: "RECEIVED", plan, missionId: null, audit: [{ at, from: null, to: "RECEIVED", actor: "Khaneil", note: "Objective received." }] };
  r = transition(r, "PLANNED", "Atlas", `${plan.kind === "answer" ? "Answer" : "Mission plan"} drafted from ${plan.context.length} sources, no model.`, at);
  if (plan.kind === "answer") return transition(r, "PRESENTED", "Atlas", `${plural(plan.findings.length, "finding")} presented.`, at);
  if (plan.problems.length && !plan.mission) return transition(r, "CANCELLED", "Atlas", plan.problems.join(" "), at);
  return r;
}

/** Atlas follows the mission's own state; it never decides it. */
export function followMission(r: ExecutiveRequest, missionState: string | null, at: string): ExecutiveRequest {
  if (!r.missionId || !missionState) return r;
  let out = r;
  if (out.state === "DISPATCHED" && missionState !== "AWAITING_APPROVAL" && missionState !== "PLANNING" && missionState !== "DRAFT") out = transition(out, "MONITORING", "Atlas", `Mission is ${missionState}.`, at);
  if (out.state === "MONITORING" && missionState === "COMPLETED") out = transition(transition(out, "CONSOLIDATED", "Atlas", "Mission completed; report accepted in the engine.", at), "PRESENTED", "Atlas", "Results ready in the mission's report and the Output Library.", at);
  if ((out.state === "MONITORING" || out.state === "DISPATCHED") && (missionState === "FAILED" || missionState === "CANCELLED")) out = transition(out, missionState === "FAILED" ? "REFUSED" : "CANCELLED", "Atlas", `Mission ${missionState.toLowerCase()}.`, at);
  return out;
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

// ---- History store (this device) ---------------------------------------------------------------

export const EXEC_KEY = "atlas:executive-intel";
export const EXEC_CAP = 50;

export function loadRequests(read: () => string | null): ExecutiveRequest[] {
  try {
    const raw = read();
    const v = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(v) ? v.filter((r): r is ExecutiveRequest => !!r && typeof r === "object" && typeof (r as ExecutiveRequest).id === "string" && REQUEST_STATES.includes((r as ExecutiveRequest).state)).slice(0, EXEC_CAP) : [];
  } catch {
    return [];
  }
}

export const saveRequests = (rs: readonly ExecutiveRequest[]) => JSON.stringify(rs.slice(0, EXEC_CAP));
