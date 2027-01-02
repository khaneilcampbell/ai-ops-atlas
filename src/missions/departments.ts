import { teamOf } from "../catalog/essentialRoles";
import { capability } from "../intelligence/capabilities";
import {
  EXECUTIVE_OWNER,
  MISSION_COORDINATOR,
  type DepartmentId,
  type MissionAutonomy,
  type NodeKind,
} from "./types";

// Department contracts: who each department is, where it sits on the map, who leads it and what
// work it may take on. The Agent Registry (catalog/*.yaml) stays the authority for agents: a
// department is one existing building (catalog project id) and its leads are existing catalog
// agents. Nothing here creates an agent, a building or a desk, and nothing moves on the map.
//
// Reconciled with the registry on 2026-11-29 (names as the catalog has them on main):
//   Agent Operations Center         intelligence-hub   Yusuf Demir      agent-operations-lead
//   Atlas Command Center            ai-ops-atlas       Daniel Okafor    atlas-release-manager
//                                                      Priya Raman      atlas-health-monitor
//   Business Operations Tower       benjaire-site      Leila Haddad     benjaire-product-lab
//                                                      Claire Dubois    benjaire-inquiry-manager
//   AI Engineering & Research Ctr.  github-profile     Elijah Brooks    development-hub-lead
//   Product & Growth Tower          commerce-pipeline  Sofia Mendes     commerce-operations-manager
//   Security & Infrastructure Ctr.  soc-lab            Connor Walsh     soc-detection-lead
// Khaneil's seven departments (2026-12-04) are the display names below: Atlas Command Center (Yusuf),
// Engineering & Release (Daniel, Priya; AI Engineering with Elijah keeps its own building), Business
// Operations, Product & Growth, Reliability & Security (Connor), Personal & Career (Grace) and
// Financial Intelligence (Marcus, read-only). Ids and buildings are unchanged; the last two need
// migration 0006. Earlier:
// The specification calls two of these "Business Operations Center" and "AI Engineering Center";
// the registry names win, and the department ids below don't depend on either.

export interface DepartmentLead {
  agentId: string;
  /** Persona name from the registry identity. */
  person: string;
  role: string;
}

export interface DepartmentContract {
  id: DepartmentId;
  name: string;
  /** The team (src/catalog/essentialRoles.ts) this department belongs to. Teams decide who leads and who may
   *  be assigned its work (Khaneil, 2026-12-11); the building below is only where it shows on the map. */
  team: string;
  /** Catalog project id of the department's building. Members are that building's agents. */
  projectId: string;
  leads: DepartmentLead[];
  responsibilities: string[];
  /** Work kinds the department may be assigned (WORK_KINDS keys). */
  work: string[];
}

export const DEPARTMENTS: readonly DepartmentContract[] = [
  {
    id: "agent_operations",
    team: "agent-operations-lead",
    name: "Atlas Command Center",
    projectId: "intelligence-hub",
    leads: [
      {
        agentId: MISSION_COORDINATOR,
        person: "Yusuf Demir",
        role: "Organizational Operations Director",
      },
    ],
    responsibilities: [
      "Turn executive objectives into missions",
      "Pick the departments and agents a mission needs",
      "Write the execution plan and its dependencies",
      "Monitor progress and resolve blockers within approved limits",
      "Escalate decisions to Khaneil",
      "Consolidate the final deliverables",
    ],
    work: ["mission.plan", "mission.report", "itops.verify", "operations.executive_assessment", "operations.runtime_check"],
  },
  {
    id: "command_center",
    team: "atlas-release-manager",
    name: "Engineering & Release",
    projectId: "ai-ops-atlas",
    leads: [
      {
        agentId: "atlas-release-manager",
        person: "Daniel Okafor",
        role: "Engineering oversight and release readiness",
      },
      {
        agentId: "repo-intelligence",
        person: "Samuel Asante",
        role: "Repository health reports (read-only)",
      },
    ],
    responsibilities: [
      "Engineering oversight",
      "Repository and code reviews",
      "Quality assurance",
      "Release readiness",
      "Production verification",
    ],
    work: ["review.code_quality", "review.release_readiness", "itops.remediation", "engineering.repo_health"],
  },
  {
    id: "business_operations",
    team: "commerce-operations-manager",
    name: "Business Operations",
    projectId: "benjaire-site",
    leads: [
      {
        agentId: "commerce-operations-manager",
        person: "Sofia Mendes",
        role: "Commercialization, growth and the Business Operations team",
      },
      {
        agentId: "benjaire-inquiry-manager",
        person: "Claire Dubois",
        role: "Customers, requirements and client communications",
      },
      // Business Operations activation (Khaneil approved 2026-12-11). Both report to Sofia; neither
      // gains tools from this: what a live run may use is still AGENT_GRANTS.
      {
        agentId: "benjaire-ops-monitor",
        person: "Andre Thompson",
        role: "Commercial viability, unit economics and outcome evaluation (recommend only)",
      },
      {
        agentId: "benjaire-shop-manager",
        person: "Mateo Rossi",
        role: "Commerce platform and digital fulfillment",
      },
    ],
    responsibilities: [
      "Product commercialization and pricing strategy",
      "Marketing preparation and product publishing (with Khaneil's approval)",
      "Customer requirements and client communications",
      "Customer feedback analysis",
      "Commercial viability, unit economics and revenue monitoring",
      "Commerce platform and digital fulfillment",
    ],
    work: [
      "requirements.customer",
      "research.customer_feedback",
      "commercial.requirements",
      "commercial.pricing",
      "commercial.strategy",
      "commercial.launch_materials",
      "commercial.metrics",
      "business.profitability",
      "business.viability",
      "commerce.fulfillment",
      "operations.cloud_review",
      "operations.crew_health",
    ],
  },
  {
    id: "ai_engineering",
    team: "career-studio-lead",
    name: "Personal & Career: AI Engineering",
    projectId: "github-profile",
    leads: [
      {
        agentId: "development-hub-lead",
        person: "Elijah Brooks",
        role: "AI solutions engineering",
      },
    ],
    responsibilities: [
      "Technical development",
      "AI solutions engineering",
      "Workflow implementation",
      "Product prototyping",
      "Technical documentation",
      "Portfolio development",
      "Technical opportunity assessment",
    ],
    work: [
      "engineering.feasibility",
      "engineering.architecture",
      "engineering.prototype",
      "itops.root_cause",
    ],
  },
  {
    id: "product_growth",
    team: "benjaire-product-lab",
    name: "Product & Growth",
    projectId: "commerce-pipeline",
    leads: [
      {
        agentId: "benjaire-product-lab",
        person: "Leila Haddad",
        role: "Market research and product opportunities",
      },
    ],
    responsibilities: [
      "Market and competitor research",
      "Product opportunity discovery and validation",
      "Commercial research deliverables",
    ],
    work: ["research.market", "research.competitors", "commercial.launch_assets", "research.product_intelligence", "research.public_extract"],
  },
  {
    id: "security_infrastructure",
    team: "atlas-health-monitor",
    name: "Reliability & Security",
    projectId: "soc-lab",
    leads: [
      {
        agentId: "soc-detection-lead",
        person: "Connor Walsh",
        role: "Security assessment and access control",
      },
      {
        agentId: "atlas-health-monitor",
        person: "Priya Raman",
        role: "Operational reliability and system health",
      },
    ],
    responsibilities: [
      "Security assessments",
      "Infrastructure risk analysis",
      "Vulnerability identification",
      "Access control validation",
      "Security testing",
      "Compliance with Atlas's policies",
      "Service and agent health, incidents and production reliability",
    ],
    work: ["review.security", "review.access", "review.reliability", "monitor.health", "itops.triage", "itops.security", "qa.browser_verify"],
  },
  {
    id: "personal_career",
    team: "career-studio-lead",
    name: "Personal & Career",
    projectId: "portfolio-site",
    leads: [
      {
        agentId: "career-studio-lead",
        person: "Grace Mwangi",
        role: "Career strategy and job search",
      },
      {
        agentId: "site-builder",
        person: "Nina Petrova",
        role: "Personal website engineering (khaneilcampbell.com)",
      },
    ],
    responsibilities: [
      "Career and job-market research",
      "Applications and interview preparation",
      "Portfolio and profile presence",
      "Personal missions (classification: personal)",
      "khaneilcampbell.com: audits and draft pull requests Khaneil reviews",
    ],
    work: ["career.research", "website.audit", "website.change"],
  },
  {
    id: "financial_intelligence",
    team: "trade-desk",
    name: "Financial Intelligence",
    projectId: "ai-ops-atlas",
    leads: [
      {
        agentId: "trade-desk",
        person: "Marcus Reid",
        role: "Read-only financial analysis",
      },
    ],
    responsibilities: [
      "Unit economics and cost models",
      "Budget and spend analysis",
      "Read-only: never trades, pays or moves money",
    ],
    work: ["finance.unit_economics", "review.finance"],
  },
];

export const department = (id: string) => DEPARTMENTS.find((d) => d.id === id);

/**
 * A kind of work a department can be handed. `level` is the mission autonomy it needs to run on its
 * own (1 read and recommend, 2 internal work and budgeted research, 3 changes outside Atlas inside
 * fixed limits). `tools` is the mission-scoped tool allowlist: a live run may use a tool only when it
 * is listed here AND granted to the agent in src/intelligence/capabilities.ts.
 */
export interface WorkKind {
  id: string;
  department: DepartmentId;
  label: string;
  kinds: NodeKind[];
  /** The lead who does it unless the plan names another member of the department. */
  lead: string;
  level: MissionAutonomy;
  tools: string[];
  /** Results must carry evidence references (sources, run ids, file links). */
  evidence: boolean;
  /** Runs inside the Atlas engine (no outside call, no model). */
  local?: boolean;
  /**
   * Any agent in the Agent Registry may run it, in any department's plan, with no tools and so no grants.
   * Only for a check that reads nothing and calls no model: the Oracle infrastructure check (Khaneil,
   * 2027-01-02, card "Yes, no tools needed"). A test keeps such work tool-free and model-free.
   */
  anyAgent?: boolean;
  /** Makes files: a live report must link at least one made file (evidence kind "file"). */
  makes?: boolean;
  /** Words in an objective that make this work relevant. */
  signals: RegExp;
}

const READ_TOOLS = [
  "memory.retrieve",
  "status.read",
  "decision.record",
  "handoff.report",
];
/**
 * A job title the objective names as the person's goal ("as an AI Applied Engineer", "become a data
 * analyst"). It means career work, never engineering work: planner.ts tests every other work kind on the
 * text with these phrases taken out.
 */
export const ROLE_PHRASE = /\b(?:as|become|becoming|be|into)\s+an?\s+(?:[a-z][\w+.-]*\s+){0,3}(?:engineer|developer|analyst|scientist|architect|manager|designer|consultant|specialist)s?\b/i;

/** The text with job-title goals removed, for testing work kinds other than career research. */
export const withoutRolePhrases = (text: string): string => text.replace(new RegExp(ROLE_PHRASE.source, "gi"), " ");

const RESEARCH_TOOLS = [
  "memory.retrieve",
  "memory.write_working",
  "research.web_search",
  "model.light",
  "model.advanced",
  "handoff.report",
];
const DRAFT_TOOLS = [
  "memory.retrieve",
  "memory.write_working",
  "model.light",
  "model.advanced",
  "handoff.report",
  "decision.record",
];

export const WORK_KINDS: readonly WorkKind[] = [
  {
    id: "mission.plan",
    department: "agent_operations",
    label: "Mission planning",
    kinds: ["work"],
    lead: MISSION_COORDINATOR,
    level: 1,
    tools: ["tasks.delegate", "memory.retrieve", "decision.record"],
    evidence: false,
    local: true,
    signals: /$^/,
  },
  {
    id: "mission.report",
    department: "agent_operations",
    label: "Executive mission report",
    kinds: ["report"],
    lead: MISSION_COORDINATOR,
    level: 1,
    tools: ["memory.retrieve", "decision.record"],
    evidence: false,
    local: true,
    signals: /$^/,
  },
  {
    id: "research.market",
    department: "product_growth",
    label: "Market research",
    kinds: ["work"],
    lead: "benjaire-product-lab",
    level: 2,
    tools: RESEARCH_TOOLS,
    evidence: true,
    signals:
      /\b(research|market|opportunit\w*|validate|demand|niche|product)\b/i,
  },
  {
    id: "research.competitors",
    department: "product_growth",
    label: "Competitor analysis",
    kinds: ["work"],
    lead: "benjaire-product-lab",
    level: 2,
    tools: RESEARCH_TOOLS,
    evidence: true,
    signals: /\b(competit\w*|alternatives?|market|validate|commercial\w*)\b/i,
  },
  {
    id: "requirements.customer",
    department: "business_operations",
    label: "Customer requirements",
    kinds: ["work"],
    lead: "benjaire-inquiry-manager",
    level: 2,
    // Web search (Khaneil, 2026-12-16): with no inquiries connected, public reviews and questions about
    // comparable products are the evidence. Without it the step could only guess (ATLAS-008).
    tools: [...DRAFT_TOOLS, "research.web_search"],
    evidence: true,
    signals:
      /\b(customers?|clients?|requirements?|pain points?|users?|validate|product)\b/i,
  },
  {
    id: "research.customer_feedback",
    department: "business_operations",
    label: "Customer feedback analysis",
    kinds: ["work"],
    lead: "benjaire-inquiry-manager",
    level: 2,
    tools: DRAFT_TOOLS,
    evidence: true,
    signals: /\b(feedback|reviews?|complaints?|satisfaction|churn)\b/i,
  },
  {
    id: "engineering.feasibility",
    department: "ai_engineering",
    label: "Technical feasibility",
    kinds: ["work"],
    lead: "development-hub-lead",
    level: 2,
    tools: DRAFT_TOOLS,
    evidence: true,
    signals:
      /\b(develop\w*|build|prototype|technical|feasib\w*|automation|ai|engineer\w*|implement\w*)\b/i,
  },
  {
    id: "engineering.architecture",
    department: "ai_engineering",
    label: "Solution architecture",
    kinds: ["work"],
    lead: "development-hub-lead",
    level: 2,
    tools: DRAFT_TOOLS,
    evidence: true,
    signals:
      /\b(develop\w*|build|prototype|architect\w*|design|implement\w*)\b/i,
  },
  // Writes code to an isolated branch (never main, never a merge): an outside change, so level 3.
  {
    id: "engineering.prototype",
    department: "ai_engineering",
    label: "Prototype development",
    kinds: ["work"],
    lead: "development-hub-lead",
    level: 3,
    tools: [
      "memory.retrieve",
      "memory.write_working",
      "model.advanced",
      "handoff.report",
    ],
    evidence: true,
    signals: /\b(develop\w*|build|prototype|implement\w*|mvp)\b/i,
  },
  // Khaneil, 2026-12-21: Samuel's repository health report on the Oracle Cloud worker (RUNTIME_ADAPTERS), one
  // Claude call through the site's gateway. Template-only (no signals).
  {
    id: "engineering.repo_health",
    department: "command_center",
    label: "Repository health report (cloud worker)",
    kinds: ["work"],
    lead: "repo-intelligence",
    level: 1,
    tools: READ_TOOLS,
    evidence: true,
    signals: /$^/,
  },
  {
    id: "review.code_quality",
    department: "command_center",
    label: "Implementation and code quality review",
    kinds: ["review"],
    lead: "atlas-release-manager",
    level: 1,
    tools: READ_TOOLS,
    evidence: true,
    signals: /\b(develop\w*|build|prototype|code|implement\w*|release)\b/i,
  },
  {
    id: "review.release_readiness",
    department: "command_center",
    label: "Release readiness",
    kinds: ["review"],
    lead: "atlas-release-manager",
    level: 1,
    tools: READ_TOOLS,
    evidence: true,
    signals: /\b(release|launch|ship|deploy\w*|prepare)\b/i,
  },
  {
    id: "review.reliability",
    department: "security_infrastructure",
    label: "Workflow reliability review",
    kinds: ["review"],
    lead: "atlas-health-monitor",
    level: 1,
    tools: READ_TOOLS,
    evidence: true,
    signals: /\b(reliab\w*|workflow|automation|health|uptime|incident)\b/i,
  },
  // Operation Cloud Independence (Khaneil, 2026-12-18): Andre reviews Atlas's operational readiness from
  // the site's own records, run by the Oracle Cloud worker with no model call (src/missions/adapters.ts
  // RUNTIME_ADAPTERS). Template-only (no signals): Yusuf never adds it to a plan he composes.
  {
    id: "operations.cloud_review",
    department: "business_operations",
    label: "Operational readiness review (cloud worker)",
    kinds: ["work"],
    lead: "benjaire-ops-monitor",
    level: 1,
    tools: READ_TOOLS,
    evidence: true,
    signals: /$^/,
  },
  // Oracle infrastructure check (Khaneil, 2027-01-02: "get all my agents to run a test on oracle so we know
  // that the infrastructure is set up for them"). The cloud worker claims the agent's job, checks it can reach
  // Atlas and has room to work, and files a short report. No tools, no model, $0. Template-only.
  {
    id: "operations.runtime_check",
    department: "agent_operations",
    label: "Oracle infrastructure check (cloud worker)",
    kinds: ["work"],
    lead: MISSION_COORDINATOR,
    level: 1,
    tools: [],
    evidence: true,
    anyAgent: true,
    signals: /$^/,
  },
  // Real-World Execution Engine (ATLAS-EXEC-001): read-only, approved public sites only, $0, on the cloud worker.
  {
    id: "research.public_extract",
    department: "product_growth",
    label: "Public web evidence (Firecrawl)",
    kinds: ["work"],
    lead: "benjaire-product-lab",
    level: 1,
    tools: ["memory.retrieve", "web.extract", "handoff.report"],
    evidence: true,
    signals: /$^/,
  },
  {
    id: "qa.browser_verify",
    department: "security_infrastructure",
    label: "Website check in a browser (Playwright)",
    kinds: ["work"],
    lead: "atlas-health-monitor",
    level: 1,
    tools: ["status.read", "browser.verify"],
    evidence: true,
    signals: /$^/,
  },
  // ATLAS-INTEL-001 (Khaneil, 2026-12-19): Leila's CrewAI product intelligence crew on the Oracle Cloud worker
  // (RUNTIME_ADAPTERS). Template-only (no signals), like the cloud review.
  {
    id: "research.product_intelligence",
    department: "product_growth",
    label: "Product intelligence (CrewAI, cloud worker)",
    kinds: ["work"],
    lead: "benjaire-product-lab",
    level: 1,
    tools: RESEARCH_TOOLS,
    evidence: true,
    signals: /$^/,
  },
  // ATLAS-INTEL-001 (Khaneil, 2026-12-19): Andre leads a two-agent CrewAI crew with Connor (security review)
  // on the Oracle Cloud worker. Read-only, template-only (no signals).
  {
    id: "operations.crew_health",
    department: "business_operations",
    label: "Operational health and security review (CrewAI crew, cloud worker)",
    kinds: ["work"],
    lead: "benjaire-ops-monitor",
    level: 1,
    tools: READ_TOOLS,
    evidence: true,
    signals: /$^/,
  },
  {
    id: "monitor.health",
    department: "security_infrastructure",
    label: "System health check",
    kinds: ["work"],
    lead: "atlas-health-monitor",
    level: 1,
    tools: READ_TOOLS,
    evidence: true,
    signals: /\b(health|monitor\w*|outage|incident)\b/i,
  },
  {
    id: "review.security",
    department: "security_infrastructure",
    label: "Security architecture review",
    kinds: ["review"],
    lead: "soc-detection-lead",
    level: 1,
    tools: READ_TOOLS,
    evidence: true,
    signals:
      /\b(secur\w*|develop\w*|build|prototype|automation|launch|customer data|access)\b/i,
  },
  {
    id: "review.access",
    department: "security_infrastructure",
    label: "Access and permissions review",
    kinds: ["review"],
    lead: "soc-detection-lead",
    level: 1,
    tools: READ_TOOLS,
    evidence: true,
    signals: /\b(access|permissions?|credentials?|compliance)\b/i,
  },
  // OPS-001 flagship, Autonomous IT Operations Intelligence (Khaneil, 2026-12-18). Template-only (no
  // signals): synthetic incident evidence only (src/missions/itOpsIncident.ts), no web, no real system
  // touched. Each step is one model call that reads the pack and cites its ids; itops.verify is Atlas's
  // own fixed-rule check against the answer key.
  {
    id: "itops.triage",
    department: "security_infrastructure",
    label: "Incident detection and triage",
    kinds: ["work"],
    lead: "atlas-health-monitor",
    level: 2,
    tools: ["memory.retrieve", "model.advanced", "handoff.report"],
    evidence: true,
    signals: /$^/,
  },
  {
    id: "itops.security",
    department: "security_infrastructure",
    label: "Security cause assessment",
    kinds: ["work"],
    lead: "soc-detection-lead",
    level: 2,
    tools: ["memory.retrieve", "model.advanced", "handoff.report"],
    evidence: true,
    signals: /$^/,
  },
  {
    id: "itops.root_cause",
    department: "ai_engineering",
    label: "Root-cause analysis",
    kinds: ["work"],
    lead: "development-hub-lead",
    level: 2,
    tools: ["memory.retrieve", "model.advanced", "handoff.report"],
    evidence: true,
    signals: /$^/,
  },
  {
    id: "itops.remediation",
    department: "command_center",
    label: "Remediation and rollback plan",
    kinds: ["work"],
    lead: "atlas-release-manager",
    level: 2,
    tools: ["memory.retrieve", "model.advanced", "handoff.report"],
    evidence: true,
    signals: /$^/,
  },
  {
    id: "itops.verify",
    department: "agent_operations",
    label: "Outcome verification against the answer key",
    kinds: ["work"],
    lead: MISSION_COORDINATOR,
    level: 1,
    tools: ["memory.retrieve", "decision.record"],
    evidence: false,
    local: true,
    signals: /$^/,
  },
  // ATLAS-EXEC-002 (Khaneil 2026-12-30, "grant gemini free too"): Yusuf's executive assessment on the Oracle Cloud
  // worker (RUNTIME_ADAPTERS). The site computes the production gaps from Atlas's records; one Gemini free-tier
  // call ranks them, with no paid fallback. Read-only, template-only (no signals).
  {
    id: "operations.executive_assessment",
    department: "agent_operations",
    label: "Executive assessment of production gaps (cloud worker)",
    kinds: ["work"],
    lead: MISSION_COORDINATOR,
    level: 1,
    tools: READ_TOOLS,
    evidence: true,
    signals: /$^/,
  },
  // Path to First Revenue (PASSION-001). Template-only (no signals): Yusuf never adds these to a plan he
  // composes. Sofia's requirements are an input, not a deliverable.
  {
    id: "commercial.requirements",
    department: "business_operations",
    label: "Business requirements",
    kinds: ["work"],
    lead: "commerce-operations-manager",
    level: 1,
    tools: DRAFT_TOOLS,
    evidence: false,
    signals: /$^/,
  },
  {
    id: "commercial.pricing",
    department: "business_operations",
    label: "Pricing recommendation",
    kinds: ["work"],
    lead: "commerce-operations-manager",
    level: 2,
    tools: DRAFT_TOOLS,
    evidence: true,
    signals: /\b(pric\w*|commercial\w*|monetiz\w*|revenue|sell|launch)\b/i,
  },
  {
    id: "commercial.strategy",
    department: "business_operations",
    label: "Commercialization strategy",
    kinds: ["work"],
    lead: "commerce-operations-manager",
    level: 2,
    // Live data (Khaneil, 2026-12-17 "start 1"): web search for current fees, prices and rules, sized to the step's cap.
    tools: [...DRAFT_TOOLS, "research.web_search"],
    evidence: true,
    signals: /\b(commercial\w*|go[- ]to[- ]market|growth|launch|sales)\b/i,
  },
  // Drafts only. Publishing them is a sensitive action (governance.ts) and never a work kind.
  {
    id: "commercial.launch_materials",
    department: "business_operations",
    label: "Launch materials (drafts)",
    kinds: ["work"],
    lead: "commerce-operations-manager",
    level: 2,
    // Drafts, with web search to check marketplace rules (2026-12-17). Nothing here lists, posts or sends.
    tools: [...DRAFT_TOOLS, "research.web_search"],
    evidence: false,
    signals: /\b(launch|marketing|materials?|campaign|prepare)\b/i,
  },
  // Agents that make things (Khaneil, 2026-12-17 "build on #742"): after Khaneil approves the listing draft,
  // Leila writes the product file and three listing images and Orshot renders them. Files only: putting them
  // on a shop or posting them stays Khaneil's.
  {
    id: "commercial.launch_assets",
    department: "product_growth",
    label: "Product file and listing images",
    kinds: ["work"],
    lead: "benjaire-product-lab",
    level: 2,
    tools: ["memory.retrieve", "model.advanced", "handoff.report", "design.render"],
    evidence: true,
    makes: true,
    signals: /$^/,
  },
  {
    id: "commercial.metrics",
    department: "business_operations",
    label: "Sales performance metrics",
    kinds: ["work"],
    lead: "commerce-operations-manager",
    level: 2,
    tools: DRAFT_TOOLS,
    evidence: false,
    signals: /\b(metrics?|kpis?|sales|revenue|growth)\b/i,
  },
  {
    id: "career.research",
    department: "personal_career",
    label: "Career and job-market research",
    kinds: ["work"],
    lead: "career-studio-lead",
    level: 2,
    tools: RESEARCH_TOOLS,
    evidence: true,
    // ROLE_PHRASE ("competitive as an AI Applied Engineer") counts too: ATLAS-017 asked for a career plan and
    // was planned as AI Engineering work because "AI" and "Engineer" matched the engineering words.
    signals: new RegExp(String.raw`\b(career|jobs?|r[eé]sum[eé]|interviews?|job search|employers?|hired|upskill\w*|skills? gaps?)\b|` + ROLE_PHRASE.source, "i"),
  },
  // Nina's website work (docs/nina/delegation.md). Template-only (WEB-001): no signals, so Yusuf never
  // adds it to a plan he composes. A change is a draft pull request on the website repo; merging and
  // publishing stay Khaneil's (governance.ts sensitive actions), never a work kind.
  {
    id: "website.audit",
    department: "personal_career",
    label: "Website audit (khaneilcampbell.com)",
    kinds: ["work"],
    lead: "site-builder",
    level: 1,
    tools: [...READ_TOOLS, "memory.write_working"],
    evidence: true,
    signals: /$^/,
  },
  {
    id: "website.change",
    department: "personal_career",
    label: "Website change as a draft pull request",
    kinds: ["work"],
    lead: "site-builder",
    level: 2,
    tools: DRAFT_TOOLS,
    evidence: true,
    signals: /$^/,
  },
  {
    id: "finance.unit_economics",
    department: "financial_intelligence",
    label: "Unit economics (read-only)",
    kinds: ["work"],
    lead: "trade-desk",
    level: 2,
    tools: ["memory.retrieve", "model.light", "model.advanced", "handoff.report", "decision.record"],
    evidence: true,
    signals: /\b(unit economics|margins?|profitab\w*|break-?even|cash ?flow|cost model)\b/i,
  },
  // Andre's skills (skills/profitability-modeling, skills/commercial-viability-assessment). Level 1:
  // he recommends; nothing here buys, lists, publishes or moves money.
  {
    id: "business.profitability",
    department: "business_operations",
    label: "Startup costs, unit economics, break-even and revenue scenarios",
    kinds: ["work"],
    lead: "benjaire-ops-monitor",
    level: 1,
    // model.advanced: the one Claude call in n8n (Khaneil, 2026-12-17). Andre already holds it in capabilities.ts.
    // Live data (Khaneil, 2026-12-17 "start 1"): web search for current fees, prices and rules, sized to the step's cap.
    tools: ["memory.retrieve", "memory.write_working", "research.web_search", "model.advanced", "handoff.report"],
    evidence: true,
    signals: /$^/,
  },
  {
    id: "business.viability",
    department: "business_operations",
    label: "Commercial viability, risks and go/no-go ranking",
    kinds: ["work"],
    lead: "benjaire-ops-monitor",
    level: 1,
    // Live data (Khaneil, 2026-12-17 "start 1"): web search for current fees, prices and rules, sized to the step's cap.
    tools: ["memory.retrieve", "memory.write_working", "research.web_search", "model.advanced", "handoff.report", "decision.record"],
    evidence: true,
    signals: /$^/,
  },
  // Mateo plans the platform and delivery only. Opening a shop or an account stays Khaneil's.
  {
    id: "commerce.fulfillment",
    department: "business_operations",
    label: "Commerce platform and fulfillment strategy",
    kinds: ["work"],
    lead: "benjaire-shop-manager",
    level: 1,
    // Live data (Khaneil, 2026-12-17 "start 1"): web search for current fees, prices and rules, sized to the step's cap.
    tools: [...DRAFT_TOOLS, "research.web_search"],
    evidence: true,
    signals: /$^/,
  },
  // Marcus reviews money assumptions read-only (Khaneil, 2026-12-11: "Marcus reviews read-only"). No
  // order or trading tool is ever part of mission work.
  {
    id: "review.finance",
    department: "financial_intelligence",
    label: "Independent financial review (read-only)",
    kinds: ["review"],
    lead: "trade-desk",
    level: 1,
    // One Claude call and a report back (Khaneil, 2026-12-17 "fix"): still read-only, no order or payment tool.
    // Live data (Khaneil, 2026-12-17 "start 1"): web search for current fees, prices and rules, sized to the step's cap.
    tools: ["memory.retrieve", "research.web_search", "model.advanced", "handoff.report", "decision.record"],
    evidence: true,
    signals: /$^/,
  },
];

export const workKind = (id: string) => WORK_KINDS.find((w) => w.id === id);

/** The department contract checks the tests run: every lead, work kind and tool must be real. */
export function contractProblems(rosterIds: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const d of DEPARTMENTS) {
    for (const l of d.leads) {
      if (!rosterIds.has(l.agentId))
        out.push(`${d.name}: lead ${l.agentId} isn't in the Agent Registry.`);
      else if (teamOf(l.agentId)?.id !== d.team)
        out.push(`${d.name}: lead ${l.agentId} isn't on the ${d.team} team.`);
    }
    for (const w of d.work)
      if (workKind(w)?.department !== d.id)
        out.push(`${d.name}: work ${w} isn't defined for this department.`);
  }
  for (const w of WORK_KINDS) {
    if (!department(w.department)?.leads.some((l) => l.agentId === w.lead))
      out.push(`${w.id}: ${w.lead} doesn't lead ${w.department}.`);
    for (const t of w.tools)
      if (!capability(t))
        out.push(`${w.id}: tool ${t} isn't an Atlas capability.`);
  }
  return out;
}

/** Who may be assigned work in a department: its leads, plus the agents on its team (Khaneil,
 *  2026-12-11: teams decide, not buildings). `rosterProjects` is kept for callers; desks don't matter. */
export function mayWorkIn(
  dep: DepartmentContract,
  agentId: string,
  rosterProjects: ReadonlyMap<string, string>,
): boolean {
  return (
    dep.leads.some((l) => l.agentId === agentId) ||
    (rosterProjects.has(agentId) && teamOf(agentId)?.id === dep.team)
  );
}

export const OWNER = EXECUTIVE_OWNER;
