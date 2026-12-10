import { meetingBudget, meetingPlan, MEETINGS } from "./meetings";
import {
  MISSION_COORDINATOR,
  type DepartmentId,
  type MissionPlan,
  type MissionTaskPlan,
} from "./types";

// Reusable mission templates. A template is data that goes through the same plan checks as a plan
// Yusuf composes (graph.ts checkMissionPlan); nothing in the engine knows its shape.

/** Deliverables Atlas knows how to file, and the work that produces each one. */
export const DELIVERABLES: Readonly<
  Record<
    string,
    { label: string; format: "pdf" | "xlsx" | "md" | "evidence"; work: string }
  >
> = {
  "market-research-pdf": {
    label: "Market research report",
    format: "pdf",
    work: "research.market",
  },
  "competitor-analysis-xlsx": {
    label: "Competitor analysis spreadsheet",
    format: "xlsx",
    work: "research.competitors",
  },
  "product-requirements": {
    label: "Product requirements document",
    format: "md",
    work: "requirements.customer",
  },
  "feasibility-assessment": {
    label: "Technical feasibility assessment",
    format: "md",
    work: "engineering.feasibility",
  },
  "technical-architecture": {
    label: "Technical architecture document",
    format: "md",
    work: "engineering.architecture",
  },
  "prototype-evidence": {
    label: "Prototype or implementation evidence",
    format: "evidence",
    work: "engineering.prototype",
  },
  "quality-review": {
    label: "Code quality review",
    format: "md",
    work: "review.code_quality",
  },
  "reliability-review": {
    label: "Workflow reliability review",
    format: "md",
    work: "review.reliability",
  },
  "security-assessment": {
    label: "Security assessment",
    format: "md",
    work: "review.security",
  },
  "release-readiness": {
    label: "Release readiness decision",
    format: "md",
    work: "review.release_readiness",
  },
  "pricing-recommendation": {
    label: "Pricing recommendation",
    format: "md",
    work: "commercial.pricing",
  },
  "commercial-launch-plan": {
    label: "Commercial launch plan",
    format: "pdf",
    work: "commercial.strategy",
  },
  "launch-materials": {
    label: "Launch materials (drafts)",
    format: "md",
    work: "commercial.launch_materials",
  },
  "sales-metrics": {
    label: "Sales performance metrics",
    format: "xlsx",
    work: "commercial.metrics",
  },
  "customer-feedback": {
    label: "Customer feedback analysis",
    format: "md",
    work: "research.customer_feedback",
  },
  "health-report": {
    label: "System health report",
    format: "md",
    work: "monitor.health",
  },
  "access-review": {
    label: "Access and permissions review",
    format: "md",
    work: "review.access",
  },
  "website-audit": {
    label: "Website audit findings",
    format: "md",
    work: "website.audit",
  },
  "career-alignment": {
    label: "Career evidence alignment",
    format: "md",
    work: "career.research",
  },
  "website-change": {
    label: "Website draft pull request and check results",
    format: "evidence",
    work: "website.change",
  },
  "executive-report": {
    label: "Consolidated executive mission report",
    format: "pdf",
    work: "mission.report",
  },
};

/** Highest cost one live task of each work may run up (USD). Local work and reviews of records cost little or nothing. */
export const WORK_COST: Readonly<Record<string, number>> = {
  "mission.plan": 0,
  "mission.report": 0,
  "research.market": 0.6,
  "research.competitors": 0.5,
  "requirements.customer": 0.4,
  "research.customer_feedback": 0.3,
  "engineering.feasibility": 0.3,
  "engineering.architecture": 0.4,
  "engineering.prototype": 1,
  "review.code_quality": 0.1,
  "review.release_readiness": 0.1,
  "review.reliability": 0.1,
  "monitor.health": 0.05,
  "review.security": 0.1,
  "review.access": 0.1,
  "commercial.pricing": 0.3,
  "commercial.strategy": 0.5,
  "commercial.launch_materials": 0.4,
  "commercial.metrics": 0.2,
  "career.research": 0.5,
  "website.audit": 0,
  "website.change": 0.5,
  "finance.unit_economics": 0.3,
};

type T = MissionTaskPlan;
const task = (t: Omit<T, "maxCostUsd"> & { maxCostUsd?: number }): T => ({
  ...t,
  maxCostUsd: t.maxCostUsd ?? WORK_COST[t.work] ?? 0,
});

export const ATLAS_001 = "ATLAS-001";

/** ATLAS-001 — Benjaire AI Product Launch (Khaneil's first organizational mission, 2026-11-29). */
export function atlas001(): MissionPlan {
  const tasks: T[] = [
    task({
      key: "plan",
      title: "Create the mission execution plan and assign departments",
      kind: "work",
      department: "agent_operations",
      work: "mission.plan",
      agentId: MISSION_COORDINATOR,
      dependsOn: [],
      deliverables: [],
      acceptance: [
        "Plan checked by Atlas: departments, agents, dependencies, gates and budget",
      ],
    }),
    task({
      key: "market-research",
      title: "Research market opportunities and promising product categories",
      kind: "work",
      department: "business_operations",
      work: "research.market",
      agentId: "benjaire-product-lab",
      dependsOn: ["plan"],
      deliverables: ["market-research-pdf"],
      acceptance: [
        "Opportunity assessment with at least 3 cited https sources",
        "Each claim about demand cites a source",
      ],
    }),
    task({
      key: "competitor-analysis",
      title: "Analyse competitors",
      kind: "work",
      department: "business_operations",
      work: "research.competitors",
      agentId: "benjaire-product-lab",
      dependsOn: ["plan"],
      deliverables: ["competitor-analysis-xlsx"],
      acceptance: [
        "At least 5 competitors with pricing and positioning, each with a source",
      ],
    }),
    task({
      key: "customer-requirements",
      title: "Define target customers, pain points and product requirements",
      kind: "work",
      department: "business_operations",
      work: "requirements.customer",
      agentId: "benjaire-inquiry-manager",
      dependsOn: ["plan"],
      deliverables: ["product-requirements"],
      acceptance: [
        "Target customer, top pain points and must-have requirements, each traced to evidence",
      ],
    }),
    task({
      key: "concept-approval",
      title: "Executive concept approval",
      kind: "approval_gate",
      department: "agent_operations",
      work: "executive.approval",
      agentId: "owner",
      dependsOn: [
        "market-research",
        "competitor-analysis",
        "customer-requirements",
      ],
      authorizes: ["prototype"],
      deliverables: [],
      acceptance: [
        "Khaneil approves the product concept and the prototype work",
      ],
      maxCostUsd: 0,
    }),
    task({
      key: "technical-feasibility",
      title: "Evaluate technical feasibility",
      kind: "work",
      department: "ai_engineering",
      work: "engineering.feasibility",
      agentId: "development-hub-lead",
      dependsOn: ["concept-approval"],
      deliverables: ["feasibility-assessment"],
      acceptance: [
        "Feasibility verdict with risks, effort and the stack it reuses",
      ],
    }),
    task({
      key: "solution-architecture",
      title: "Design the solution and prototype architecture",
      kind: "work",
      department: "ai_engineering",
      work: "engineering.architecture",
      agentId: "development-hub-lead",
      dependsOn: ["technical-feasibility"],
      deliverables: ["technical-architecture"],
      acceptance: [
        "Architecture document: components, data flow, security boundaries, cost",
      ],
    }),
    task({
      key: "prototype",
      title: "Develop the approved prototype components",
      kind: "work",
      department: "ai_engineering",
      work: "engineering.prototype",
      agentId: "development-hub-lead",
      dependsOn: ["solution-architecture"],
      deliverables: ["prototype-evidence"],
      acceptance: [
        "Code on an isolated branch or sandbox with passing checks; never merged or deployed",
      ],
    }),
    task({
      key: "quality-review",
      title: "Review the implementation and code quality",
      kind: "review",
      department: "command_center",
      work: "review.code_quality",
      agentId: "atlas-release-manager",
      dependsOn: ["prototype"],
      reviews: "prototype",
      deliverables: ["quality-review"],
      acceptance: ["Pass, or actionable findings for AI Engineering"],
    }),
    task({
      key: "reliability-review",
      title: "Evaluate workflow reliability and system health impact",
      kind: "review",
      department: "command_center",
      work: "review.reliability",
      agentId: "atlas-health-monitor",
      dependsOn: ["prototype"],
      reviews: "prototype",
      deliverables: ["reliability-review"],
      acceptance: ["Pass, or actionable findings for AI Engineering"],
    }),
    task({
      key: "security-review",
      title: "Review the security architecture, permissions and risks",
      kind: "review",
      department: "security_infrastructure",
      work: "review.security",
      agentId: "soc-detection-lead",
      dependsOn: ["prototype"],
      reviews: "prototype",
      deliverables: ["security-assessment"],
      acceptance: ["Pass, or actionable findings for AI Engineering"],
    }),
    task({
      key: "release-readiness",
      title: "Release readiness gate",
      kind: "review",
      department: "command_center",
      work: "review.release_readiness",
      agentId: "atlas-release-manager",
      dependsOn: ["quality-review", "reliability-review", "security-review"],
      reviews: "prototype",
      deliverables: ["release-readiness"],
      acceptance: ["Every review passed; ready or not ready with reasons"],
    }),
    task({
      key: "release-approval",
      title:
        "Executive release approval (prepare launch; nothing is published)",
      kind: "approval_gate",
      department: "agent_operations",
      work: "executive.approval",
      agentId: "owner",
      dependsOn: ["release-readiness"],
      deliverables: [],
      acceptance: ["Khaneil approves commercial preparation"],
      maxCostUsd: 0,
    }),
    task({
      key: "pricing",
      title: "Prepare pricing recommendations",
      kind: "work",
      department: "product_growth",
      work: "commercial.pricing",
      agentId: "commerce-operations-manager",
      dependsOn: ["release-approval"],
      deliverables: ["pricing-recommendation"],
      acceptance: ["Price points with the competitor evidence behind them"],
    }),
    task({
      key: "launch-plan",
      title:
        "Commercialization strategy, launch material drafts and sales metrics",
      kind: "work",
      department: "product_growth",
      work: "commercial.strategy",
      agentId: "commerce-operations-manager",
      dependsOn: ["pricing"],
      deliverables: ["commercial-launch-plan"],
      acceptance: [
        "Launch plan with channels, draft materials (unpublished) and the sales metrics to track",
      ],
    }),
    task({
      key: "executive-report",
      title: "Consolidated executive mission report",
      kind: "report",
      department: "agent_operations",
      work: "mission.report",
      agentId: MISSION_COORDINATOR,
      dependsOn: ["launch-plan"],
      deliverables: ["executive-report"],
      acceptance: [
        "Every deliverable linked with its verification; costs, failures and open decisions listed",
      ],
    }),
  ];
  const departments: DepartmentId[] = [
    "agent_operations",
    "business_operations",
    "ai_engineering",
    "command_center",
    "security_infrastructure",
    "product_growth",
  ];
  return {
    schema: "atlas-mission-plan/1",
    template: ATLAS_001,
    summary:
      "Business Operations researches the market, competitors and customers in parallel. You approve the concept. AI Engineering assesses feasibility, designs the solution and builds a prototype on an isolated branch. Command Center and Security review it in parallel; failed reviews go back to AI Engineering with findings. Command Center decides release readiness. You approve commercial preparation. Product & Growth prepares pricing and the launch plan. Yusuf consolidates the report. Nothing is deployed, published, bought or sent to customers.",
    departments,
    tasks,
    successCriteria: [
      "A validated product opportunity backed by cited market and competitor evidence",
      "Requirements traced to customer pain points",
      "A prototype that passed quality, reliability and security review",
      "A pricing recommendation and launch plan ready for Khaneil's decision",
      "Every deliverable verified and filed in Atlas",
    ],
    deliverables: [
      "market-research-pdf",
      "product-requirements",
      "competitor-analysis-xlsx",
      "technical-architecture",
      "prototype-evidence",
      "security-assessment",
      "commercial-launch-plan",
      "executive-report",
    ],
    estimatedCostUsd:
      Math.round(tasks.reduce((s, t) => s + t.maxCostUsd, 0) * 100) / 100,
    risk: {
      level: "medium",
      items: [
        {
          risk: "Research cites weak or invented sources",
          mitigation:
            "Atlas accepts research only with https sources from the run's own search results",
        },
        {
          risk: "Prototype touches production",
          mitigation:
            "Isolated branch or sandbox only; merge and deploy are sensitive actions that need your approval",
        },
        {
          risk: "Launch materials get published early",
          mitigation: "Drafts only; publishing is never a mission task",
        },
        {
          risk: "Cost overrun",
          mitigation:
            "Per-task caps and the mission budget are reserved before each dispatch",
        },
        {
          risk: "Several agents lack Atlas tool grants (readiness report)",
          mitigation:
            "Live dispatch refuses them until you approve grants; dry runs work today",
        },
      ],
    },
  };
}

export const WEB_001 = "WEB-001";
/**
 * WEB-001 — Website improvement (Nina's delegation, Khaneil's brief Phase 3). Nina audits the site and
 * Grace checks it against the target roles in parallel; Khaneil approves the change; Nina drafts it as a
 * pull request on khaneilcampbell.com; Security and Command Center review it; Yusuf reports. Nothing is
 * merged or published: that stays with Khaneil.
 */
export function web001(): MissionPlan {
  const tasks: T[] = [
    task({ key: "plan", title: "Create the mission execution plan and assign departments", kind: "work", department: "agent_operations", work: "mission.plan", agentId: MISSION_COORDINATOR, dependsOn: [], deliverables: [], acceptance: ["Plan checked by Atlas: departments, agents, dependencies, gates and budget"] }),
    task({ key: "site-audit", title: "Audit khaneilcampbell.com: checks, SEO, links, accessibility and content gaps", kind: "work", department: "personal_career", work: "website.audit", agentId: "site-builder", dependsOn: ["plan"], deliverables: ["website-audit"], acceptance: ["Each finding cites a check run, file or page", "No metric that wasn't measured"] }),
    task({ key: "career-alignment", title: "Match the site's evidence to the target roles", kind: "work", department: "personal_career", work: "career.research", agentId: "career-studio-lead", dependsOn: ["plan"], deliverables: ["career-alignment"], acceptance: ["Gaps between role requirements and site evidence, each with a source", "No invented experience"] }),
    task({ key: "change-approval", title: "Approve the website change", kind: "approval_gate", department: "agent_operations", work: "executive.approval", agentId: "owner", dependsOn: ["site-audit", "career-alignment"], authorizes: ["website-change"], deliverables: [], acceptance: ["Khaneil approves the scope of the change"], maxCostUsd: 0 }),
    task({ key: "website-change", title: "Draft the change as a pull request on khaneilcampbell.com", kind: "work", department: "personal_career", work: "website.change", agentId: "site-builder", dependsOn: ["change-approval"], deliverables: ["website-change"], acceptance: ["Draft pull request with the site's required checks passing", "Never merged or published by an agent"] }),
    task({ key: "security-review", title: "Review the change for privacy and security (CSP, no tracking, no secrets)", kind: "review", department: "security_infrastructure", work: "review.security", agentId: "soc-detection-lead", dependsOn: ["website-change"], reviews: "website-change", deliverables: ["security-assessment"], acceptance: ["Pass, or actionable findings for Nina"] }),
    task({ key: "quality-review", title: "Review the change's quality and checks", kind: "review", department: "command_center", work: "review.code_quality", agentId: "atlas-release-manager", dependsOn: ["website-change"], reviews: "website-change", deliverables: ["quality-review"], acceptance: ["Pass, or actionable findings for Nina"] }),
    task({ key: "executive-report", title: "Consolidated mission report", kind: "report", department: "agent_operations", work: "mission.report", agentId: MISSION_COORDINATOR, dependsOn: ["security-review", "quality-review"], deliverables: ["executive-report"], acceptance: ["Pull request linked with its reviews; open decisions listed"] }),
  ];
  return {
    schema: "atlas-mission-plan/1",
    template: WEB_001,
    classification: "personal",
    summary:
      "Nina audits khaneilcampbell.com while Grace matches its evidence to your target roles. You approve the change. Nina drafts it as a pull request on the website repository. Security and Command Center review it in parallel; failed reviews go back to Nina with findings. Yusuf consolidates the report. Nothing is merged or published: you merge.",
    departments: ["agent_operations", "personal_career", "security_infrastructure", "command_center"],
    tasks,
    successCriteria: ["Findings backed by check runs and pages", "A draft pull request that passed security and quality review", "Every deliverable verified and filed in Atlas"],
    deliverables: ["website-audit", "career-alignment", "website-change", "security-assessment", "executive-report"],
    estimatedCostUsd: Math.round(tasks.reduce((s, t) => s + t.maxCostUsd, 0) * 100) / 100,
    risk: {
      level: "low",
      items: [
        { risk: "A change reaches the live site", mitigation: "Draft pull request only; merging is yours and the site's required checks must pass" },
        { risk: "Copy claims experience Khaneil doesn't have", mitigation: "Grace's alignment cites sources; you approve the scope before any change" },
        { risk: "Tracking or third-party scripts slip in", mitigation: "Security reviews against the site's CSP and your no-analytics decision" },
      ],
    },
  };
}

export const PASSION_001 = "PASSION-001";

/**
 * Benjaire Commercial Initiative 001, Passion Product (docs/commerce-initiatives.md on #680): validate one
 * digital-first Etsy product under a $50 ceiling. Research runs first; Khaneil picks the product and
 * confirms it's copyright-safe before any numbers are worked out. Nothing is listed, bought, advertised
 * or sent: the mission ends with a launch plan for Khaneil, and every commercial action stays his.
 */
export function passion001(): MissionPlan {
  const tasks: T[] = [
    task({ key: "plan", title: "Create the mission execution plan and assign departments", kind: "work", department: "agent_operations", work: "mission.plan", agentId: MISSION_COORDINATOR, dependsOn: [], deliverables: [], acceptance: ["Plan checked by Atlas: departments, agents, dependencies, gates and budget"] }),
    task({ key: "market", title: "Research demand for digital-first Etsy products in Benjaire's niche", kind: "work", department: "business_operations", work: "research.market", agentId: "benjaire-product-lab", dependsOn: ["plan"], deliverables: ["market-research-pdf"], acceptance: ["At least 5 candidate products, each with a demand signal and a source", "Digital only: no inventory, no physical goods", "Game titles and brands are an audience lens only, never used in a product"] }),
    task({ key: "competitors", title: "Compare existing listings: price, reviews and positioning", kind: "work", department: "business_operations", work: "research.competitors", agentId: "benjaire-product-lab", dependsOn: ["plan"], deliverables: ["competitor-analysis-xlsx"], acceptance: ["At least 5 competing listings with price and a source", "No copying of another seller's listing or design"] }),
    task({ key: "customer", title: "Turn buyer reviews and questions into product requirements", kind: "work", department: "business_operations", work: "requirements.customer", agentId: "benjaire-inquiry-manager", dependsOn: ["plan"], deliverables: ["product-requirements"], acceptance: ["Requirements traced to cited reviews or questions"] }),
    task({ key: "concept-approval", title: "Pick the product and confirm it's copyright-safe", kind: "approval_gate", department: "agent_operations", work: "executive.approval", agentId: "owner", dependsOn: ["market", "competitors", "customer"], authorizes: ["unit-economics", "pricing", "launch-plan"], deliverables: [], acceptance: ["Khaneil picks one product", "No third-party IP (no Rockstar, Take-Two or other brand names, logos or art)", "Digital first, no inventory, no paid ads"], maxCostUsd: 0 }),
    task({ key: "unit-economics", title: "Work out fees, margin and break-even inside the $50 ceiling", kind: "work", department: "financial_intelligence", work: "finance.unit_economics", agentId: "trade-desk", dependsOn: ["concept-approval"], deliverables: [], acceptance: ["Etsy listing, transaction and processing fees itemized with sources", "Total start-up spend stays at or under $50", "Break-even in paying customers, against the goal of 10"] }),
    task({ key: "pricing", title: "Recommend a launch price", kind: "work", department: "product_growth", work: "commercial.pricing", agentId: "commerce-operations-manager", dependsOn: ["unit-economics"], deliverables: ["pricing-recommendation"], acceptance: ["Price backed by competitor prices and the margin", "No discount or ad spend assumed"] }),
    task({ key: "launch-plan", title: "Plan the launch for Khaneil to approve", kind: "work", department: "product_growth", work: "commercial.strategy", agentId: "commerce-operations-manager", dependsOn: ["pricing"], deliverables: ["commercial-launch-plan"], acceptance: ["Steps to 10 paying customers without paid ads", "Every listing, purchase or message is marked as Khaneil's approval", "Etsy's AI disclosure rules followed"] }),
    task({ key: "report", title: "Consolidated mission report", kind: "report", department: "agent_operations", work: "mission.report", agentId: MISSION_COORDINATOR, dependsOn: ["launch-plan"], deliverables: ["executive-report"], acceptance: ["The chosen product, its numbers and the decisions left to Khaneil"] }),
  ];
  return {
    schema: "atlas-mission-plan/1",
    template: PASSION_001,
    classification: "business",
    summary:
      "Leila and the inquiry desk research demand, competing listings and buyer needs in parallel. You pick the product and confirm it's copyright-safe. Finance works out fees and break-even inside the $50 ceiling, then Sofia recommends a price and a launch plan. Yusuf consolidates the report. Nothing is listed, bought, advertised or sent: every commercial step is yours.",
    departments: ["agent_operations", "business_operations", "financial_intelligence", "product_growth"],
    tasks,
    successCriteria: ["One product you approved, digital first and copyright-safe", "Start-up spend at or under $50 with fees itemized", "A launch plan to 10 paying customers with no paid ads", "Every deliverable verified and filed in Atlas"],
    deliverables: ["market-research-pdf", "competitor-analysis-xlsx", "product-requirements", "pricing-recommendation", "commercial-launch-plan", "executive-report"],
    estimatedCostUsd: Math.round(tasks.reduce((s, t) => s + t.maxCostUsd, 0) * 100) / 100,
    risk: {
      level: "medium",
      items: [
        { risk: "A product uses someone else's game, brand or art", mitigation: "You confirm it's copyright-safe at the concept gate before any work on it" },
        { risk: "Etsy fees eat the $50 ceiling", mitigation: "Finance itemizes every fee with a source before a price is set" },
        { risk: "Something is listed, bought or advertised", mitigation: "No such step is planned; the launch plan only marks them for your approval" },
      ],
    },
  };
}

/** Strategy meetings (meetings.ts): each meeting type is a mission template with a fixed, bounded shape. */
const MEETING_TEMPLATES = Object.fromEntries(
  MEETINGS.map((m) => {
    const build = () => meetingPlan(m, WORK_COST, DELIVERABLES);
    return [m.template, { title: m.label, objective: m.objective, budgetUsd: meetingBudget(build()), build }];
  }),
);

export const TEMPLATES: Readonly<
  Record<
    string,
    {
      title: string;
      objective: string;
      budgetUsd: number;
      build: () => MissionPlan;
    }
  >
> = {
  [ATLAS_001]: {
    title: "Benjaire AI Product Launch",
    objective:
      "Research, validate, develop and prepare a commercially viable AI automation product for Benjaire.",
    budgetUsd: 5,
    build: atlas001,
  },
  [WEB_001]: {
    title: "Website improvement (khaneilcampbell.com)",
    objective: "Audit khaneilcampbell.com, align it with Khaneil's target roles and draft one approved improvement as a pull request.",
    budgetUsd: 2,
    build: web001,
  },
  [PASSION_001]: {
    title: "Passion Product 001 (Etsy)",
    objective:
      "Identify and validate one digital-first Etsy product for Benjaire under a $50 ceiling: research, copyright-safe concept, unit economics, pricing and a launch plan.",
    budgetUsd: 3,
    build: passion001,
  },
  ...MEETING_TEMPLATES,
};
