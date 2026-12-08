import { CHIEF_OF_STAFF_AGENT_ID, LIFE_DOMAINS } from "./domains";
import { DOMAIN_AREA, type LifeDomainId, type StrategyGoal } from "./types";

// Editable starting drafts for the Life Strategy Center, from Khaneil's brief (2026-12-04). Every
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
    title: "Transition into a higher-value AI-focused technology role",
    description: "Move into an AI engineering or AI solutions role that pays and stretches more than today's.",
    successCriteria: "An accepted offer for an AI-focused role, confirmed by Khaneil.",
    priority: "critical",
    // Project Ascend pilot measure (Khaneil, 2026-12-06): applications sent, 3 a week. Each one is a
    // count measurement Khaneil records himself; prep runs and drafts never count.
    metricUnit: "count",
    targetValue: 3,
    progressMethod: "verified_measurement",
    note: "Measured weekly as applications sent (target 3 a week) during the Project Ascend pilot. Next: 2 interviews a month by 2027-02-28 (Khaneil, 2026-12-06).",
    ownerAgentId: "career-studio-lead",
    sensitivity: "standard",
    dependsOn: ["LS-007", "LS-008"],
  }),
  objective({
    code: "LS-002",
    domain: "finance",
    title: "Explore an annual employment income target",
    description: "The salary level the next role should reach. Kept under Finance so career agents don't see the figure.",
    successCriteria: "Verified annual employment income at or above the target Khaneil sets.",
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
    title: "Launch a validated Benjaire commerce product",
    description: "Take one product from discovery through validation to a live, purchasable launch.",
    successCriteria: "A product with validation evidence is live on benjaire.com and Khaneil confirms the launch.",
    priority: "high",
    metricUnit: null,
    targetValue: null,
    progressMethod: "milestones",
    note: "1 product live on benjaire.com with its first verified sale by 2027-02-28 (Khaneil, 2026-12-06).",
    ownerAgentId: "commerce-operations-manager", // moved from benjaire-ops-monitor (Khaneil, 2026-12-06); Andre keeps measuring it
    sensitivity: "standard",
    linkedObjectiveIds: ["BJR-002", "BJR-003", "BJR-007"],
  }),
  objective({
    code: "LS-004",
    domain: "business",
    title: "Explore a monthly business revenue milestone of $1,000",
    description: "Benjaire reaching $1,000 of verified revenue in a single month.",
    successCriteria: "A calendar month with at least $1,000 of verified gross revenue, refunds and fees shown beside it.",
    priority: "high",
    metricUnit: "usd",
    targetValue: 1000,
    progressMethod: "verified_measurement",
    note: "Next milestone: $500 of verified revenue in a month by 2027-03-31, on the way to $1,000 (Khaneil, 2026-12-06).",
    ownerAgentId: "benjaire-ops-monitor",
    sensitivity: "standard",
    linkedObjectiveIds: ["BJR-001"],
    dependsOn: ["LS-003"],
  }),
  objective({
    code: "LS-005",
    domain: "finance",
    title: "Reduce outstanding debt",
    description: "Bring total outstanding debt down to the level Khaneil sets.",
    successCriteria: "Verified outstanding debt at or below the target.",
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
    title: "Build an emergency reserve",
    description: "Savings set aside for emergencies, to the level Khaneil sets.",
    successCriteria: "Verified emergency savings at or above the target.",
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
    title: "Strengthen the professional brand at khaneilcampbell.com",
    description: "A portfolio site and GitHub profile that show enterprise AI engineering work clearly.",
    successCriteria: "The milestones Khaneil confirms (site refresh, featured projects, profile) are done.",
    priority: "medium",
    metricUnit: "count",
    targetValue: 1,
    progressMethod: "verified_measurement",
    note: "Measured as verified case studies published on khaneilcampbell.com: 1 a month (Khaneil, 2026-12-06).",
    ownerAgentId: "site-builder",
    sensitivity: "standard",
  }),
  objective({
    code: "LS-008",
    domain: "career",
    title: "Publish enterprise AI engineering case studies",
    description: "Write up real Atlas and client work as case studies. Each one is published only after Khaneil approves it.",
    successCriteria: "The number of case studies Khaneil sets are published, each with a link as evidence.",
    priority: "medium",
    metricUnit: "count",
    targetValue: 1,
    progressMethod: "verified_measurement",
    note: "Measured as verified AI engineering case studies published: 1 a month (Khaneil, 2026-12-06).",
    ownerAgentId: "career-studio-lead",
    sensitivity: "standard",
  }),
  objective({
    code: "LS-009",
    domain: "lifestyle",
    title: "Increase time reclaimed through automation",
    description: "Hours a week won back because agents and automations took work off Khaneil's plate. Estimates are shown apart and never counted.",
    successCriteria: "Verified weekly hours reclaimed at or above the target Khaneil sets.",
    priority: "medium",
    metricUnit: "hours",
    targetValue: 5, // hours a week (Khaneil, 2026-12-06)
    progressMethod: "verified_measurement",
    ownerAgentId: CHIEF_OF_STAFF_AGENT_ID,
    sensitivity: "standard",
    note: "5 hours a week, verified by Khaneil (2026-12-06).",
  }),
  objective({
    code: "LS-010",
    domain: "wellbeing",
    title: "Preserve meaningful time for relationships, travel and well-being",
    description: "Protect time that isn't work. Atlas treats rest as a goal, never as idle time to fill.",
    successCriteria: "Khaneil confirms the time he wanted was kept.",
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
    title: "Explore future Jamaica-focused technology initiatives",
    description: "Research where technology access, education or health tech could help in Jamaica. Research only for now.",
    successCriteria: "A short list of researched opportunities Khaneil has reviewed.",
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
