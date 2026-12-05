import { BENJAIRE_OBJECTIVES } from "../business/objectives";
import type { DepartmentId } from "../missions/types";
import { DOMAIN_AREA, type LifeDomainId, type Sensitivity } from "./types";

// The six life domains of the Life Strategy Center. Each one says what it covers, which existing
// Atlas agents and mission departments can work for it, and what stays private. Agents are only
// listed where one already exists in the catalog (strategy.test.ts checks); a domain with none says
// so instead of inventing one. The Chief of Staff (catalog id agent-operations-lead, Yusuf) spans
// every domain as coordinator and is not repeated here.

/** The existing Chief of Staff, extended for the Life Strategy Center instead of adding a second one. */
export const CHIEF_OF_STAFF_AGENT_ID = "agent-operations-lead";

export interface LifeDomain {
  id: LifeDomainId;
  label: string;
  /** One line on what the domain is for. */
  summary: string;
  /** What the domain tracks, as Khaneil listed it. */
  focus: string[];
  /** Existing catalog agents that may support goals here. Empty means none exists yet. */
  supportingAgentIds: string[];
  /** Existing mission departments that may take its work (src/missions/departments.ts). */
  departments: DepartmentId[];
  /** Goals created here start at this sensitivity. */
  defaultSensitivity: Sensitivity;
  /** Records outside atlas.goals this domain links to (other objective registries), by id. */
  linkedObjectiveIds: string[];
  /** What agents must never do or see here, in plain words. */
  guardrails: string[];
}

const ALWAYS = "No agent submits, publishes, buys, pays or sends anything here without Khaneil's approval.";

export const LIFE_DOMAINS: readonly LifeDomain[] = [
  {
    id: "career",
    label: "Career & Professional Development",
    summary: "The move into a higher-value AI engineering role, and the skills, portfolio and network behind it.",
    focus: ["Career transition objectives", "AI engineering skill development", "Job application pipeline", "Interview preparation", "Professional certifications", "Portfolio website performance", "GitHub project development", "Professional networking opportunities"],
    supportingAgentIds: ["career-studio-lead", "github-profile-manager", "site-builder"],
    // personal_career joins when the Executive Intelligence Director work (#613) merges.
    departments: [],
    defaultSensitivity: "standard",
    linkedObjectiveIds: [],
    guardrails: [ALWAYS, "Agents never submit an application or message an employer or recruiter."],
  },
  {
    id: "business",
    label: "Business & Entrepreneurship",
    summary: "Benjaire: its strategic objectives, products, commerce and revenue.",
    focus: ["Benjaire business objectives", "Product discovery and validation", "Commerce operations", "Supplier research", "Revenue and profitability", "Market intelligence", "Product launch readiness", "Business growth opportunities"],
    supportingAgentIds: ["benjaire-ops-monitor", "benjaire-shop-manager", "commerce-operations-manager", "benjaire-product-lab", "benjaire-inquiry-manager"],
    departments: ["business_operations", "product_growth"],
    defaultSensitivity: "standard",
    // Benjaire's own objective list is the source of truth for this domain's business objectives.
    linkedObjectiveIds: BENJAIRE_OBJECTIVES.map((o) => o.id),
    guardrails: [ALWAYS, "Business records stay separate from personal ones; revenue counts only verified sales."],
  },
  {
    id: "finance",
    label: "Finance & Financial Independence",
    summary: "Income, savings, debt, reserves and cash flow, read-only and approval-gated.",
    focus: ["Income and expenses", "Savings objectives", "Debt reduction", "Emergency reserves", "Financial obligations", "Business and personal cash flow", "Financial scenario planning"],
    // Investment Operations is read-only research with its own trade approvals; it never moves money for a goal.
    supportingAgentIds: ["investment-operations"],
    // financial_intelligence joins when #613 merges.
    departments: [],
    defaultSensitivity: "personal",
    linkedObjectiveIds: [],
    guardrails: [ALWAYS, "Read-only: no transaction, transfer or payment is ever executed automatically.", "Personal amounts are never written into source files; Khaneil enters them."],
  },
  {
    id: "wellbeing",
    label: "Personal Development & Well-being",
    summary: "Learning, routines, a sustainable workload and real recovery time.",
    focus: ["Learning objectives", "Personal routines", "Sustainable workload", "Time management", "Personal milestones", "Leisure and recovery time"],
    // Deliberately none: health data is optional, private and kept from agents.
    supportingAgentIds: [],
    departments: [],
    defaultSensitivity: "personal",
    linkedObjectiveIds: [],
    guardrails: ["Health records are optional and never shown to any agent.", "No diagnostic assessments.", "Atlas never pushes for constant productivity; rest is a goal, not a gap."],
  },
  {
    id: "lifestyle",
    label: "Lifestyle & Freedom",
    summary: "Travel, where to live, time with family and friends, and time won back through delegation.",
    focus: ["Travel objectives", "Geographic flexibility", "Housing objectives", "Time with family and friends", "Personal experiences", "Time reclaimed through delegation"],
    supportingAgentIds: [],
    departments: [],
    defaultSensitivity: "personal",
    linkedObjectiveIds: [],
    guardrails: [ALWAYS, "Agents never book, buy or contact anyone for these goals."],
  },
  {
    id: "impact",
    label: "Global Impact & Legacy",
    summary: "Long-term community work, technology access and Jamaica-focused initiatives.",
    focus: ["Long-term community development objectives", "Technology accessibility initiatives", "Jamaica-focused innovation opportunities", "Educational and healthcare technology research", "Future philanthropic initiatives"],
    supportingAgentIds: [],
    departments: [],
    defaultSensitivity: "standard",
    linkedObjectiveIds: [],
    guardrails: [ALWAYS, "Research only until Khaneil turns an idea into a confirmed goal."],
  },
];

export const lifeDomain = (id: string) => LIFE_DOMAINS.find((d) => d.id === id);
export const domainArea = (id: LifeDomainId) => DOMAIN_AREA[id];
