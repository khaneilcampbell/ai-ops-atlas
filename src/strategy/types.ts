import type { Area } from "../data/records";

// The Life Strategy Center's goal model (Khaneil's brief, 2026-12-04). A strategic goal is a row of
// the shared atlas.goals table (db/migrations/0001 + 0007), the same table Benjaire's objectives
// (src/business/objectives.ts) activate into, so there is one goal registry, not two.
//
//   Life Vision → Strategic Domain → Annual Objective → Quarterly Milestone → Operational Initiative
//     → Agent Task (a Task Center or mission task with goal_id) → Verified Outcome (a measurement)
//
// Every value list here must match the CHECK lists in db/migrations/0007_life_strategy.sql;
// strategy.test.ts reads the migration and fails when they drift.

export const LIFE_DOMAIN_IDS = ["career", "business", "finance", "wellbeing", "lifestyle", "impact"] as const;
export type LifeDomainId = (typeof LIFE_DOMAIN_IDS)[number];

/** The area each domain is stored and access-scoped under. Agents are scoped by area (server/data/policy.ts). */
export const DOMAIN_AREA: Record<LifeDomainId, Area> = {
  career: "career",
  business: "business",
  finance: "finance",
  wellbeing: "life",
  lifestyle: "life",
  impact: "life",
};

/** Goal rows, top to bottom. Agent tasks and verified outcomes are other records that point at a goal. */
export const GOAL_LEVELS = ["vision", "domain", "annual", "quarterly", "initiative"] as const;
export type GoalLevel = (typeof GOAL_LEVELS)[number];
export const GOAL_LEVEL_LABEL: Record<GoalLevel, string> = {
  vision: "Life vision",
  domain: "Strategic domain",
  annual: "Annual objective",
  quarterly: "Quarterly milestone",
  initiative: "Operational initiative",
};

/** The same statuses as atlas.goals. "proposed" is a draft Khaneil hasn't confirmed. */
export const STRATEGY_GOAL_STATUSES = ["proposed", "active", "paused", "achieved", "dropped"] as const;
export type StrategyGoalStatus = (typeof STRATEGY_GOAL_STATUSES)[number];
export type StrategyPriority = "low" | "medium" | "high" | "critical";

export const METRIC_UNITS = ["usd", "count", "hours", "percent"] as const;
export type MetricUnit = (typeof METRIC_UNITS)[number];

/**
 * How progress is worked out. Never an AI-written percentage:
 * - verified_measurement: baseline → target, using the latest verified measurement;
 * - milestones: share of child goals Khaneil confirmed achieved;
 * - owner_confirmation: done only when Khaneil confirms it achieved.
 */
export const PROGRESS_METHODS = ["verified_measurement", "milestones", "owner_confirmation"] as const;
export type ProgressMethod = (typeof PROGRESS_METHODS)[number];

/**
 * standard: business or career records agents in that area may read.
 * personal: Khaneil's own life or money records; only the life or finance areas, which agents don't read.
 * health: optional well-being records; life area only, never served to any agent.
 */
export const SENSITIVITIES = ["standard", "personal", "health"] as const;
export type Sensitivity = (typeof SENSITIVITIES)[number];

export const MEASUREMENT_ORIGINS = ["owner", "agent", "system"] as const;
export type MeasurementOrigin = (typeof MEASUREMENT_ORIGINS)[number];

/** A strategic goal as the page sees it: the atlas.goals columns, camelCased. */
export interface StrategyGoal {
  /** atlas.goals id once stored; null for a draft that only exists in the seed list. */
  id: string | null;
  /** Stable human id: LS-001, BJR-001, LSV-001 (the vision). */
  code: string;
  level: GoalLevel;
  /** Parent goal code (in the seed list) or id (once stored). Null only for the vision. */
  parent: string | null;
  domain: LifeDomainId | null;
  title: string;
  description: string;
  successCriteria: string;
  priority: StrategyPriority;
  status: StrategyGoalStatus;
  /** YYYY-MM-DD; set by Khaneil. */
  targetDate: string | null;
  metricUnit: MetricUnit | null;
  baselineValue: number | null;
  targetValue: number | null;
  progressMethod: ProgressMethod;
  /** Proposed accountable agent (catalog id). Khaneil decides; the agent recommends and coordinates. */
  ownerAgentId: string | null;
  /** Other goal codes that should come first. */
  dependsOn: string[];
  sensitivity: Sensitivity;
  approvalRequired: boolean;
  budgetLimitUsd: number | null;
  /** When Khaneil confirmed this goal; null for every draft. */
  ownerConfirmedAt: string | null;
  archivedAt: string | null;
  updatedAt: string | null;
}

/** One measured value of a goal's metric (atlas.goal_measurements). */
export interface GoalMeasurement {
  goalCode: string;
  value: number;
  unit: MetricUnit;
  measuredAt: string;
  /** Where the number came from, in plain words. */
  source: string;
  evidenceUrl: string | null;
  origin: MeasurementOrigin;
  ownerVerifiedAt: string | null;
}

/** A progress figure with how it was reached, or why there isn't one. */
export type Progress =
  | { kind: "unknown"; reason: string }
  | { kind: "measured"; fraction: number; basis: string; current: number | null; at: string | null };
