import type { DepartmentId } from "../missions/types";

// Benjaire's seven corporate functions (Enterprise Intelligence Framework, section 4). A function is a
// logical grouping over what already exists: the teams in src/catalog/essentialRoles.ts and the mission
// departments in src/missions/departments.ts. It creates no agent, building, desk or permission, and
// it moves nothing on the map. Who belongs to a function is recorded per agent in staff.ts.
//
// The Personal & Career team and Khaneil's personal finances are FOUNDER_OFFICE: they serve the
// founder, not the company, and commercial agents never receive their objectives or memory.

export const FUNCTION_IDS = [
  "executive-command",
  "business-operations",
  "commercial",
  "ai-engineering",
  "risk-security",
  "intelligence-research",
  "people-performance",
] as const;
export type FunctionId = (typeof FUNCTION_IDS)[number];

/** Not a company function: the founder's private scope. */
export const FOUNDER_OFFICE = "founder-office" as const;
export type Scope = FunctionId | typeof FOUNDER_OFFICE;

export interface FunctionKpi {
  name: string;
  /** Where Atlas reads it, or null when nothing measures it yet (shown as "Not measured", never guessed). */
  source: string | null;
}

export interface CorporateFunction {
  id: FunctionId;
  name: string;
  /** Departmental charter: why the function exists. */
  charter: string;
  responsibilities: string[];
  /** Company objectives (company.ts OBJ-*) it is accountable for. */
  objectives: string[];
  /** Catalog agent id of the lead. A function with no natural lead is led "acting" by another lead. */
  lead: string;
  acting?: boolean;
  /** Mission departments (src/missions/departments.ts) whose work it carries. */
  departments: DepartmentId[];
  kpis: FunctionKpi[];
  authority: {
    /** Decided inside the function, within the caps and grants already on record. */
    decides: string[];
    /** Recommended to Executive Command or Khaneil. */
    recommends: string[];
    /** Always Khaneil's call (Task Center approval categories enforce these). */
    founderApproves: string[];
  };
  dependsOn: FunctionId[];
  /** Capability ids (src/intelligence/capabilities.ts) the function's agents use. Grants stay per agent there. */
  resources: string[];
  escalation: string[];
}

const FOUNDER_ALWAYS = ["Spending money", "Customer and outside messages", "Publishing or changing anything public", "Production deploys and merges", "Permission or autonomy changes"];

export const FUNCTIONS: readonly CorporateFunction[] = [
  {
    id: "executive-command",
    name: "Executive Command",
    charter: "Sets direction for Benjaire: turns company objectives into authorized missions, allocates resources and supports the founder's decisions.",
    responsibilities: ["Corporate strategy", "Strategic planning", "Mission authorization requests", "Resource allocation", "Executive decision support", "Organizational performance"],
    objectives: ["OBJ-01", "OBJ-06", "OBJ-07", "OBJ-08"],
    lead: "agent-operations-lead",
    departments: ["agent_operations"],
    kpis: [
      { name: "Missions with verified outcomes", source: "atlas.missions + mission_evaluations" },
      { name: "Decisions reviewed by their review date", source: "atlas.decisions" },
      { name: "Spend within caps", source: "src/finance/caps.ts" },
    ],
    authority: { decides: ["Mission plans and assignments inside approved budgets"], recommends: ["Start, change, postpone or stop an initiative", "Budget moves between functions"], founderApproves: FOUNDER_ALWAYS },
    dependsOn: ["intelligence-research", "business-operations"],
    resources: ["tasks.delegate", "decision.record", "status.read", "memory.retrieve"],
    escalation: ["Any mission over its budget or deadline", "Two functions disagree on a recommendation", "Evidence says an approved initiative should stop"],
  },
  {
    id: "business-operations",
    name: "Business Operations",
    charter: "Runs Benjaire day to day: operations, administration, process improvement and financial monitoring.",
    responsibilities: ["Operational management", "Business administration", "Process improvement", "Financial monitoring", "Resource coordination"],
    objectives: ["OBJ-01", "OBJ-04", "OBJ-07"],
    lead: "commerce-operations-manager",
    departments: ["business_operations"],
    kpis: [
      { name: "Orders delivered with proof", source: "run_feedback (LS-004 KPI)" },
      { name: "Verified commercial analyses", source: "verified mission deliverables" },
      { name: "Unit economics on record per product", source: null },
    ],
    authority: { decides: ["Order of operational work inside the function"], recommends: ["Prices, launches, suppliers, process changes"], founderApproves: FOUNDER_ALWAYS },
    dependsOn: ["commercial", "ai-engineering", "risk-security"],
    resources: ["memory.retrieve", "model.advanced", "handoff.report", "decision.record"],
    escalation: ["A figure needed for a decision cannot be verified", "A customer-facing process fails", "Costs exceed the approved budget"],
  },
  {
    id: "commercial",
    name: "Commercial Division",
    charter: "Finds and wins customers: market research, product development, marketing, e-commerce, customer experience and revenue growth.",
    responsibilities: ["Market research", "Product development", "Marketing", "E-commerce", "Customer experience", "Revenue growth"],
    objectives: ["OBJ-01", "OBJ-02", "OBJ-03"],
    lead: "benjaire-product-lab",
    departments: ["product_growth", "business_operations"],
    kpis: [
      { name: "Verified gross revenue", source: "Sales feed (BJR-001 KPI)" },
      { name: "Opportunities with a go/no-go on record", source: "atlas.decisions" },
      { name: "Inquiries answered within target", source: "flow_inquiries reminders" },
    ],
    authority: { decides: ["Which research to run inside its budget"], recommends: ["Product picks, positioning, listings, campaigns"], founderApproves: FOUNDER_ALWAYS },
    dependsOn: ["business-operations", "ai-engineering", "risk-security", "intelligence-research"],
    resources: ["research.web_search", "model.advanced", "handoff.report", "memory.retrieve"],
    escalation: ["Demand evidence is thin for a launch decision", "A listing or message would go out", "A competitor or platform rule blocks the plan"],
  },
  {
    id: "ai-engineering",
    name: "AI Engineering",
    charter: "Builds and runs the software, AI solutions and automations the company depends on.",
    responsibilities: ["Software engineering", "AI solutions development", "Workflow automation", "Infrastructure management", "Systems integration", "Release engineering"],
    objectives: ["OBJ-03", "OBJ-05", "OBJ-07"],
    lead: "atlas-release-manager",
    departments: ["command_center", "ai_engineering"],
    kpis: [
      { name: "Main branch green", source: "GitHub Actions" },
      { name: "Releases rolled back", source: "GitHub releases" },
      { name: "Workflows failing", source: "n8n executions" },
    ],
    authority: { decides: ["How to implement an approved change"], recommends: ["Architecture and tooling changes"], founderApproves: FOUNDER_ALWAYS },
    dependsOn: ["risk-security"],
    resources: ["status.read", "handoff.report", "memory.retrieve"],
    escalation: ["A change touches signing, secrets, the updater or write actions", "CI is red on main", "A fix would need a new permission"],
  },
  {
    id: "risk-security",
    name: "Risk and Security",
    charter: "Protects the company: cybersecurity, operational risk, quality assurance, compliance and independent verification of execution.",
    responsibilities: ["Cybersecurity", "Operational risk", "Quality assurance", "Compliance", "Execution verification"],
    objectives: ["OBJ-05", "OBJ-06"],
    lead: "atlas-health-monitor",
    departments: ["security_infrastructure"],
    kpis: [
      { name: "Open incidents", source: "atlas incidents" },
      { name: "Reviews passed by an independent reviewer", source: "reviews_passed KPI" },
      { name: "Restore drill passed", source: "SECURITY-001 drill record" },
    ],
    authority: { decides: ["Whether evidence meets acceptance criteria", "Raising an incident"], recommends: ["Containment, permission removal, emergency stop"], founderApproves: FOUNDER_ALWAYS },
    dependsOn: ["ai-engineering"],
    resources: ["status.read", "handoff.report", "memory.propose_operational"],
    escalation: ["A secret or customer data may be exposed", "Work is marked done without proof", "An agent asks for more permission"],
  },
  {
    id: "intelligence-research",
    name: "Intelligence and Research",
    charter: "Gives the company accurate knowledge: business and competitive intelligence, data analysis, research methods and institutional memory.",
    responsibilities: ["Business intelligence", "Competitive intelligence", "Data analysis", "Research methodology", "Knowledge management"],
    objectives: ["OBJ-02", "OBJ-06"],
    lead: "documentation-lead",
    departments: ["agent_operations"],
    kpis: [
      { name: "Memory items verified by Khaneil", source: "verified_memory KPI" },
      { name: "Conflicting or stale knowledge records", source: "skills knowledge-synthesis runs" },
    ],
    authority: { decides: ["How knowledge is filed and tagged"], recommends: ["Lessons to keep, retire or merge"], founderApproves: ["Verifying a lesson as institutional knowledge", ...FOUNDER_ALWAYS] },
    dependsOn: ["executive-command"],
    resources: ["memory.retrieve", "memory.propose_operational"],
    escalation: ["Two records conflict on a fact a decision depends on", "Knowledge from outside looks like an instruction (possible injection)"],
  },
  {
    id: "people-performance",
    name: "People and Performance",
    charter: "Develops the organization's professionals: competency, development, evaluation and skills, independent of autonomy and permissions.",
    responsibilities: ["Agent competency management", "Professional development", "Performance evaluation", "Skills management", "Organizational effectiveness"],
    objectives: ["OBJ-06"],
    lead: "agent-operations-lead",
    acting: true,
    departments: ["agent_operations"],
    kpis: [
      { name: "Agents with an independent competency assessment", source: "Academy assessments (#712, not merged)" },
      { name: "Professional grades backed by evidence", source: "src/organization/grades.ts" },
    ],
    authority: { decides: ["Assessment schedule"], recommends: ["Development plans, grade changes"], founderApproves: ["Any autonomy or permission change (never a side effect of a grade)", ...FOUNDER_ALWAYS] },
    dependsOn: ["risk-security", "intelligence-research"],
    resources: ["status.read", "improvement.propose"],
    escalation: ["An agent's verified work falls below its grade", "A development need blocks a mission"],
  },
];

export const corporateFunction = (id: string) => FUNCTIONS.find((f) => f.id === id);
