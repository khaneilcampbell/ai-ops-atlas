// Professional competency grades P1-P5 (Enterprise Intelligence Framework, section 8). A grade says
// how competent an agent has been shown to be; it is computed from assessments, never typed in.
//
// A grade is independent of autonomy and permissions: this module imports neither
// src/intelligence/capabilities.ts nor any autonomy setting (grades.test.ts checks), so advancing a
// grade can't grant a tool or raise a level. Those change only through capabilities.ts and Khaneil.
//
// Assessments come from the Academy (#712: graded scenarios, grader != agent) and from verified mission
// work Khaneil kept. Until those exist an agent is "Not assessed", never a default P1.

export const GRADES = ["P1", "P2", "P3", "P4", "P5"] as const;
export type Grade = (typeof GRADES)[number];

export const GRADE_INFO: Record<Grade, { name: string; meaning: string }> = {
  P1: { name: "Associate", meaning: "Foundational knowledge and guided execution." },
  P2: { name: "Specialist", meaning: "Independent execution of defined professional responsibilities." },
  P3: { name: "Senior Specialist", meaning: "Complex problem-solving and professional judgment." },
  P4: { name: "Department Lead", meaning: "Departmental coordination and objective management." },
  P5: { name: "Executive", meaning: "Strategic planning and organizational decision support." },
};

export const CRITERIA = [
  "domain_knowledge",
  "practical_competency",
  "reasoning_quality",
  "evidence_accuracy",
  "execution_reliability",
  "decision_quality",
  "collaboration",
  "business_impact",
  "resource_efficiency",
  "security_compliance",
] as const;
export type Criterion = (typeof CRITERIA)[number];

/** Criteria that only real, verified work can show (an exam scenario is not enough). */
export const WORK_ONLY: ReadonlySet<Criterion> = new Set(["execution_reliability", "business_impact", "collaboration"]);

export interface Assessment {
  agentId: string;
  criterion: Criterion;
  /** 0 not shown, 1 foundational, 2 independent, 3 senior, 4 leading. */
  score: 0 | 1 | 2 | 3 | 4;
  /** Who graded it: another agent id or "owner". Never the agent itself. */
  grader: string;
  /** scenario: an Academy practice scenario; work: a verified mission deliverable or run. */
  basis: "scenario" | "work";
  /** Assessment, run or deliverable id that proves it. */
  evidence: string;
  at: string;
}

export type GradeResult =
  | { grade: null; reason: string; missing: Criterion[] }
  | { grade: Grade; reason: string; capped?: string };

/** Valid assessments for one agent: independent, evidenced, and work-only criteria from real work. */
export function usable(agentId: string, all: readonly Assessment[]): Assessment[] {
  return all.filter(
    (a) => a.agentId === agentId && a.grader !== agentId && a.evidence.trim().length > 0 && (!WORK_ONLY.has(a.criterion) || a.basis === "work"),
  );
}

/**
 * The grade the evidence supports. Each criterion counts at its latest usable score; the grade is the
 * weakest criterion (a professional is only as reliable as their weakest area), capped by role:
 * P4 needs a function lead, P5 an Executive Command lead.
 */
export function gradeOf(agentId: string, all: readonly Assessment[], role: { leadsFunction: boolean; executive: boolean }): GradeResult {
  const latest = new Map<Criterion, Assessment>();
  for (const a of usable(agentId, all).sort((x, y) => x.at.localeCompare(y.at))) latest.set(a.criterion, a);
  const missing = CRITERIA.filter((c) => !latest.has(c));
  if (missing.length) return { grade: null, reason: `Not assessed: ${missing.length} of ${CRITERIA.length} criteria have no independent, evidenced assessment.`, missing };
  const floor = Math.min(...CRITERIA.map((c) => latest.get(c)!.score));
  if (floor < 1) return { grade: null, reason: "Assessed, but at least one criterion is not yet shown.", missing: CRITERIA.filter((c) => latest.get(c)!.score < 1) };
  // 1 -> P1, 2 -> P2, 3 -> P3 (P4 when collaboration and decisions lead), all 4s -> P5 before role caps.
  let level: number = floor === 4 ? 5 : floor;
  if (floor === 3 && Math.min(latest.get("collaboration")!.score, latest.get("decision_quality")!.score) >= 4) level = 4;
  let capped: string | undefined;
  if (level >= 5 && !role.executive) {
    level = 4;
    capped = "P5 needs an Executive Command lead role.";
  }
  if (level >= 4 && !role.leadsFunction) {
    level = 3;
    capped = "P4 and above need a function lead role.";
  }
  const grade = `P${level}` as Grade;
  return { grade, reason: `${GRADE_INFO[grade].name}: weakest criterion scores ${floor} of 4.`, ...(capped ? { capped } : {}) };
}
