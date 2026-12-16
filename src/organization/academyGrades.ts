import type { AssessmentEvidence } from "../academy/maturity";
import { ACADEMY, scenariosOf } from "../academy/registry";
import type { AcademyRegistry } from "../academy/types";
import type { Assessment, Criterion } from "./grades";

// Turns Academy evidence (GET academy/agents/<id>/evidence, atlas.academy_assessments) into grade
// assessments. Only what a graded practice scenario can honestly show is credited:
//   - domain_knowledge and practical_competency, at the scenario's level (Foundational 1 .. Specialist 4),
//     for a scenario the rules grader passed and Khaneil didn't reject (evidenceOf already folds that in).
// Everything else (reasoning, evidence accuracy, decisions, efficiency, security, and the work-only
// criteria) needs its own graders or verified mission work, so it stays missing and the agent stays
// "Not assessed". A failed scenario credits nothing; it is never a score of 0 that blocks later passes.

export const SCENARIO_CRITERIA: readonly Criterion[] = ["domain_knowledge", "practical_competency"];

export function assessmentsFromAcademy(evidence: readonly AssessmentEvidence[], reg: AcademyRegistry = ACADEMY): Assessment[] {
  const out: Assessment[] = [];
  for (const e of evidence) {
    if (!e.pass || e.grader === e.agentId) continue;
    const level = scenariosOf(e.competencyId, reg).find((s) => s.id === e.scenarioId)?.level;
    if (!level) continue; // scenario retired or renamed: no level to credit
    for (const criterion of SCENARIO_CRITERIA) {
      out.push({ agentId: e.agentId, criterion, score: level, grader: e.grader, basis: "scenario", evidence: `academy:${e.scenarioId}@${e.competencyVersion}`, at: e.at });
    }
  }
  return out;
}
