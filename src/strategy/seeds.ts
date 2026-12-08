import { CHIEF_OF_STAFF_AGENT_ID, LIFE_DOMAINS } from "./domains";
import { DOMAIN_AREA, type LifeDomainId, type StrategyGoal } from "./types";

// Editable starting drafts for the Life Strategy Center (2026-12-04), now placeholders only. Every
// one is "proposed" and unconfirmed: nothing here is a commitment until Khaneil confirms it, sets
// its target and date, and Atlas stores it as an atlas.goals row. Personal money amounts (income,
// debt, savings) are deliberately left blank: this repository is public, and Khaneil enters those
// figures in Atlas, never in source. The only number kept is the Benjaire revenue milestone, a
// business figure already on Benjaire's own objective list.

export interface StrategySeed extends StrategyGoal {
  /** Benjaire objective ids (src/business/objectives.ts) this goal is measured through. */
  linkedObjectiveIds: string[];
  /** Why a field is blank, for Khaneil to see beside it. */
  note: string | null;
}

const draft = (): Pick<StrategySeed, "id" | "status" | "targetDate" | "ownerConfirmedAt" | "archivedAt" | "updatedAt" | "approvalRequired" | "budgetLimitUsd" | "baselineValue" | "dependsOn" | "linkedObjectiveIds" | "note"> => ({
  id: null,
  status: "proposed",
  targetDate: null,
  ownerConfirmedAt: null,
  archivedAt: null,
  updatedAt: null,
  approvalRequired: true,
  budgetLimitUsd: null,
  baselineValue: null,
  dependsOn: [],
  linkedObjectiveIds: [],
  note: null,
});

// Khaneil, 2026-12-08: his goals are private to him. This file is public, so it holds only
// placeholders ("Career goal 1"); his own wording, success criteria and notes live in atlas.goals
// (Supabase, read only through the owner-only routes on the signed-in web page) and lay over these.
const PRIVATE_WORDING = "Your wording is private: it's stored in your Atlas database and shows on the signed-in Atlas web page.";
const PRIVATE_CRITERIA = "Kept private in your Atlas database.";

const PERSONAL_AMOUNT = "Amount left blank on purpose: you enter it in Atlas when you confirm this goal.";

/** LSD-001..006, one per domain, in domain order. */
export const domainCode = (id: LifeDomainId) => `LSD-${String(LIFE_DOMAINS.findIndex((d) => d.id === id) + 1).padStart(3, "0")}`;

export const VISION_CODE = "LSV-001";

const vision: StrategySeed = {
  ...draft(),
  code: VISION_CODE,
  level: "vision",
  parent: null,
  domain: null,
  title: "Life vision",
  description: "In your own words: the life Atlas exists to help you build. Every domain and objective sits under it.",
  successCriteria: "Written and confirmed by Khaneil.",
  priority: "high",
  metricUnit: null,
  targetValue: null,
  progressMethod: "owner_confirmation",
  ownerAgentId: null,
  sensitivity: "standard",
};

const domainRows: StrategySeed[] = LIFE_DOMAINS.map((d) => ({
  ...draft(),
  code: domainCode(d.id),
  level: "domain",
  parent: VISION_CODE,
  domain: d.id,
  title: d.label,
  description: d.summary,
  successCriteria: "Its confirmed annual objectives are achieved.",
  priority: "medium",
  metricUnit: null,
  targetValue: null,
  progressMethod: "milestones",
  ownerAgentId: d.supportingAgentIds.length ? CHIEF_OF_STAFF_AGENT_ID : null,
  sensitivity: d.defaultSensitivity === "health" ? "personal" : d.defaultSensitivity,
}));

type ObjectiveInput = Pick<StrategySeed, "code" | "domain" | "title" | "description" | "successCriteria" | "priority" | "metricUnit" | "targetValue" | "progressMethod" | "ownerAgentId" | "sensitivity"> & Partial<Pick<StrategySeed, "linkedObjectiveIds" | "note" | "dependsOn">>;

const objective = (o: ObjectiveInput): StrategySeed => ({ ...draft(), level: "annual", parent: domainCode(o.domain!), ...o });

const objectives: StrategySeed[] = [
  objective({
    code: "LS-001",
    domain: "career",
    title: "Career goal 1",
    description: PRIVATE_WORDING,
    successCriteria: PRIVATE_CRITERIA,
    priority: "critical",
    metricUnit: "count",
    targetValue: 3,
    progressMethod: "verified_measurement",
    note: null,
    ownerAgentId: "career-studio-lead",
    sensitivity: "standard",
    dependsOn: ["LS-007", "LS-008"],
  }),
  objective({
    code: "LS-002",
    domain: "finance",
    title: "Finance goal 1",
    description: PRIVATE_WORDING,
    successCriteria: PRIVATE_CRITERIA,
    priority: "high",
    metricUnit: "usd",
    targetValue: null,
    progressMethod: "verified_measurement",
    ownerAgentId: null,
    sensitivity: "personal",
    note: PERSONAL_AMOUNT,
    dependsOn: ["LS-001"],
  }),
  objective({
    code: "LS-003",
    domain: "business",
    title: "Business goal 1",
    description: PRIVATE_WORDING,
    successCriteria: PRIVATE_CRITERIA,
    priority: "high",
    metricUnit: null,
    targetValue: null,
    progressMethod: "milestones",
    note: null,
    ownerAgentId: "commerce-operations-manager", // moved from benjaire-ops-monitor (Khaneil, 2026-12-06); Andre keeps measuring it
    sensitivity: "standard",
    linkedObjectiveIds: ["BJR-002", "BJR-003", "BJR-007"],
  }),
  objective({
    code: "LS-004",
    domain: "business",
    title: "Business goal 2",
    description: PRIVATE_WORDING,
    successCriteria: PRIVATE_CRITERIA,
    priority: "high",
    metricUnit: "usd",
    targetValue: 1000,
    progressMethod: "verified_measurement",
    note: null,
    ownerAgentId: "benjaire-ops-monitor",
    sensitivity: "standard",
    linkedObjectiveIds: ["BJR-001"],
    dependsOn: ["LS-003"],
  }),
  objective({
    code: "LS-005",
    domain: "finance",
    title: "Finance goal 2",
    description: PRIVATE_WORDING,
    successCriteria: PRIVATE_CRITERIA,
    priority: "high",
    metricUnit: "usd",
    targetValue: null,
    progressMethod: "verified_measurement",
    ownerAgentId: null,
    sensitivity: "personal",
    note: PERSONAL_AMOUNT,
  }),
  objective({
    code: "LS-006",
    domain: "finance",
    title: "Finance goal 3",
    description: PRIVATE_WORDING,
    successCriteria: PRIVATE_CRITERIA,
    priority: "high",
    metricUnit: "usd",
    targetValue: null,
    progressMethod: "verified_measurement",
    ownerAgentId: null,
    sensitivity: "personal",
    note: PERSONAL_AMOUNT,
  }),
  objective({
    code: "LS-007",
    domain: "career",
    title: "Career goal 2",
    description: PRIVATE_WORDING,
    successCriteria: PRIVATE_CRITERIA,
    priority: "medium",
    metricUnit: "count",
    targetValue: 1,
    progressMethod: "verified_measurement",
    note: null,
    ownerAgentId: "site-builder",
    sensitivity: "standard",
  }),
  objective({
    code: "LS-008",
    domain: "career",
    title: "Career goal 3",
    description: PRIVATE_WORDING,
    successCriteria: PRIVATE_CRITERIA,
    priority: "medium",
    metricUnit: "count",
    targetValue: 1,
    progressMethod: "verified_measurement",
    note: null,
    ownerAgentId: "career-studio-lead",
    sensitivity: "standard",
  }),
  objective({
    code: "LS-009",
    domain: "lifestyle",
    title: "Lifestyle goal 1",
    description: PRIVATE_WORDING,
    successCriteria: PRIVATE_CRITERIA,
    priority: "medium",
    metricUnit: "hours",
    targetValue: 5, // hours a week (Khaneil, 2026-12-06)
    progressMethod: "verified_measurement",
    ownerAgentId: CHIEF_OF_STAFF_AGENT_ID,
    sensitivity: "standard",
    note: null,
  }),
  objective({
    code: "LS-010",
    domain: "wellbeing",
    title: "Well-being goal 1",
    description: PRIVATE_WORDING,
    successCriteria: PRIVATE_CRITERIA,
    priority: "high",
    metricUnit: null,
    targetValue: null,
    progressMethod: "owner_confirmation",
    ownerAgentId: null,
    sensitivity: "personal",
  }),
  objective({
    code: "LS-011",
    domain: "impact",
    title: "Impact goal 1",
    description: PRIVATE_WORDING,
    successCriteria: PRIVATE_CRITERIA,
    priority: "low",
    metricUnit: null,
    targetValue: null,
    progressMethod: "owner_confirmation",
    ownerAgentId: null,
    sensitivity: "standard",
  }),
];

/** The vision, the six domains and the eleven draft objectives, top-down. */
export const LIFE_STRATEGY_SEEDS: readonly StrategySeed[] = [vision, ...domainRows, ...objectives];

export const seedByCode = (code: string) => LIFE_STRATEGY_SEEDS.find((s) => s.code === code);

/**
 * The atlas.goals values a draft becomes when Khaneil confirms it (Phase 3 writes them through the
 * data API). Parent and dependencies are codes here; the writer resolves them to ids.
 */
export function toGoalRow(s: StrategySeed): Record<string, string | number | boolean | null> {
  return {
    code: s.code,
    title: s.title,
    description: s.description || null,
    area: s.domain ? DOMAIN_AREA[s.domain] : "life",
    level: s.level,
    domain: s.domain,
    priority: s.priority,
    status: s.status,
    target_date: s.targetDate,
    success_criteria: s.successCriteria || null,
    metric_unit: s.metricUnit,
    baseline_value: s.baselineValue,
    target_value: s.targetValue,
    progress_method: s.progressMethod,
    owner_agent_id: s.ownerAgentId,
    sensitivity: s.sensitivity,
    approval_required: s.approvalRequired,
    budget_limit_usd: s.budgetLimitUsd,
  };
}
