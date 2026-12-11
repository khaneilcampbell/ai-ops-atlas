import type { AutonomyLevel } from "../executive/types";
import type { DepartmentId } from "../missions/types";
import type { ModuleTypeId } from "../modules/types";
import type { SensitiveCategory } from "../tasks/types";
import type { BusinessData, EvidenceRef } from "./types";
import { approvedConcepts, evidencedOpportunities } from "./discoveryFactory";
import { FINANCE_MEASURES, financeView } from "./objectiveFinance";

// Benjaire's strategic business objectives (Khaneil's Strategic Business Execution Program,
// 2026-12-04). An objective is the business outcome; Organizational Missions do the work toward it,
// Task Center tasks are the steps, and the Business records (sales, products, leads) measure it.
// This file is the one list of objectives and the rules they follow. It keeps no state.
//
// Every objective starts as an inactive proposal ("proposed", the same word atlas.goals uses) at
// Level 1 · Recommend. Only Khaneil activates one, sets its target date and approves its budget.
// A target is what Khaneil wants; an observation is what real records show. They are kept apart, and
// a value nobody has measured is "unknown", never zero.

export const OBJECTIVE_STATUSES = ["proposed", "active", "paused", "achieved", "dropped"] as const;
/** The same statuses as atlas.goals, so an activated objective is stored there without a new table. */
export type ObjectiveStatus = (typeof OBJECTIVE_STATUSES)[number];

export type ObjectivePriority = "low" | "medium" | "high" | "critical";

export type ObjectiveDivision = "commerce" | "digital_products" | "physical_products" | "finance" | "executive";

/**
 * Actions only Khaneil can authorize, whatever the autonomy level. Each maps onto the Task Center's
 * existing sensitive categories, so the approval gates that already exist enforce them.
 */
export const FOUNDER_ACTIONS = {
  spend_money: { label: "Spend money", category: "financial" },
  purchase_inventory: { label: "Purchase inventory", category: "financial" },
  contact_suppliers: { label: "Contact suppliers", category: "customer_message" },
  customer_message: { label: "Send customer messages outside approved workflows", category: "customer_message" },
  change_prices: { label: "Change product prices", category: "financial" },
  publish_products: { label: "Publish products", category: "production_deploy" },
  modify_website: { label: "Modify the production website", category: "production_deploy" },
  issue_refunds: { label: "Issue refunds", category: "financial" },
  restricted_financials: { label: "Access restricted financial information", category: "financial" },
  commercial_commitment: { label: "Enter commercial commitments", category: "financial" },
} as const satisfies Record<string, { label: string; category: SensitiveCategory }>;
export type FounderAction = keyof typeof FOUNDER_ACTIONS;

/** How an objective's KPI is measured. Only "verified_gross_revenue" is computed by Atlas today. */
export type ObjectiveMetric =
  | "verified_gross_revenue"
  | "readiness_checks_passed"
  | "evidenced_opportunities"
  | "approved_concepts"
  | "qualified_suppliers"
  | "finance_measures_sourced"
  | "lifecycle_stages_verified"
  | "weekly_reviews_delivered";

/** A measured value with where it came from, or unknown. Never a made-up number or a stand-in zero. */
export type Observation =
  | { kind: "unknown"; reason: string }
  | { kind: "observed"; value: number; at: string; source: string };

export interface ObjectiveKpi {
  label: string;
  metric: ObjectiveMetric;
  /** "usd_cents" values are whole cents. */
  unit: "usd_cents" | "count";
  /** What Khaneil wants. A proposal until he activates the objective. */
  target: number;
  /** The value when the objective was activated; unknown until then. */
  baseline: Observation;
  /** The latest value from real records; unknown until measured. */
  observed: Observation;
  /** Where the observation must come from, in plain words. */
  measurementSource: string;
}

export interface StrategicObjective {
  /** Stable id, never reused: BJR-001, BJR-002, ... */
  id: string;
  organization: "benjaire";
  division: ObjectiveDivision;
  title: string;
  purpose: string;
  /** Organizational Missions department responsible for the work. */
  department: DepartmentId;
  /** The person accountable. Agents recommend; only Khaneil decides. */
  accountableOwner: "Khaneil";
  /** Proposed operational coordinator (catalog agent id). The Executive Agent still plans and orchestrates. */
  coordinatorAgentId: string;
  /** AI agents that do the work (catalog agent ids). */
  supportingAgentIds: string[];
  /** Deterministic automations used, each owned by one of the supporting agents (catalog `owned_by`). */
  automationIds: string[];
  /** Buildings whose module this objective works in (module type ids from workspace.yaml). */
  homeModules: ModuleTypeId[];
  priority: ObjectivePriority;
  status: ObjectiveStatus;
  autonomyLevel: AutonomyLevel;
  kpi: ObjectiveKpi;
  /** YYYY-MM-DD, set by Khaneil on activation. */
  targetDate: string | null;
  /** USD. Null until Khaneil approves a budget; actual is null until spend is recorded. */
  approvedBudgetUsd: number | null;
  actualCostUsd: number | null;
  /** atlas.goals id once activated. */
  executiveGoalId: string | null;
  /** Organizational Missions templates the work can start from (src/missions/templates.ts). */
  missionTemplates: string[];
  missionIds: string[];
  taskIds: string[];
  /** Other objectives that should come first or feed this one. */
  dependsOn: string[];
  approvalsRequired: FounderAction[];
  /** The work, as Khaneil listed it. */
  tasks: string[];
  deliverables: string[];
  /** Acceptance criteria: what must be true, with evidence, for Khaneil to confirm it achieved. */
  acceptance: string[];
  evidence: EvidenceRef[];
  risks: string[];
  lastVerifiedAt: string | null;
  /** YYYY-MM-DD Khaneil activated it (atlas.goals owner_confirmed_at); measurement counts from here. */
  activatedOn?: string | null;
}

const unknown = (reason: string): Observation => ({ kind: "unknown", reason });
const NOT_ACTIVE = "Not measured: the objective hasn't been activated.";

type Fixed = "organization" | "accountableOwner" | "coordinatorAgentId" | "status" | "autonomyLevel" | "targetDate" | "approvedBudgetUsd" | "actualCostUsd" | "executiveGoalId" | "missionIds" | "taskIds" | "evidence" | "lastVerifiedAt";

/** What every proposal starts with. A function, so no two objectives share an array. */
const proposal = (): Pick<StrategicObjective, Fixed> => ({
  organization: "benjaire",
  accountableOwner: "Khaneil",
  coordinatorAgentId: "benjaire-ops-monitor",
  status: "proposed",
  autonomyLevel: 1,
  targetDate: null,
  approvedBudgetUsd: null,
  actualCostUsd: null,
  executiveGoalId: null,
  missionIds: [],
  taskIds: [],
  evidence: [],
  lastVerifiedAt: null,
});

const kpi = (label: string, metric: ObjectiveMetric, unit: ObjectiveKpi["unit"], target: number, measurementSource: string): ObjectiveKpi => ({
  label,
  metric,
  unit,
  target,
  baseline: unknown(NOT_ACTIVE),
  observed: unknown(NOT_ACTIVE),
  measurementSource,
});

/** The eight proposed objectives. Agents, departments, modules and templates are checked by objectives.test.ts. */
export const BENJAIRE_OBJECTIVES: readonly StrategicObjective[] = [
  {
    ...proposal(),
    id: "BJR-001",
    division: "commerce",
    title: "First Revenue",
    purpose: "Generate the first $1,000 in verified gross revenue.",
    department: "business_operations",
    supportingAgentIds: ["benjaire-shop-manager", "commerce-operations-manager", "benjaire-product-lab", "benjaire-inquiry-manager"],
    automationIds: ["sales-sync", "atlas-sales-feed"],
    homeModules: ["business-operations-hq", "finance-analytics-tower", "commerce-product-marketplace"],
    priority: "critical",
    kpi: kpi("Verified gross revenue", "verified_gross_revenue", "usd_cents", 100_000, "Stripe sales a person recorded as verified in Atlas (Sales feed), in USD"),
    missionTemplates: [],
    dependsOn: ["BJR-006"],
    approvalsRequired: ["spend_money", "change_prices", "modify_website", "customer_message"],
    tasks: [
      "Audit Benjaire.com commercial readiness.",
      "Verify existing product availability and pricing.",
      "Evaluate purchase and fulfillment experiences.",
      "Identify qualified customer segments.",
      "Research commercially viable acquisition channels.",
      "Recommend conversion improvements.",
      "Track actual paid transactions.",
      "Measure refunds, fees and attributable expenses separately.",
    ],
    deliverables: ["Commercial readiness audit", "Customer segment and channel recommendations", "Conversion improvement backlog", "Revenue ledger from verified transactions"],
    acceptance: ["At least $1,000 gross from verified Stripe transactions recorded in Atlas", "Refunds, fees and attributable expenses shown separately", "Khaneil confirms with evidence"],
    risks: ["Gross revenue is not profit: refunds, fees and costs are reported beside it", "Agent forecasts never count toward the target"],
  },
  {
    ...proposal(),
    id: "BJR-002",
    division: "digital_products",
    title: "Benjaire Flow Commercial Readiness",
    purpose: "Make the existing digital product commercially repeatable and easy to purchase and use.",
    department: "business_operations",
    supportingAgentIds: ["commerce-operations-manager", "benjaire-product-lab", "benjaire-shop-manager", "benjaire-inquiry-manager"],
    automationIds: ["benjaire-shop-delivery", "order-delivery"],
    homeModules: ["commerce-product-marketplace", "growth-marketing-studio", "development-repository-hub"],
    priority: "high",
    kpi: kpi("Readiness checks passed", "readiness_checks_passed", "count", 7, "Readiness checks Khaneil confirmed in Atlas, one per task"),
    missionTemplates: [],
    dependsOn: [],
    approvalsRequired: ["change_prices", "publish_products", "modify_website"],
    tasks: [
      "Audit product positioning.",
      "Review pricing and competitors.",
      "Test onboarding and installation documentation.",
      "Review checkout and fulfillment workflows.",
      "Identify support requirements.",
      "Develop a product improvement backlog.",
      "Recommend product packaging improvements.",
    ],
    deliverables: ["Positioning and pricing review", "Onboarding test report", "Checkout and fulfillment review", "Product improvement backlog"],
    acceptance: ["Each readiness check has a dated finding and evidence", "No custom consulting or implementation service is added"],
    risks: ["Benjaire Flow here is the product sold on benjaire.com (an n8n workflow kit that sorts website inquiries, with paid tiers), not Benjaire's own inquiry intake that shares its name"],
  },
  {
    ...proposal(),
    id: "BJR-003",
    division: "physical_products",
    title: "Consumer Product Discovery",
    purpose: "Discover 10 evidence-supported consumer technology or lifestyle product opportunities.",
    department: "product_growth",
    supportingAgentIds: ["benjaire-product-lab", "github-opportunity-scout"],
    automationIds: ["benjaire-product-lab-research", "benjaire-product-lab-competitors", "benjaire-product-lab-customers", "benjaire-product-lab-scoring", "benjaire-product-lab-brief"],
    homeModules: ["growth-marketing-studio", "business-operations-hq"],
    priority: "high",
    kpi: kpi("Evidence-supported opportunities", "evidenced_opportunities", "count", 10, "Product Lab reports with sourced, dated evidence, accepted by Khaneil"),
    missionTemplates: [],
    dependsOn: [],
    approvalsRequired: ["spend_money"],
    tasks: [
      "Research customer complaints, product reviews, market demand, competitors and underserved use cases using permitted data sources.",
      "Cover technology accessories, travel technology, gaming accessories, workspace products, charging and connectivity, consumer productivity and premium everyday carry.",
      "Rank by demand evidence, competition, differentiation, gross margin, startup capital, supplier availability, complexity, regulatory risk, shipping and time to commercialization.",
    ],
    deliverables: ["Ten opportunity scorecards with source URLs, retrieval dates, confidence, contradictory evidence and assumptions"],
    acceptance: ["Each opportunity cites sources with retrieval dates", "Estimates are labelled as estimates, never as validated demand"],
    risks: ["Demand is not validated by research alone", "Opportunity Scout ideas are estimates until Product Lab checks them"],
  },
  {
    ...proposal(),
    id: "BJR-004",
    division: "digital_products",
    title: "Digital Product Expansion",
    purpose: "Identify and develop three commercially viable digital product concepts.",
    department: "business_operations",
    supportingAgentIds: ["benjaire-product-lab", "github-opportunity-scout", "development-hub-lead"],
    automationIds: ["benjaire-product-lab-research", "benjaire-product-lab-competitors", "benjaire-product-lab-brief"],
    homeModules: ["growth-marketing-studio", "development-repository-hub", "commerce-product-marketplace"],
    priority: "medium",
    kpi: kpi("Approved product concepts", "approved_concepts", "count", 3, "Product concepts Khaneil approved in Atlas"),
    missionTemplates: ["ATLAS-001"],
    dependsOn: ["BJR-002"],
    approvalsRequired: ["publish_products", "spend_money"],
    tasks: [
      "Consider AI workflow packages, business operations automation, deployable n8n templates, customer communication tools and commerce automation products.",
      "Reuse existing Benjaire intellectual property and Atlas operational experience where appropriate.",
    ],
    deliverables: ["Three product concept briefs with market evidence and a build estimate"],
    acceptance: ["Three concepts approved by Khaneil", "No concept exposes Atlas infrastructure, credentials, internal records or private configuration"],
    risks: ["Templates derived from Atlas must be scrubbed of private configuration before they are sold"],
  },
  {
    ...proposal(),
    id: "BJR-005",
    division: "physical_products",
    title: "Supplier Qualification",
    purpose: "Identify at least five qualified potential suppliers for founder-approved product categories.",
    department: "business_operations",
    supportingAgentIds: ["benjaire-product-lab"],
    automationIds: ["benjaire-product-lab-research"],
    homeModules: ["integration-exchange", "business-operations-hq"],
    priority: "medium",
    kpi: kpi("Qualified suppliers", "qualified_suppliers", "count", 5, "Supplier records with verification evidence, accepted by Khaneil"),
    missionTemplates: [],
    dependsOn: ["BJR-003"],
    approvalsRequired: ["contact_suppliers", "purchase_inventory", "commercial_commitment", "spend_money"],
    tasks: [
      "Collect supplier identity and verification evidence, specialization, minimum order quantities, certifications, estimated unit costs, shipping, lead times, sample policies, quality assurance and risk indicators.",
      "Keep publicly listed prices separate from actual supplier quotations.",
      "Prepare outreach drafts; never contact a supplier without Khaneil's approval.",
    ],
    deliverables: ["Supplier comparison with sources", "Outreach drafts awaiting approval"],
    acceptance: ["Five suppliers with verification evidence for an approved category", "Listed prices and quotations are kept apart"],
    risks: ["No agent specializes in supplier research yet; Product Lab research covers public listings only", "Waits for Khaneil to approve product categories (BJR-003)"],
  },
  {
    ...proposal(),
    id: "BJR-006",
    division: "finance",
    title: "Financial Intelligence",
    purpose: "Establish reliable commercial performance measurement.",
    department: "financial_intelligence",
    supportingAgentIds: ["commerce-operations-manager", "benjaire-ops-monitor"],
    automationIds: ["sales-sync", "atlas-sales-feed"],
    homeModules: ["finance-analytics-tower", "business-operations-hq"],
    priority: "high",
    kpi: kpi("Finance measures with a verified source", "finance_measures_sourced", "count", 10, "Measures in the Business finance view backed by verified records"),
    missionTemplates: [],
    dependsOn: [],
    approvalsRequired: ["restricted_financials"],
    tasks: [
      "Reuse the Stripe integration, sales feed and Financial District modules.",
      "Measure gross sales, net sales, refunds, transaction fees, cost of goods, gross profit, contribution margin, operating expenses, AI infrastructure costs and product-level profitability.",
      "Represent unknown values as unknown.",
    ],
    deliverables: ["Finance measures with their sources, unknowns marked"],
    acceptance: ["Every measure names its source or says it is unknown", "No zero stands in for missing data"],
    risks: ["Cost of goods and operating expenses have no automatic source yet"],
  },
  {
    ...proposal(),
    id: "BJR-007",
    division: "commerce",
    title: "Commerce Operations",
    purpose: "Establish a reliable end-to-end commerce operating lifecycle.",
    department: "business_operations",
    supportingAgentIds: ["commerce-operations-manager", "benjaire-shop-manager", "benjaire-inquiry-manager"],
    automationIds: ["commerce-loop", "shopify-publisher", "order-delivery", "sales-sync", "benjaire-shop-delivery", "benjaire-shop-follow-ups"],
    homeModules: ["commerce-product-marketplace", "workflow-automation-plant"],
    priority: "high",
    kpi: kpi("Lifecycle stages verified", "lifecycle_stages_verified", "count", 10, "Lifecycle stages with a verified run or check, accepted by Khaneil"),
    missionTemplates: [],
    dependsOn: ["BJR-006"],
    approvalsRequired: ["publish_products", "issue_refunds", "customer_message"],
    tasks: [
      "Cover product approval, publishing, checkout, payment verification, order delivery, customer support, refund handling, fulfillment reporting, failure detection and incident escalation.",
      "Reuse the existing commerce pipeline and Stripe-triggered n8n workflows; no parallel order system.",
    ],
    deliverables: ["Commerce lifecycle map with the workflow behind each stage and its last verified run"],
    acceptance: ["Each stage names the existing workflow behind it and evidence it ran", "Event-driven fulfillment stays within its current authorization"],
    risks: ["Payment, fulfillment and messaging steps are never retried blindly"],
  },
  {
    ...proposal(),
    id: "BJR-008",
    division: "executive",
    title: "Executive Business Intelligence",
    purpose: "Produce a weekly evidence-based executive business review.",
    department: "agent_operations",
    supportingAgentIds: ["agent-operations-lead", "benjaire-ops-monitor", "commerce-operations-manager", "benjaire-product-lab"],
    automationIds: [],
    homeModules: ["atlas-command-center", "business-operations-hq"],
    priority: "medium",
    kpi: kpi("Weekly reviews delivered", "weekly_reviews_delivered", "count", 4, "Weekly reviews stored in Atlas reports"),
    missionTemplates: [],
    dependsOn: ["BJR-006"],
    approvalsRequired: [],
    tasks: [
      "Cover revenue, objective progress, product opportunities, operational risks, agent performance, infrastructure costs, commercial blockers, prioritized founder decisions and recommended next actions.",
      "Deliver through Atlas's existing reports and executive systems.",
    ],
    deliverables: ["Weekly executive business review"],
    acceptance: ["Each review cites the records behind every figure", "Unknown figures are shown as unknown"],
    risks: ["A review summarizes evidence; agent activity counts are not business results"],
  },
];

export const objectiveById = (id: string) => BENJAIRE_OBJECTIVES.find((o) => o.id === id);

/** Every agent an objective relies on: coordinator, supporting agents and automations. */
export const objectiveAgentIds = (o: Pick<StrategicObjective, "coordinatorAgentId" | "supportingAgentIds" | "automationIds">) => [
  ...new Set([o.coordinatorAgentId, ...o.supportingAgentIds, ...o.automationIds]),
];

/** Objectives a catalog agent works on, for its inspector and the Agents tab. */
export const objectivesForAgent = (agentId: string, objectives: readonly StrategicObjective[] = BENJAIRE_OBJECTIVES) =>
  objectives.filter((o) => objectiveAgentIds(o).includes(agentId));

/** Objectives a mission belongs to (by template or by its own id). */
export const objectivesForMission = (mission: { code?: string; template?: string }, objectives: readonly StrategicObjective[] = BENJAIRE_OBJECTIVES) =>
  objectives.filter((o) => (mission.code && o.missionIds.includes(mission.code)) || (mission.template && o.missionTemplates.includes(mission.template)));

/** The sensitive categories an objective's founder actions fall under, for the existing approval gates. */
export const approvalCategories = (o: Pick<StrategicObjective, "approvalsRequired">): SensitiveCategory[] => [
  ...new Set(o.approvalsRequired.map((a) => FOUNDER_ACTIONS[a].category as SensitiveCategory)),
];

/** Objective ids in an order that respects dependsOn, or the ids in a cycle. */
export function dependencyOrder(objectives: readonly Pick<StrategicObjective, "id" | "dependsOn">[]): { ok: true; order: string[] } | { ok: false; cycle: string[] } {
  const byId = new Map(objectives.map((o) => [o.id, o]));
  const order: string[] = [];
  const state = new Map<string, "visiting" | "done">();
  const visit = (id: string, path: string[]): string[] | null => {
    if (state.get(id) === "done") return null;
    if (state.get(id) === "visiting") return [...path.slice(path.indexOf(id)), id];
    state.set(id, "visiting");
    for (const dep of byId.get(id)?.dependsOn ?? []) {
      const cycle = visit(dep, [...path, id]);
      if (cycle) return cycle;
    }
    state.set(id, "done");
    order.push(id);
    return null;
  };
  for (const o of objectives) {
    const cycle = visit(o.id, []);
    if (cycle) return { ok: false, cycle };
  }
  return { ok: true, order };
}

/**
 * Observes an objective's KPI from real records. Only verified gross revenue is computed by Atlas
 * today; every other metric stays unknown until its measurement exists. Inactive objectives aren't
 * measured. Revenue counts only real sales a person recorded as verified, in USD, on or after the
 * activation date, gross before refunds and fees (which are reported separately, never netted here).
 */
export function observeKpi(o: Pick<StrategicObjective, "status" | "kpi">, data: Pick<BusinessData, "sales"> & Partial<Pick<BusinessData, "products" | "expenses">>, since: string | null, at: string): Observation {
  if (o.status !== "active") return unknown(NOT_ACTIVE);
  if (o.kpi.metric === "evidenced_opportunities" || o.kpi.metric === "approved_concepts") {
    if (!data.products) return unknown("Product records aren't available here.");
    const evidenced = o.kpi.metric === "evidenced_opportunities";
    const found = evidenced ? evidencedOpportunities(data.products, since) : approvedConcepts(data.products, since);
    if (found.length === 0) return unknown(evidenced ? "No researched opportunity has been moved to Evaluate since the objective started." : "No product concept has been approved for development since the objective started.");
    return {
      kind: "observed",
      value: found.length,
      at,
      source: evidenced ? `${found.length} Product Lab opportunit${found.length === 1 ? "y" : "ies"} you moved to Evaluate (Products tab)` : `${found.length} product${found.length === 1 ? "" : "s"} you approved for Build (Products tab)`,
    };
  }
  if (o.kpi.metric === "finance_measures_sourced") {
    if (!data.products || !data.expenses) return unknown("Finance records aren't available here.");
    const f = financeView({ sales: data.sales, expenses: data.expenses, products: data.products }, since, Date.parse(at));
    if (f.sourced === 0) return unknown("No finance measure rests on verified sales or invoiced costs yet.");
    return { kind: "observed", value: f.sourced, at, source: `${f.sourced} of ${FINANCE_MEASURES.length} finance measures backed by verified sales or invoiced costs` };
  }
  if (o.kpi.metric !== "verified_gross_revenue") return unknown("Atlas doesn't measure this yet; it needs a recorded check with evidence.");
  const verified = data.sales.filter((s) => s.provenance === "real" && s.verification === "verified" && s.currency === "USD" && (!since || s.date >= since));
  if (verified.length === 0) return unknown("No verified USD sales recorded in Atlas since the objective started.");
  return { kind: "observed", value: verified.reduce((n, s) => n + s.grossCents, 0), at, source: `${verified.length} verified Stripe sale${verified.length === 1 ? "" : "s"} recorded in Atlas` };
}

/** Share of the way from baseline to target, or null when either is unknown. Targets never count as progress. */
export function kpiProgress(k: Pick<ObjectiveKpi, "target" | "baseline" | "observed">): number | null {
  if (k.observed.kind !== "observed") return null;
  const from = k.baseline.kind === "observed" ? k.baseline.value : 0;
  if (k.target === from) return k.observed.value >= k.target ? 1 : 0;
  return Math.max(0, Math.min(1, (k.observed.value - from) / (k.target - from)));
}

/** Problems with an objective's shape that don't need the catalog. Empty when fine. */
export function objectiveProblems(o: StrategicObjective): string[] {
  const p: string[] = [];
  if (!/^BJR-\d{3}$/.test(o.id)) p.push(`${o.id}: ids look like BJR-001`);
  if (!o.title.trim() || !o.purpose.trim()) p.push(`${o.id}: needs a title and purpose`);
  if (!(o.kpi.target > 0) || !Number.isInteger(o.kpi.target)) p.push(`${o.id}: the KPI target must be a positive whole number`);
  if (o.status === "proposed" && (o.kpi.observed.kind === "observed" || o.kpi.baseline.kind === "observed")) p.push(`${o.id}: a proposed objective has no observations`);
  if (o.status === "proposed" && (o.approvedBudgetUsd !== null || o.executiveGoalId !== null || o.targetDate !== null)) p.push(`${o.id}: only Khaneil sets the budget, target date and goal on activation`);
  if (o.status === "active" && o.autonomyLevel > 1 && o.approvedBudgetUsd === null) p.push(`${o.id}: above Level 1 needs an approved budget`);
  if (o.supportingAgentIds.includes(o.coordinatorAgentId) && o.supportingAgentIds.length === 1) p.push(`${o.id}: needs supporting agents besides the coordinator`);
  if (o.acceptance.length === 0) p.push(`${o.id}: needs acceptance criteria`);
  if (o.dependsOn.includes(o.id)) p.push(`${o.id}: depends on itself`);
  return p;
}
