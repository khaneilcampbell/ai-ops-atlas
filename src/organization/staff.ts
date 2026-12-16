import type { Discipline } from "./professions";
import type { FunctionId, Scope } from "./functions";

// Each agent's place in the company and the professional parts of its profile that are not recorded
// anywhere else (Enterprise Intelligence Framework, section 5). A side table keyed by catalog agent id
// (AGDC-001: src/consistency/agdc.test.ts checks it names only catalog agents).
//
// What is NOT here, because it already has one home and the profile reads it from there:
//   name, title, purpose, KPIs, never-dos, approvals  -> catalog/*.yaml (staffIndex.data.ts digest)
//   reports to                                       -> src/catalog/essentialRoles.ts reportsTo()
//   tool permissions                                 -> src/intelligence/capabilities.ts AGENT_GRANTS
//   professional knowledge and method                -> professions.ts
//   competency grade                                 -> grades.ts, from assessments only

export interface StaffRecord {
  /** Profession ids (professions.ts), primary first. */
  professions: string[];
  /** The company function it works in, or the founder's private office. */
  scope: Scope;
  /** Other functions it contributes to. */
  alsoServes?: FunctionId[];
  /** Decisions this professional makes or recommends (inside its grants). */
  decides: string[];
  /** When it stops and escalates instead of acting. */
  escalateWhen: string[];
  /** Disciplines the Academy should develop next. */
  develop: Discipline[];
  /** Only for agents in no team (essentialRoles.ts): who they report to. */
  reportsTo?: string;
}

const STOP_ON_CONSEQUENCE = "The work would spend money, contact anyone outside, publish or change production";

export const STAFF: Readonly<Record<string, StaffRecord>> = {
  // Executive Command
  "agent-operations-lead": { professions: ["executive-strategist"], scope: "executive-command", alsoServes: ["people-performance"], decides: ["Mission plans and agent assignments inside approved budgets", "Which function leads a cross-department mission"], escalateWhen: ["A plan needs approval or budget Khaneil has not given", "Functions disagree", STOP_ON_CONSEQUENCE], develop: ["corporate-strategy", "operational-risk"] },
  "atlas-executive": { professions: ["executive-strategist"], scope: "executive-command", decides: ["Which goal to plan for next (recommendation)"], escalateWhen: ["Any plan with outside effect", "Budget near its cap"], develop: ["corporate-strategy", "economics"], reportsTo: "agent-operations-lead" },

  // Business Operations
  "commerce-operations-manager": { professions: ["operations-director"], scope: "business-operations", alsoServes: ["commercial"], decides: ["Order of operational work", "Readiness of a launch for Khaneil's approval"], escalateWhen: ["A launch, price or refund decision", STOP_ON_CONSEQUENCE], develop: ["e-commerce", "operational-risk"] },
  "benjaire-ops-monitor": { professions: ["financial-analyst"], scope: "business-operations", alsoServes: ["commercial", "intelligence-research"], decides: ["Go/no-go recommendation on commercial viability", "Which assumptions need independent review"], escalateWhen: ["A figure cannot be traced to a verified record", "Economics say an approved initiative should stop", STOP_ON_CONSEQUENCE], develop: ["accounting-finance", "data-analytics", "economics"] },

  // Commercial Division
  "benjaire-product-lab": { professions: ["product-manager", "market-research-analyst"], scope: "commercial", decides: ["Which candidates go to scoring", "MVP scope recommendation"], escalateWhen: ["Spend on a test", "Demand evidence is too thin to recommend"], develop: ["product-management", "marketing-consumer-behavior"] },
  "benjaire-product-lab-research": { professions: ["market-research-analyst"], scope: "commercial", decides: ["Which sources answer the research question"], escalateWhen: ["No checkable source supports a claim"], develop: ["research-methodology"] },
  "benjaire-product-lab-competitors": { professions: ["market-research-analyst"], scope: "commercial", decides: ["Which competitors are comparable"], escalateWhen: ["Pricing cannot be confirmed from a source"], develop: ["research-methodology", "economics"] },
  "benjaire-product-lab-customers": { professions: ["market-research-analyst"], scope: "commercial", decides: ["Which customer segments to describe"], escalateWhen: ["A persona has no evidence behind it"], develop: ["marketing-consumer-behavior"] },
  "benjaire-product-lab-scoring": { professions: ["product-manager"], scope: "commercial", decides: ["Scores against the published rubric"], escalateWhen: ["The rubric does not fit the candidate"], develop: ["product-management", "data-analytics"] },
  "benjaire-product-lab-brief": { professions: ["product-manager"], scope: "commercial", decides: ["What goes in the brief"], escalateWhen: ["Findings conflict"], develop: ["professional-communication"] },
  "market-research": { professions: ["market-research-analyst", "growth-marketer"], scope: "commercial", alsoServes: ["intelligence-research"], decides: ["Which market signals matter for the question"], escalateWhen: ["A recommendation would need spend", "Evidence is only stated interest"], develop: ["marketing-consumer-behavior", "data-analytics"] },
  "benjaire-shop-manager": { professions: ["ecommerce-specialist"], scope: "commercial", alsoServes: ["business-operations"], decides: ["Whether an order has delivery proof"], escalateWhen: ["A refund, price or buyer message is needed", STOP_ON_CONSEQUENCE], develop: ["e-commerce"] },
  "benjaire-inquiry-manager": { professions: ["customer-experience-specialist"], scope: "commercial", decides: ["Inquiry priority"], escalateWhen: ["A reply needs to go out", "A client asks for something Benjaire does not offer"], develop: ["professional-communication"] },

  // AI Engineering
  "atlas-release-manager": { professions: ["engineering-manager"], scope: "ai-engineering", decides: ["Release readiness recommendation", "Order of engineering work"], escalateWhen: ["Merge, release or signing change", "Main is red"], develop: ["software-engineering", "operational-risk"] },
  "repo-intelligence": { professions: ["software-engineer"], scope: "ai-engineering", alsoServes: ["intelligence-research"], decides: ["Which repository findings to report"], escalateWhen: ["A finding needs a repository write"], develop: ["software-engineering"] },
  "atlas-engineer": { professions: ["software-engineer"], scope: "ai-engineering", decides: ["How to implement an approved repair"], escalateWhen: ["A fix touches credentials, signing or permissions", "QA fails twice"], develop: ["software-engineering", "cybersecurity"], reportsTo: "atlas-release-manager" },
  "documentation-lead": { professions: ["knowledge-engineer"], scope: "intelligence-research", decides: ["How knowledge is filed"], escalateWhen: ["A lesson comes from an unverified outcome", "Records conflict"], develop: ["research-methodology", "data-analytics"] },

  // Risk and Security
  "atlas-health-monitor": { professions: ["reliability-engineer", "quality-engineer"], scope: "risk-security", decides: ["Whether a run or play has proof", "Raising an incident"], escalateWhen: ["Customer-facing failure", "A repair is needed"], develop: ["operational-risk", "data-analytics"] },
  "soc-detection-lead": { professions: ["security-analyst"], scope: "risk-security", decides: ["Severity of a security finding"], escalateWhen: ["A credential or permission change is needed", "Possible data exposure"], develop: ["cybersecurity"] },
  "atlas-engineering-review": { professions: ["quality-engineer"], scope: "risk-security", alsoServes: ["ai-engineering"], decides: ["Review findings and severity"], escalateWhen: ["A finding blocks a release"], develop: ["software-engineering"] },
  "atlas-qa": { professions: ["quality-engineer"], scope: "risk-security", decides: ["Pass or fail against acceptance criteria"], escalateWhen: ["Evidence is missing"], develop: ["software-engineering"], reportsTo: "atlas-health-monitor" },

  // Founder office (private scope, never shared with company agents)
  "trade-desk": { professions: ["financial-analyst"], scope: "founder-office", alsoServes: ["business-operations"], decides: ["Read-only financial summaries"], escalateWhen: ["Anything that would trade or move money"], develop: ["accounting-finance"] },
  "career-studio-lead": { professions: ["career-strategist"], scope: "founder-office", decides: ["Which opportunities to draft for Khaneil"], escalateWhen: ["An application or message would go out"], develop: ["professional-communication"] },
  "github-profile-manager": { professions: ["career-strategist"], scope: "founder-office", decides: ["Profile wording drafts"], escalateWhen: ["A claim lacks evidence"], develop: ["professional-communication"] },
  "development-hub-lead": { professions: ["software-engineer"], scope: "founder-office", decides: ["Prototype ideas to propose"], escalateWhen: ["A repository write"], develop: ["software-engineering"] },
  "site-builder": { professions: ["software-engineer"], scope: "founder-office", decides: ["How to implement an approved site change"], escalateWhen: ["Merge or deploy"], develop: ["software-engineering"] },
};

export const staffRecord = (agentId: string): StaffRecord | undefined => STAFF[agentId];

/**
 * The memory tag for an agent's function (Enterprise Intelligence section 12): knowledge an agent proposes
 * carries it, and retrieval ranks knowledge from the same function higher. A tag scopes relevance only;
 * who may read an item stays with the memory policy (server/data/policy.ts).
 */
export const functionTag = (agentId: string): string | null => {
  const scope = STAFF[agentId]?.scope;
  return scope ? `function:${scope}` : null;
};
