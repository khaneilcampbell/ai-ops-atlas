// Agent Registry model. Manifest fields (maintained by hand in catalog/*.yaml) live in
// `RegistryManifest`; everything observed at runtime lives in `Telemetry` and is never
// written back to a manifest. `null` always means "nobody has documented this".

import type { AgentTier, AutomationCategory } from "../catalog/taxonomy";

export const CLASSIFICATIONS = ["A", "B", "C", "D", "E", "F"] as const;
export type Classification = (typeof CLASSIFICATIONS)[number] | "unclassified";

export const CLASSIFICATION_INFO: Record<Classification, { label: string; short: string; description: string }> = {
  A: { label: "AI Agent", short: "AI agent", description: "Uses an AI model to interpret inputs, reason about tasks or select actions within defined boundaries." },
  B: { label: "AI-Assisted Workflow", short: "AI-assisted", description: "Uses an AI model inside a predefined workflow." },
  C: { label: "Deterministic Automation", short: "Automation", description: "Performs predefined steps without AI-driven decisions." },
  D: { label: "CI/CD Pipeline", short: "CI/CD", description: "Runs tests, builds, validation or deployment workflows." },
  E: { label: "Utility or Integration", short: "Integration", description: "Provides a reusable capability or connects systems without carrying out an agent mission." },
  F: { label: "Planned Agent", short: "Planned", description: "A proposed capability that has not been implemented." },
  unclassified: { label: "Unclassified", short: "Unclassified", description: "No classification declared in the manifest." },
};

export const CONFIDENCES = ["verified", "provisional", "unverified"] as const;
export type Confidence = (typeof CONFIDENCES)[number];

export const CATEGORIES = ["engineering", "security", "business", "data", "career", "infrastructure"] as const;
export type Category = (typeof CATEGORIES)[number] | "uncategorized";

export const CATEGORY_LABEL: Record<Category, string> = {
  engineering: "Engineering & Development",
  security: "Security & Compliance",
  business: "Business Operations",
  data: "Data & Intelligence",
  career: "Career & Productivity",
  infrastructure: "Infrastructure & Operations",
  uncategorized: "Uncategorized",
};

export const TRIGGER_TYPES = ["manual", "scheduled", "event", "continuous"] as const;
export type TriggerType = (typeof TRIGGER_TYPES)[number];
export const TRIGGER_LABEL: Record<TriggerType, string> = { manual: "Manual", scheduled: "Scheduled", event: "Event-driven", continuous: "Continuous" };

export const AUTONOMY_LEVELS = [0, 1, 2, 3, 4] as const;
export type AutonomyLevel = (typeof AUTONOMY_LEVELS)[number];
export const AUTONOMY_INFO: Record<AutonomyLevel, { label: string; description: string }> = {
  0: { label: "Observe", description: "Read-only data collection and monitoring." },
  1: { label: "Recommend", description: "Generates insights and proposed actions without making external changes." },
  2: { label: "Approval required", description: "Prepares actions that need explicit human authorization before they run." },
  3: { label: "Limited autonomous execution", description: "Performs approved, narrowly scoped actions with predefined controls." },
  4: { label: "Advanced orchestration", description: "Coordinates multiple agents under explicit policies, permission boundaries and audit controls." },
};

export const RISK_LEVELS = ["low", "medium", "high"] as const;
export type Risk = (typeof RISK_LEVELS)[number];

export const SENSITIVITIES = ["public", "internal", "confidential", "restricted"] as const;
export type Sensitivity = (typeof SENSITIVITIES)[number];

export const KPI_KINDS = ["reliability", "quality", "cost", "throughput", "other"] as const;
export type KpiKind = (typeof KPI_KINDS)[number];

/**
 * How Atlas can measure a KPI. The first four come from run telemetry the app reads; the last four are
 * figures the Atlas database records and the work reports judge (ops/self-reports/engine.cjs MEASURES):
 * verified mission deliverables, goal contributions, reviews passed by another agent, memory Khaneil verified.
 */
export const KPI_MEASURES = ["run_success_rate", "runs_last_30d", "avg_duration_minutes", "month_spend_usd", "verified_deliverables", "goal_contributions", "reviews_passed", "verified_memory"] as const;
export type KpiMeasure = (typeof KPI_MEASURES)[number];

export interface Kpi {
  name: string;
  kind: KpiKind;
  /** The target as written by a person, for example "≥ 95% of runs succeed". */
  target: string | null;
  /** Numeric target for comparison with an observed value, when the KPI has one. */
  targetValue: number | null;
  /** "min" means observed should be at least the target, "max" at most. */
  direction: "min" | "max" | null;
  /** Where the target comes from (a config value, a decision). */
  basis: string | null;
  /** How Atlas measures it; null when no telemetry is connected. */
  measure: KpiMeasure | null;
}

/** Hand-maintained registry fields from a manifest's `registry` block. */
export interface RegistryManifest {
  title?: string;
  suggestedTitle?: string;
  summary?: string;
  category?: Category;
  subcategory?: string;
  classification?: { type: Classification; confidence: Confidence; evidence?: string };
  /** Declared agent tier; Atlas infers one when this is absent. */
  tier?: AgentTier;
  /** Declared automation category; Atlas infers one when this is absent. */
  automationCategory?: AutomationCategory;
  version?: string;
  mission?: { purpose?: string; problem?: string; outcomes: string[]; beneficiaries: string[] };
  responsibilities?: { tasks: string[]; tools: string[]; inputs: string[]; outputs: string[]; dependencies: string[]; limitations: string[] };
  goals?: { objective?: string; reviewFrequency?: string; kpis: Kpi[] };
  execution?: { triggerType?: TriggerType; schedule?: string; environment?: string; stages: string[] };
  governance?: {
    autonomy?: AutonomyLevel;
    autonomyNote?: string;
    dataSensitivity?: Sensitivity;
    approval?: string;
    credentialOwner?: string;
    risk?: Risk;
    auditLog?: string;
    /** How to stop it at once without a deploy, and what stops. */
    killSwitch?: string;
    /** Limits that are always on (sends, spend or writes per period). */
    caps?: string;
  };
  cost?: { budget?: string; notes?: string };
  docs?: { technical?: string; runbook?: string; knownIssues: string[]; improvements: string[]; lastReview?: string | null };
  /** A persistent persona shown with the agent everywhere in Atlas. Display only: ids, tasks and permissions are unchanged. */
  identity?: AgentIdentityManifest;
  /** Agent Mission Contract (12 parts): purpose, objectives served and owned, capabilities by
   *  intelligence level, plays, inputs, deliverables, outcome KPIs, verification, collaboration,
   *  authority and budget. Declared only; it grants nothing. Checked by src/missions/agentContracts.ts. */
  contract?: MissionContract;
  /** Skills Engine assignments by tier (skill ids from catalog/skills/skills.yaml). Assigning a skill
   *  grants no tool: src/skills/authorize.ts also requires every tool in AGENT_GRANTS. */
  skills?: AgentSkills;
}

export interface AgentSkills {
  foundational: string[];
  departmental: string[];
  specialized: string[];
}

/** How much judgement an automation applies: watch, explain, choose, act, or change how it works from verified outcomes. */
export const INTELLIGENCE_LEVELS = ["observe", "understand", "decide", "execute", "adapt"] as const;
export type IntelligenceLevel = (typeof INTELLIGENCE_LEVELS)[number];

/** verified: a recorded run proves it. configured: built or published, not yet proven. simulated: shown in the
 *  app only (animation, routine). planned: agreed design, not built. */
export const EVIDENCE_STATES = ["verified", "configured", "simulated", "planned"] as const;
export type EvidenceState = (typeof EVIDENCE_STATES)[number];

/** How a play starts: a cron schedule (New York time), an outside event, or a request from Khaneil or a mission. */
export const PLAY_TRIGGERS = ["schedule", "event", "on_request"] as const;
export type PlayTrigger = (typeof PLAY_TRIGGERS)[number];

/** What kind of work a play is (Khaneil, 2026-12-11: "do not force every automation into the strategic
 *  hierarchy"). Only strategic plays credit a goal on recorded runs; standing responsibilities, maintenance
 *  and incident response still name the goals they support but never count as strategic contribution. */
export const PLAY_KINDS = ["strategic", "standing", "maintenance", "incident"] as const;
export type PlayKind = (typeof PLAY_KINDS)[number];

export const DELIVERABLE_FORMATS = ["md", "pdf", "xlsx", "email", "pull_request", "measurement", "record", "evidence"] as const;
export type DeliverableFormat = (typeof DELIVERABLE_FORMATS)[number];

/** Where the deliverable lands, so outcome verification knows where to look. */
export const DELIVERABLE_HOMES = ["library", "mission", "github", "goal_measurements", "sheet", "email", "atlas"] as const;
export type DeliverableHome = (typeof DELIVERABLE_HOMES)[number];

/** Where an outcome KPI is read. Run counts are deliberately absent: an execution is never an outcome. */
export const KPI_SOURCES = ["goal_measurements", "owner_confirmation", "mission_deliverables", "run_feedback"] as const;
export type KpiSource = (typeof KPI_SOURCES)[number];

/** One recurring, objective-linked job in a contract. */
export interface ContractPlay {
  /** Stable key, unique within the agent, used as `play:<key>` on recorded runs. */
  key: string;
  title: string;
  /** Goal codes this play moves (a subset of the contract's `serves`). */
  serves: string[];
  /** Strategic work, a standing responsibility, maintenance or incident response. */
  kind: PlayKind;
  level: IntelligenceLevel;
  evidence: { state: EvidenceState; proof?: string };
  trigger: PlayTrigger;
  /** Cron (New York time), required when trigger is "schedule". */
  cadence?: string;
  /** What the play reads or waits for. */
  inputs: string[];
  /** Catalog ids of the automations that carry it out (owned by this agent), or the agent's own id. */
  runs: string[];
  /** A mission work kind (src/missions/departments.ts WORK_KINDS) when missions dispatch it. */
  workKind?: string;
  deliverable: { key: string; format: DeliverableFormat; home: DeliverableHome };
  /** The observable result that makes one run of the play count as done. */
  doneWhen: string;
  /** Who checks the deliverable (khaneil or another agent's id) and the evidence they look at. */
  verify: { by: string; evidence: string[] };
  /** A goal whose atlas.goal_measurements this play writes (Khaneil verifies before it counts). */
  measures?: string;
  /** Plays that pick up this play's deliverable, as "agent/play". A finished run of this play queues each
   *  one as a Task Center task (server/data/runRecorder.ts); nothing runs the next play by itself. */
  handsTo?: string[];
}

/** A measurable outcome, read from a source that is not a run log. */
export interface ContractKpi {
  name: string;
  goal: string;
  unit: string;
  target: string;
  source: KpiSource;
}

export interface MissionContract {
  version: number;
  reviewed: string | null;
  /** 1. Strategic purpose, one sentence. */
  purpose: string;
  /** 2. Goal codes (atlas.goals / strategy seeds, Benjaire objectives, OBJ-###) the agent supports. */
  serves: string[];
  /** 3. Goals it is the accountable owner of (atlas.goals owner_agent_id); a subset of `serves`. */
  owns: string[];
  /** 3. The person it answers to. */
  accountableTo: string;
  /** 4. Every automation it owns, by intelligence level (catalog id -> level). */
  automations: Record<string, IntelligenceLevel>;
  /** 5-9. Objective-driven plays with inputs, triggers, deliverables and verification. */
  plays: ContractPlay[];
  /** 8. Outcome KPIs. */
  kpis: ContractKpi[];
  /** 10. Agents it hands work to or takes work from. */
  collaborates: string[];
  /** 11. Autonomy ceiling (no higher than governance.autonomy), categories that wait for Khaneil, and never-dos. */
  authority: { autonomy: number; approvals: string[]; never: string[] };
  /** 12. Model spend ceiling for all its plays, in USD a month (0 = model-free), and when it stops. */
  budget: { monthlyCapUsd: number; stopWhen: string[] };
}

/** One generated portrait, kept so it is reused, never regenerated per task. */
export interface PortraitRecord {
  /** Path under public/, such as "agents/atlas-release-manager.webp". */
  path: string;
  model?: string;
  jobId?: string;
  promptVersion?: number;
  generatedAt?: string | null;
}

/** `registry.identity` as written in a manifest. */
export interface AgentIdentityManifest {
  displayName: string;
  /** #RRGGBB. Marks identity only, never status. */
  accent?: string;
  intro?: string;
  voice?: string;
  /** Fixed appearance details, reused in any later portrait prompt. */
  appearance?: string;
  portrait?: PortraitRecord;
}

/** One execution as observed by Atlas or recorded by hand. */
export interface ExecutionRecord {
  at: string;
  result: "success" | "failure" | "running" | "other";
  label: string;
  url?: string;
  durationMs?: number | null;
  costUsd?: number | null;
  source: "github" | "atlas-intel" | "agent-feed" | "production" | "n8n" | "manual";
  /** For an owning agent's rolled-up history: the automation that ran it. */
  via?: string;
  /** A GitHub run on a branch other than the default one (a pull request, Dependabot). Kept in
   *  the history, but it doesn't decide the agent's status. */
  offMainline?: boolean;
}

/** Derived at runtime. Never stored in a manifest. */
export interface Telemetry {
  /** Where live execution data comes from, or null when nothing is connected. "automations" is an
   *  owning agent with no source of its own: the runs of the automations it owns (owned_by). */
  source: "github" | "atlas-intel" | "agent-feed" | "production" | "n8n" | "automations" | null;
  /** For "automations": the owned automations that have a live source, by name. */
  via?: string[];
  /** True when Atlas has looked at the source (the repository or the agent was loaded). */
  loaded: boolean;
  productionFresh?: boolean;
  productionSeenAt?: string;
  executions: ExecutionRecord[];
  lastVerifiedRun: ExecutionRecord | null;
  lastAnyRun: ExecutionRecord | null;
  successRate: number | null;
  failures: number;
  avgDurationMs: number | null;
  monthSpendUsd: number | null;
  monthBudgetUsd: number | null;
}

/** "verified" = Atlas has seen a successful run; "configured" = only a configuration exists. */
export type Operational = "verified" | "failing" | "configured" | "planned" | "unknown";
