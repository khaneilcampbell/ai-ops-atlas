import type { MissionResults } from "./results";
// Organizational missions: the shared data model (Phase 1, 2026-11-29).
//
// A mission is one executive objective that several departments work on together. Yusuf Demir
// (agent-operations-lead, Agent Operations Center) coordinates it; department leads and their
// agents, as registered in catalog/*.yaml, do the work. This file is used by the site's engine
// (server/missions/), the tests and, from Phase 3, the Mission Control workspace, so the browser and
// the server agree on one shape. Nothing here holds a secret.
//
// It sits beside the Atlas Executive control plane (src/executive/control/) and reuses its pieces:
// approval binding and hashing (policy.ts), the Agent Registry read (server/executive/roster.ts),
// the capability grants (src/intelligence/capabilities.ts), atlas.approvals for every decision and
// atlas.memory_items for knowledge. See docs/organizational-missions.md.

/** The human at the top of the organization. Approves missions, gates and every sensitive action. */
export const EXECUTIVE_OWNER = "Khaneil";

/** Yusuf Demir's catalog agent: the mission coordinator. */
export const MISSION_COORDINATOR = "agent-operations-lead";

// ---- Mission lifecycle -------------------------------------------------------------------------

/** DRAFT → PLANNING → AWAITING_APPROVAL → APPROVED → RUNNING → REVIEW → COMPLETED, plus side states. */
export const MISSION_STATES = [
  "DRAFT",
  "PLANNING",
  "AWAITING_APPROVAL",
  "APPROVED",
  "RUNNING",
  "REVIEW",
  "COMPLETED",
  "BLOCKED",
  "FAILED",
  "PAUSED",
  "CANCELLED",
] as const;
export type MissionState = (typeof MISSION_STATES)[number];

export const MISSION_STATE_LABEL: Record<MissionState, string> = {
  DRAFT: "Draft",
  PLANNING: "Planning",
  AWAITING_APPROVAL: "Waiting for your approval",
  APPROVED: "Approved",
  RUNNING: "Running",
  REVIEW: "Ready for your review",
  COMPLETED: "Completed",
  BLOCKED: "Blocked",
  FAILED: "Failed",
  PAUSED: "Paused",
  CANCELLED: "Cancelled",
};

/**
 * A mission's state in plain words, with its mode: an accepted dry run reads "Dry run finished", never
 * "Completed", because nothing real ran (Khaneil's pick, 2026-12-26, after ATLAS-017 read as done).
 */
export function missionStateLabel(state: MissionState, mode?: string | null): string {
  if (state === "COMPLETED" && mode === "dry_run") return "Dry run finished";
  return MISSION_STATE_LABEL[state] ?? state;
}

export const TERMINAL_MISSION_STATES: ReadonlySet<MissionState> = new Set([
  "COMPLETED",
  "FAILED",
  "CANCELLED",
]);

// ---- Task lifecycle ----------------------------------------------------------------------------

/**
 * skipped: a conditional task whose condition was not met (counts as settled for its dependents).
 * awaiting_approval: an approval gate (or a task that needs Khaneil) waiting on atlas.approvals.
 */
export const TASK_STATES = [
  "pending",
  "ready",
  "dispatching",
  "running",
  "awaiting_approval",
  "completed",
  "failed",
  "blocked",
  "skipped",
  "cancelled",
] as const;
export type MissionTaskState = (typeof TASK_STATES)[number];
export const TERMINAL_TASK_STATES: ReadonlySet<MissionTaskState> = new Set([
  "completed",
  "skipped",
  "cancelled",
  "failed",
]);
/** States that satisfy a dependency. A failed or cancelled dependency never unblocks anything. */
export const SATISFIED_TASK_STATES: ReadonlySet<MissionTaskState> = new Set([
  "completed",
  "skipped",
]);

// ---- Departments -------------------------------------------------------------------------------

export const DEPARTMENT_IDS = [
  "agent_operations",
  "command_center",
  "business_operations",
  "ai_engineering",
  "product_growth",
  "security_infrastructure",
  // Khaneil's seven departments (2026-12-04): need migration 0006 on the database.
  "personal_career",
  "financial_intelligence",
] as const;
export type DepartmentId = (typeof DEPARTMENT_IDS)[number];

/** What kind of node a plan step is. */
export type NodeKind =
  /** Department work: research, requirements, design, a prototype, a plan. */
  | "work"
  /** A review that passes or sends findings back to the department it reviews. */
  | "review"
  /** Khaneil decides. Nothing downstream runs until he approves. */
  | "approval_gate"
  /** Yusuf consolidates verified results (no model, no outside effect). */
  | "report";

// ---- Autonomy ----------------------------------------------------------------------------------

/** Khaneil's three mission autonomy levels (2026-11-29). Default 2. */
export const MISSION_AUTONOMY = [1, 2, 3] as const;
export type MissionAutonomy = (typeof MISSION_AUTONOMY)[number];
export const MISSION_AUTONOMY_LABEL: Record<MissionAutonomy, string> = {
  1: "Level 1 · Advisory",
  2: "Level 2 · Supervised execution",
  3: "Level 3 · Controlled autonomy",
};
export const MISSION_AUTONOMY_NOTE: Record<MissionAutonomy, string> = {
  1: "Agents research, analyse and recommend. Nothing that writes or spends runs without your approval.",
  2: "Agents run approved internal work and budgeted research; anything sensitive waits for you.",
  3: "Agents coordinate the approved mission on their own inside its budget, permissions and limits. Sensitive actions still wait for you.",
};
export const DEFAULT_MISSION_AUTONOMY: MissionAutonomy = 2;

export type Priority = "low" | "medium" | "high" | "critical";
export const PRIORITIES: readonly Priority[] = [
  "low",
  "medium",
  "high",
  "critical",
];

/** dry_run: no outside call, no spend; outputs are labelled simulated and never become knowledge. */
export type MissionMode = "dry_run" | "live";

// ---- Plans -------------------------------------------------------------------------------------

/** Run this node only when an earlier review ended a certain way. */
export interface RunCondition {
  task: string;
  outcome: "passed" | "changes_requested";
}

export interface MissionTaskPlan {
  /** Stable key inside the plan (lowercase, dashes). */
  key: string;
  title: string;
  kind: NodeKind;
  department: DepartmentId;
  /** The work kind (departments.ts). Decides who may do it, its tools and its autonomy level. */
  work: string;
  /** Catalog agent responsible. Must belong to the department. */
  agentId: string;
  dependsOn: string[];
  /** Review nodes: the work node a failed review sends findings back to. */
  reviews?: string;
  runIf?: RunCondition;
  /** Approval gates: the later tasks this approval also authorizes (bound to their exact agent, work and cost). */
  authorizes?: string[];
  /** Deliverable ids (templates.ts DELIVERABLES) this node must hand over. */
  deliverables: string[];
  /** What "done" means, checked by Atlas's code, never by a model's word. */
  acceptance: string[];
  maxCostUsd: number;
  /**
   * Real-world execution work (ATLAS-EXEC-001): the exact public pages the step may open. Written by Atlas's
   * template, never by a model; the site checks each against the tool's approved sites again before use.
   */
  targets?: string[];
}

/** Personal objectives are kept away from business agents' context, and the reverse. */
export type MissionClassification = "business" | "personal";

export interface MissionPlan {
  schema: "atlas-mission-plan/1";
  template: string | null;
  /** Absent on plans made before 2026-12-04, which were all business. */
  classification?: MissionClassification;
  /** Yusuf's one-paragraph summary of the plan. */
  summary: string;
  departments: DepartmentId[];
  tasks: MissionTaskPlan[];
  successCriteria: string[];
  deliverables: string[];
  estimatedCostUsd: number;
  risk: RiskAssessment;
  /**
   * How the mission runs, worked out by Atlas's own code from the checked plan (strategy.ts). Never
   * taken from a submitted or model-suggested plan: checkMissionPlan drops any strategy it is given
   * and works it out again. Absent on plans made before 2026-12-10.
   */
  strategy?: StrategyDecision;
}

// ---- Execution strategy (strategy.ts) -----------------------------------------------------------

/** From simplest to most involved. Atlas picks the simplest one the plan needs. */
export const EXECUTION_STRATEGIES = [
  "deterministic_workflow",
  "single_agent",
  "sequential_pipeline",
  "parallel_workers",
  "generator_verifier",
  "hierarchical_mission",
] as const;
export type ExecutionStrategy = (typeof EXECUTION_STRATEGIES)[number];

/** Whether the agent a task names can really do it in this mission's mode. */
export interface AssignmentCheck {
  task: string;
  work: string;
  agentId: string;
  /** ready: can run in this mode. dry_run_only: fine for a dry run, can't run live yet. blocked: a live task that won't be sent. */
  status: "ready" | "dry_run_only" | "blocked";
  reason: string;
  toolsNeeded: string[];
  toolsHeld: string[];
  /** A verified n8n adapter runs this work (adapters.ts LIVE_ADAPTERS). Always true for local work. */
  liveAdapter: boolean;
  /** Other members of the department who hold every tool this work needs. assign.ts picks one only when the usual lead can't do the step. */
  capableAlternates: string[];
  /** Share of live attempts of this work that succeeded, or null when Atlas has no record. */
  reliability: number | null;
  /** This agent's saved scores for this work (atlas.mission_evaluations), or null when it has none. */
  trackRecord?: TrackRecord | null;
}

/** An agent's past live results for one kind of work, from saved mission evaluations. */
export interface TrackRecord {
  /** Steps scored. */
  scored: number;
  /** Average score 0 to 100 over the scored steps that could be measured, or null. */
  avgScore: number | null;
}

/** A step Atlas gave to someone other than the usual lead, before Khaneil approved the plan. */
export interface Reassignment {
  task: string;
  work: string;
  from: string;
  to: string;
  reason: string;
}

export interface StrategyDecision {
  schema: "atlas-strategy/1";
  selected: ExecutionStrategy;
  /** Every other strategy, with why it wasn't chosen. */
  alternatives: { strategy: ExecutionStrategy; whyNot: string }[];
  rationale: string[];
  signals: {
    /** Tasks that do work (not the coordinator's plan/report steps, not approval gates). */
    workTasks: number;
    reviewTasks: number;
    agents: number;
    /** Departments doing work, Atlas Command Center's coordinator not counted. */
    departments: number;
    approvalGates: number;
    /** Most different agents whose work can run at the same time. */
    maxParallel: number;
    /** Longest chain of work tasks that wait on each other. */
    longestChain: number;
    /** Work tasks that need a model or an outside call. */
    modelSteps: number;
  };
  estimatedCostUsd: number;
  /** Model calls one pass of the plan would make live, against the mission limit. */
  estimatedModelCalls: number;
  dependencies: { task: string; dependsOn: string[] }[];
  /** The limits and approvals that bound this mission, in plain words. */
  policies: string[];
  assignments: AssignmentCheck[];
  /** Problems worth Khaneil's attention before approving, e.g. a review by the same agent that did the work. */
  warnings: string[];
  /** Steps given to a capable backup because the usual lead couldn't do them (assign.ts). */
  reassigned?: Reassignment[];
}

export interface RiskAssessment {
  level: "low" | "medium" | "high";
  items: { risk: string; mitigation: string }[];
}

/** What Khaneil submits from Create Mission. */
export interface MissionRequest {
  objective: string;
  title?: string;
  priority?: Priority;
  desiredOutcome?: string;
  budgetUsd?: number;
  deadline?: string;
  deliverables?: string[];
  autonomy?: MissionAutonomy;
  constraints?: string[];
  /** Reusable template id (ATLAS-001). Without one Yusuf composes the plan from department contracts. */
  template?: string;
  mode?: MissionMode;
  /**
   * Work kinds a planning model suggested (modelPlan.ts). Only known department work is kept, and the
   * deterministic planner still decides order, gates, agents and costs.
   */
  suggestedWork?: string[];
  /**
   * The strategic objective this mission works towards, by its goal code (BJR-001...). The engine links
   * the mission to that goal's atlas.goals row and refuses it unless the objective is active.
   */
  goalCode?: string;
  /** Why this mission serves no goal; kept as its first constraint ("No goal, because ..."). Not with goalCode. */
  noGoalReason?: string;
  classification?: MissionClassification;
}

// ---- Limits ------------------------------------------------------------------------------------

/** Hard limits for every mission, whoever drafts its plan. Enforced in code. */
export const MISSION_LIMITS = {
  maxObjectiveChars: 600,
  maxTasks: 16,
  /** Deliverables one plan may name (PASSION-001 has 13 since the launch drafts, 2026-12-17). */
  maxDeliverables: 16,
  maxDepth: 14,
  maxDependencies: 4,
  maxTaskCostUsd: 2,
  maxMissionBudgetUsd: 10,
  defaultBudgetUsd: 3,
  /** Live attempts per task, first try included. */
  maxAttempts: 3,
  /** Times a review may send work back before the mission blocks for Khaneil. */
  maxRevisions: 2,
  /** Information requests one task may raise. */
  maxInfoRequests: 3,
  /** Executive → coordinator → department lead/agent. No agent may delegate further. */
  maxDelegationDepth: 2,
  /** Seconds a dispatched task may run before its lease runs out. */
  taskTimeoutSeconds: 900,
  maxActiveMissions: 3,
  /** Output tokens one task's model calls may use (Phase 2 adapters enforce it per call). */
  maxTaskOutputTokens: 8000,
  approvalTtlHours: 72,
  /** Model calls one live mission may make, counted per dispatched attempt (adapters.ts). */
  // 16 (2026-12-17, "finish what's missing" #2): Path to First Revenue makes 10 model steps, and the costing and
  // go/no-go self-checks add 2 once published, so 12 left no room for a single retry. Spend stays capped per step
  // and by the mission budget.
  // 20 (2026-12-30, Khaneil: "fix Leila set limit to 20 calls"): Leila's crew allows 6 calls a try, so 16 left
  // room for two tries and a refused third (ATLAS-019); 20 fits three full tries plus a 2-call step.
  maxModelCallsPerMission: 20,
  /** Hours from creation after which a live mission sends nothing new. */
  maxMissionHours: 72,
} as const;

/** Khaneil's lifecycle names (spec 1B), read from the state machines in lifecycle.ts. */
export const LIFECYCLE = [
  "Draft",
  "Planned",
  "Assigned",
  "Running",
  "Awaiting Approval",
  "Validating",
  "Completed",
  "Failed",
  "Blocked",
  "Cancelled",
  "Retrying",
  "Needs Review",
] as const;
export type Lifecycle = (typeof LIFECYCLE)[number];

// ---- Views (what the API returns) --------------------------------------------------------------

export interface MissionTaskView {
  id: string;
  key: string;
  title: string;
  kind: NodeKind;
  department: DepartmentId;
  work: string;
  agentId: string;
  agentName: string;
  state: MissionTaskState;
  dependsOn: string[];
  reviews: string | null;
  runIf: RunCondition | null;
  outcome: "passed" | "changes_requested" | null;
  attempts: number;
  revisions: number;
  maxCostUsd: number;
  costUsd: number;
  approvalId: string | null;
  externalExecutionId: string | null;
  blockedReason: string | null;
  error: string | null;
  findings: string[];
  /**
   * The findings of the task's latest completed, live completion report (department_handoffs). `findings` above
   * holds review findings only, so a work step's own results live here (Yusuf's profile read the wrong one,
   * ATLAS-022, 2026-12-30). Absent when the task has no such report.
   */
  reportFindings?: string[];
  deliverables: string[];
  startedAt: string | null;
  finishedAt: string | null;
  /** Khaneil's lifecycle name for the task (lifecycle.ts taskLifecycle). */
  lifecycle?: Lifecycle;
}

export interface MissionView {
  id: string;
  code: string;
  title: string;
  objective: string;
  desiredOutcome: string | null;
  sponsor: string;
  coordinator: string;
  state: MissionState;
  /** Khaneil's lifecycle name for the mission (lifecycle.ts missionLifecycle). */
  lifecycle?: Lifecycle;
  stateReason: string | null;
  priority: Priority;
  autonomy: MissionAutonomy;
  mode: MissionMode;
  budgetUsd: number;
  spentUsd: number;
  deadline: string | null;
  constraints: string[];
  /** Khaneil's "Free AI only for this mission" switch (ATLAS-CTRL-001 Phase 4): paid AI steps are held. Older sites leave it out. */
  freeAiOnly?: boolean;
  partial: boolean;
  plan: MissionPlan | null;
  planProblems: string[];
  approvalId: string | null;
  /** The atlas.goals row (a strategic objective) this mission works towards, or null. */
  goalId?: string | null;
  /** That goal's code (LS-001, BJR-002...), so the Explorer can link the mission to its objective. */
  goalCode?: string | null;
  /** Goal vs forecast vs Stripe-recorded sales, for a live mission in review or accepted (results.ts). */
  results?: MissionResults | null;
  tasks: MissionTaskView[];
  progress: {
    done: number;
    total: number;
    blocked: number;
    awaitingApproval: number;
  };
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

/** The part of a mission the truth words read (UX-003, strategy/goalCard missionLine). */
export type CardMission = Pick<MissionView, "id" | "code" | "title" | "state" | "goalId" | "createdAt" | "progress" | "budgetUsd" | "spentUsd" | "mode">;

export interface MissionEventView {
  id: number;
  missionId: string;
  taskId: string | null;
  kind: string;
  fromState: string | null;
  toState: string | null;
  actor: string;
  detail: string | null;
  at: string;
}

export interface HandoffView {
  id: string;
  missionId: string;
  fromTask: string | null;
  toTask: string | null;
  sourceDepartment: DepartmentId;
  targetDepartment: DepartmentId;
  sourceAgent: string;
  targetAgent: string;
  messageType: string;
  status: string;
  deliverableIds: string[];
  at: string;
}

/** The latest version of one deliverable, as Atlas stored and checked it. */
export interface DeliverableView {
  key: string;
  version: number;
  title: string;
  taskId: string | null;
  summary: string | null;
  /** What the report points at: web sources, n8n executions, tasks. Links only, never secrets. */
  evidence: { kind: string; ref: string; title?: string }[];
  verified: boolean;
  dryRun: boolean;
  createdBy: string;
  at: string;
}

/** GET /api/missions/overview: the latest missions plus the switches that decide what can run. */
export interface MissionsOverview {
  missions: MissionView[];
  /** ATLAS_MISSIONS_LIVE is "true" on the site. */
  live: boolean;
  /** The orchestrator's n8n keys are set on the site. */
  orchestrator: boolean;
  /** The emergency stop's reason while it is on (or can't be read), otherwise null. */
  emergencyStop: string | null;
}

/**
 * GET /api/missions/learning: what live missions taught Atlas, read from the server (Learning card,
 * design 2A). Scores are the fixed-rule evaluations in atlas.mission_evaluations; lessons are the
 * agents' own unverified lines in atlas.memory_items; memory is counted by category and kind.
 */
export interface MissionLearning {
  /** False before migration 0015: no scores are kept yet. */
  scoresKept: boolean;
  scores: { agentId: string; work: string; steps: number; avgScore: number | null; lastAt: string }[];
  lessons: { id: string; agentId: string | null; title: string; content: string; missionCode: string | null; createdAt: string }[];
  /** Live memory (not retired, not expired). */
  memory: { total: number; verified: number; unverified: number; lessons: number; byCategory: Record<string, number> };
}

/** GET /api/missions/<id>: one mission with its history, handoffs and deliverables. */
export interface MissionDetail {
  mission: MissionView;
  events: MissionEventView[];
  handoffs: HandoffView[];
  deliverables: DeliverableView[];
}
