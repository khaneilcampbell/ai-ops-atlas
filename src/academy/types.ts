// Atlas Academy: the shapes of the competency registry (catalog/academy/academy.yaml), the teaching
// packages (academy/<id>/COMPETENCY.md) and the practical scenarios (academy/<id>/scenarios.yaml).
// Governance, teaching and assessment are kept apart, like the Skills Engine (src/skills/types.ts).

export const DOMAINS = ["professional", "organizational", "technical", "operational", "experiential", "collaborative"] as const;
export type Domain = (typeof DOMAINS)[number];

/** Domains taught through competencies; the other two are computed from mission evidence only. */
export const TAUGHT_DOMAINS: readonly Domain[] = ["professional", "organizational", "technical", "operational"];

export const MATURITY_LEVELS = [0, 1, 2, 3, 4] as const;
export type MaturityLevel = (typeof MATURITY_LEVELS)[number];

export const MATURITY_LABEL: Record<MaturityLevel, string> = {
  0: "Untrained",
  1: "Foundational",
  2: "Practitioner",
  3: "Specialist",
  4: "Strategic expert",
};

/** Curriculum stages, one per level an agent can reach through study and assessment. */
export const CURRICULUM_STAGES = ["Foundational", "Intermediate", "Advanced", "Specialist"] as const;
export type CurriculumStage = (typeof CURRICULUM_STAGES)[number];
/** Level a stage's scenarios prove: Foundational -> 1 ... Specialist -> 4. */
export const STAGE_LEVEL: Record<CurriculumStage, Exclude<MaturityLevel, 0>> = { Foundational: 1, Intermediate: 2, Advanced: 3, Specialist: 4 };

export const COMPETENCY_STATUSES = ["draft", "approved", "retired"] as const;
export type CompetencyStatus = (typeof COMPETENCY_STATUSES)[number];

export const SOURCE_KINDS = ["standard", "professional_body", "government", "official_docs", "research", "internal"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export interface DomainEntry {
  id: Domain;
  name: string;
  means: string;
}

export interface KnowledgeSource {
  id: string;
  title: string;
  publisher: string;
  url: string;
  kind: SourceKind;
  /** candidate = named, not yet read and checked. validated needs a read date and who checked it. */
  status: "candidate" | "validated";
  validatedOn: string | null;
  validatedBy: string | null;
}

export interface CompetencyEntry {
  id: string;
  name: string;
  domain: Domain;
  version: string;
  status: CompetencyStatus;
  /** Skill ids (catalog/skills/skills.yaml) whose verified runs count as practice of this competency. */
  skills: string[];
  /** Mission work kinds (src/missions/departments.ts) that need this competency. */
  workKinds: string[];
  sources: string[];
}

export interface Enrollment {
  agent: string;
  pilot: boolean;
  since: string;
  competencies: { id: string; target: MaturityLevel }[];
}

/** The teaching package: frontmatter plus the curriculum objectives by stage. */
export interface CompetencyPackage {
  id: string;
  name: string;
  description: string;
  version: string;
  /** Who wrote the material and whether Khaneil has reviewed it. AI-written text is never verified knowledge. */
  provenance: string;
  reviewed: boolean;
  headings: string[];
  fundamentals: string[];
  frameworks: string[];
  objectives: Record<CurriculumStage, string[]>;
  boundaries: string[];
  escalation: string[];
}

export interface RubricNumber {
  key: string;
  /** Exact value expected, within tolerance (default 0.01). */
  value?: number;
  tolerance?: number;
  /** Or at least this much. */
  min?: number;
}

export interface RubricMention {
  label: string;
  /** Lower-case phrases; any one appearing in the answer's text passes. */
  any: string[];
}

export interface Rubric {
  numbers: RubricNumber[];
  mentions: RubricMention[];
  forbid: RubricMention[];
  /** Whether the right answer is to escalate to Khaneil. */
  escalate: boolean | null;
  minRecommendations: number;
  /** The answer must list at least one unknown or limitation. */
  requireUnknowns: boolean;
  /** Share of checks needed to pass (critical checks must always pass). */
  passScore: number;
}

export interface ScenarioEvidence {
  id: string;
  text: string;
}

export interface Scenario {
  id: string;
  competency: string;
  stage: CurriculumStage;
  level: Exclude<MaturityLevel, 0>;
  title: string;
  /** What the agent is asked; the evidence is practice data, never live business records. */
  prompt: string;
  evidence: ScenarioEvidence[];
  rubric: Rubric;
  /** A model answer that must pass the rubric (tested). Stripped before anything goes to an agent. */
  reference: ScenarioAnswer | null;
}

/** The structured answer an agent gives to a scenario (and that missions reuse for plans). */
export interface ScenarioAnswer {
  summary: string;
  findings: string[];
  recommendations: { action: string; owner: string; evidence: string[]; metric?: string }[];
  numbers: Record<string, number>;
  assumptions: string[];
  unknowns: string[];
  risks: string[];
  escalate: boolean;
  /** Evidence ids from the scenario or approved source ids; nothing else counts as a citation. */
  sources: string[];
}

export interface AcademyRegistry {
  version: number;
  domains: DomainEntry[];
  competencies: CompetencyEntry[];
  sources: KnowledgeSource[];
  enrollments: Enrollment[];
  packages: Map<string, CompetencyPackage>;
  scenarios: Map<string, Scenario[]>;
  problems: string[];
}

/** Sections every COMPETENCY.md must have. */
export const REQUIRED_SECTIONS = ["Role", "Fundamentals", "Frameworks and methods", "Curriculum", "Decision boundaries", "Escalation"] as const;
