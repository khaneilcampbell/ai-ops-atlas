// Atlas Skills Engine: the shapes of the skill registry (catalog/skills/skills.yaml) and the portable
// skill packages (skills/<id>/SKILL.md, open Agent Skills format). Governance and instructions are
// kept apart: a SKILL.md says how to do the work, the registry entry says who may run it and how.

export const SKILL_STATUSES = ["draft", "in_review", "approved", "planned", "retired"] as const;
export type SkillStatus = (typeof SKILL_STATUSES)[number];

export const SKILL_RISKS = ["low", "medium", "high"] as const;
export type SkillRisk = (typeof SKILL_RISKS)[number];

export const SKILL_PROVIDERS = ["anthropic", "openai"] as const; // Gemini is reached only through the site's infer route, not skills.
export type SkillProvider = (typeof SKILL_PROVIDERS)[number];

/** The three Atlas programs every skill must serve (src/strategy/programs.ts). */
export const SKILL_OBJECTIVES = ["ascend", "genesis", "frontier"] as const;
export type SkillObjective = (typeof SKILL_OBJECTIVES)[number];

export const MEMORY_WRITES = ["none", "approved_findings_unverified", "lesson_unverified", "decision_journal", "proposal_for_review"] as const;
export type MemoryWrite = (typeof MEMORY_WRITES)[number];

export const SKILL_TIERS = ["foundational", "departmental", "specialized"] as const;
export type SkillTier = (typeof SKILL_TIERS)[number];

/**
 * The twelve competency domains of the shared skill library (ATLAS-KNOW-001, Khaneil 2026-12-30). A domain
 * says what kind of competence a skill is; `category` still says which department governs it.
 */
export const SKILL_DOMAINS = [
  "ai-engineering",
  "software-development",
  "cybersecurity",
  "cloud-infrastructure",
  "business-strategy",
  "financial-analysis",
  "project-management",
  "research-intelligence",
  "marketing-commerce",
  "quality-assurance",
  "workflow-automation",
  "documents-presentations",
] as const;
export type SkillDomain = (typeof SKILL_DOMAINS)[number];

export const SKILL_DOMAIN_NAMES: Readonly<Record<SkillDomain, string>> = {
  "ai-engineering": "AI engineering",
  "software-development": "Software development",
  cybersecurity: "Cybersecurity",
  "cloud-infrastructure": "Cloud infrastructure",
  "business-strategy": "Business strategy",
  "financial-analysis": "Financial analysis",
  "project-management": "Project management",
  "research-intelligence": "Research and intelligence",
  "marketing-commerce": "Marketing and commerce",
  "quality-assurance": "Quality assurance",
  "workflow-automation": "Workflow automation",
  "documents-presentations": "Document and presentation generation",
};

/**
 * executable: an agent can run it (SKILL.md with a method, evals and checks, tools that are Atlas capabilities).
 * reference: knowledge an agent reads but cannot run (points at an existing file, such as an Academy competency).
 * tool: deterministic Python code (tools/<id>/tool.py) with input and output schemas, run only by the
 *   no-network tool sandbox on code that is on main and matches its registry hash (ATLAS-AGENT-DEV-001).
 *   It also has a SKILL.md saying what it is for. It never calls a model and never adds a capability.
 * A document is never an executable skill until its execution requirements are checked by the registry.
 */
export const SKILL_KINDS = ["executable", "reference", "tool"] as const;
export type SkillKind = (typeof SKILL_KINDS)[number];

/**
 * Skill package standard. 1 = the Dec 8 Skills Engine sections. 2 = adds "## Safety restrictions" and a review
 * schedule (KNOW-001). A skill moves to 2 with its next version; the card says which skills still need it.
 */
export const SKILL_STANDARDS = [1, 2] as const;
export type SkillStandard = (typeof SKILL_STANDARDS)[number];
export const CURRENT_STANDARD: SkillStandard = 2;

export interface SkillVersion {
  version: string;
  sha256: string;
  date: string;
}

export interface SkillDepartment {
  id: string;
  name: string;
  objective: SkillObjective;
}

/** One registry entry. Planned skills carry only id, name, category, status and objectives. */
export interface SkillEntry {
  id: string;
  name: string;
  /** "foundational" or a department id. */
  category: string;
  /** Competency domain (one of SKILL_DOMAINS). */
  domain: SkillDomain | "";
  kind: SkillKind;
  status: SkillStatus;
  objectives: SkillObjective[];
  version?: string;
  risk?: SkillRisk;
  /** Atlas capability ids (src/intelligence/capabilities.ts) the method uses. */
  tools: string[];
  providers: SkillProvider[];
  /** Lowest model tier the method needs (0 = rules only, no model). */
  modelTier?: 0 | 1 | 2;
  budget?: { perRunUsd: number; maxRunsDay: number };
  dependsOn: string[];
  memory?: { reads: "approved"; writes: MemoryWrite; retainDays: number };
  /** Sensitive categories that need Khaneil's approval for each run. */
  approvals: string[];
  rollback?: "previous_version";
  provenance?: { source: string; author: string; reviewedBy: string | null; reviewedOn: string | null };
  history: SkillVersion[];
  /** Package standard the SKILL.md meets (non-planned executable skills). */
  standard?: SkillStandard;
  /** When the text was last reviewed and how often it must be (non-planned skills). */
  review?: { last: string; everyDays: number };
  /** Reference skills only: the repository file an agent reads, e.g. academy/<id>/COMPETENCY.md. */
  reference?: string;
  /** Tool skills only: the pinned code, its contract and its sandbox limits. */
  tool?: ToolSpec;
}

/** Hard ceilings for one tool run in the sandbox. A tool may ask for less, never more. */
export const TOOL_LIMITS = { timeoutMs: 10_000, memoryMb: 96, maxOutputKb: 1024, maxRunsDay: 20 } as const;

/** Data a tool may be given. Only public data until Khaneil approves more. */
export const TOOL_DATA_CLASSES = ["public"] as const;
export type ToolDataClass = (typeof TOOL_DATA_CLASSES)[number];

export interface ToolSpec {
  /** tools/<id>/tool.py: the code the sandbox runs. */
  entry: string;
  /** sha256 of tool.py. The Oracle sandbox runs nothing else (tools/manifest.json mirrors it; toolManifest.test.ts). */
  sha256: string;
  /** tools/<id>/schema.json: input and output JSON schemas. */
  schema: string;
  /** Where it helps: "<work kind>" or "<work kind>:<step>", read by the gap detector. */
  supports: string[];
  /** Python packages beyond the standard library. Empty until an allowlist exists. */
  dependencies: string[];
  dataClass: ToolDataClass;
  sandbox: { timeoutMs: number; memoryMb: number; maxOutputKb: number };
}

/** The parts of a SKILL.md the registry reads: frontmatter and section headings. */
export interface SkillPackage {
  id: string;
  name: string;
  description: string;
  metadata: Record<string, string>;
  body: string;
  headings: string[];
}

export interface SkillRegistry {
  departments: SkillDepartment[];
  skills: SkillEntry[];
  packages: Map<string, SkillPackage>;
  problems: string[];
}

/** Every section a skill body must have, in order of appearance. */
export const REQUIRED_SECTIONS = ["Purpose", "Inputs", "Method", "Quality requirements", "Deliverable", "Failure handling", "Evaluation"] as const;

/** Extra sections standard 2 requires, placed after "Failure handling" and before "Evaluation". */
export const STANDARD_2_SECTIONS = ["Safety restrictions"] as const;
