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
