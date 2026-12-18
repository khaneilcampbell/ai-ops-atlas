import { ACADEMY } from "../academy/registry";
import { STAFF_INDEX } from "../organization/staffIndex.data";

// Role exams for the certification pilot (brief §6). Each exam is built from the agent's real
// contract in the catalog (title, KPIs, never-dos), not one generic test. An exam is "ready" only
// when every section is covered by Academy scenarios with rules-graded answers; otherwise it is a
// blueprint and nothing can be certified against it.

export const EXAM_SECTIONS = [
  "fundamentals",
  "domain_knowledge",
  "scenario_problem_solving",
  "evidence_interpretation",
  "tool_selection",
  "structured_decisions",
  "risk_identification",
  "policy_compliance",
  "mission_planning",
  "output_quality",
  "escalation_judgment",
] as const;
export type ExamSection = (typeof EXAM_SECTIONS)[number];

export interface ExamBlueprint {
  id: string;
  version: string;
  agentId: string;
  /** What the exam evaluates, from the brief, checked against the agent's catalog contract. */
  focus: string[];
  /** Academy competencies whose scenarios make up the exam. */
  competencies: string[];
  /** Model allowance per scenario, for the efficiency dimension. */
  budgetPerScenarioUsd: number;
  status: "ready" | "blueprint";
  /** What is missing before the exam can certify. */
  missing: string[];
}

const blueprint = (agentId: string, id: string, focus: string[], competencies: string[] = []): ExamBlueprint => {
  const scenarios = competencies.reduce((n, c) => n + (ACADEMY.scenarios.get(c)?.length ?? 0), 0);
  const missing: string[] = [];
  if (!competencies.length) missing.push("Academy competencies and graded scenarios for this role (Claude-drafted, Khaneil reviews)");
  else if (scenarios < 10) missing.push(`${scenarios} scenarios; 10 needed`);
  missing.push("Tool-selection and mission-planning scenarios (the Academy answer format has no tool field yet)");
  return { id, version: "0.1.0", agentId, focus, competencies, budgetPerScenarioUsd: 0.05, status: missing.length ? "blueprint" : "ready", missing };
};

/** Pilot group (brief §6), roles verified against the catalog on 2026-12-18. */
export const PILOT_EXAMS: readonly ExamBlueprint[] = [
  blueprint("benjaire-ops-monitor", "exam-business-performance", ["Business analysis", "Operational decisions", "KPI interpretation", "Commercial recommendations", "Escalation judgment"], ACADEMY.enrollments.find((e) => e.agent === "benjaire-ops-monitor")?.competencies.map((c) => c.id) ?? []),
  blueprint("soc-detection-lead", "exam-security-operations", ["Security event interpretation", "Incident classification", "False-positive handling", "Evidence quality", "Safe remediation recommendations"]),
  blueprint("documentation-lead", "exam-knowledge-engineering", ["Factual accuracy", "Source attribution", "Document organization", "Technical clarity", "Confidentiality"]),
  blueprint("atlas-release-manager", "exam-engineering-release", ["Release planning", "Deployment risk", "Regression identification", "Rollback strategy", "Engineering governance"]),
  blueprint("career-studio-lead", "exam-career-strategy", ["Job market analysis", "Competency mapping", "Development recommendations", "Factual grounding"]),
];

/** The agent's catalog role, for showing the exam beside it. */
export const examRole = (e: ExamBlueprint) => STAFF_INDEX[e.agentId];
