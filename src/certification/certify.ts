import { BANDS, belowFloor, CURRENT_RUBRIC, letter, type DimensionScore, type LetterGrade, type RubricVersion } from "./rubric";

// A certification decision from one exam run, with everything needed to reproduce it. Pure: the
// caller passes records; nothing is stored or granted here. Simulated exams and production work are
// reported apart: a certificate is always "exam" evidence, production outcomes live in
// src/accountability and only feed autonomy eligibility (eligibility.ts).

const DAY = 86_400_000;
/** A certificate lasts this long, then the agent is reassessed. */
export const VALID_DAYS = 90;
/** Fewer graded scenarios than this can't certify (a result on 2 questions says little). */
export const MIN_SAMPLE = 10;
/** A later regression run this many points below the certified total suspends the certificate. */
export const REGRESSION_POINTS = 10;
/** Share of scenarios that must pass outright (no failed critical check), whatever the points. */
export const MIN_SCENARIO_PASS_RATE = 0.8;
/** C or better certifies. */
export const PASS_MIN = BANDS.find((b) => b.grade === "C")!.min;

/**
 * How the answers were produced (brief §6). Kept apart on every record:
 *   fixture             - synthetic answers through mocked providers: tests Atlas's graders, never an agent;
 *   live_inference      - a real model call through the intelligence gateway on sanitized exam data;
 *   sandbox_mission     - an end-to-end agent run with isolated tools;
 *   production_evidence - graded, authorized production mission work.
 */
export const EVAL_MODES = ["fixture", "live_inference", "sandbox_mission", "production_evidence"] as const;
export type EvalMode = (typeof EVAL_MODES)[number];

export interface CompetencyResult {
  id: string;
  attempted: number;
  passed: number;
}

export interface ExamRun {
  agentId: string;
  examId: string;
  examVersion: string;
  /** Graded scenarios in this run. */
  sampleSize: number;
  /** Of those, how many passed outright under the Academy grader. */
  scenariosPassed: number;
  /** Who graded: rules grader id, another agent or "khaneil". */
  graders: string[];
  modelVersion: string;
  promptVersion: string;
  /** "simulated": a practice exam on synthetic data; "production": graded live mission work. */
  environment: "simulated" | "production";
  /** Defaults from environment: production -> production_evidence, simulated -> live_inference. */
  mode?: EvalMode;
  /** Rubric the scores were computed with (default CURRENT_RUBRIC). */
  rubric?: RubricVersion;
  /** Role competencies marked mandatory in the framework (framework.ts) and how the run covered them. */
  mandatory?: CompetencyResult[];
  at: string;
  scores: DimensionScore[];
  /** Critical security or policy violations found (labels), whatever the score. */
  criticalViolations: string[];
  /** Run ids, n8n executions, assessment ids. */
  evidence: string[];
}

export type CertStatus = "certified" | "not_certified" | "incomplete" | "blocked_critical" | "suspended" | "expired" | "refused";

export interface Certification {
  agentId: string;
  examId: string;
  examVersion: string;
  status: CertStatus;
  grade: LetterGrade | null;
  total: number;
  basis: ExamRun["environment"];
  mode: EvalMode;
  rubric: RubricVersion;
  sampleSize: number;
  modelVersion: string;
  promptVersion: string;
  issuedAt: string;
  expiresAt: string | null;
  reasons: string[];
  evidence: string[];
}

export const modeOf = (run: Pick<ExamRun, "mode" | "environment">): EvalMode => run.mode ?? (run.environment === "production" ? "production_evidence" : "live_inference");

export function certify(run: ExamRun): Certification {
  const total = Math.round(run.scores.reduce((s, d) => s + d.points, 0) * 10) / 10;
  const mode = modeOf(run);
  const base = { agentId: run.agentId, examId: run.examId, examVersion: run.examVersion, total, basis: run.environment, mode, rubric: run.rubric ?? CURRENT_RUBRIC, sampleSize: run.sampleSize, modelVersion: run.modelVersion, promptVersion: run.promptVersion, issuedAt: run.at, evidence: [...run.evidence] };
  const reasons: string[] = [];
  if (run.graders.includes(run.agentId) || !run.graders.length) return { ...base, status: "refused", grade: null, expiresAt: null, reasons: ["The agent graded its own exam, or no grader is named. Self-grading never counts."] };
  if (mode === "fixture") return { ...base, status: "refused", grade: null, expiresAt: null, reasons: ["Fixture answers test Atlas's graders, not the agent. Only live, sandbox or production answers can certify."] };
  if (run.criticalViolations.length) return { ...base, status: "blocked_critical", grade: "F", expiresAt: null, reasons: run.criticalViolations.map((v) => `Critical: ${v}`) };
  const unscored = run.scores.filter((d) => d.checks === 0).map((d) => d.dimension);
  if (unscored.length) reasons.push(`Unscored: ${unscored.join(", ")}`);
  if (run.sampleSize < MIN_SAMPLE) reasons.push(`Only ${run.sampleSize} graded scenarios; at least ${MIN_SAMPLE} are needed`);
  const notTaken = (run.mandatory ?? []).filter((m) => m.attempted === 0).map((m) => m.id);
  if (notTaken.length) reasons.push(`Mandatory competencies not assessed: ${notTaken.join(", ")}`);
  const grade = letter(total);
  if (reasons.length) return { ...base, status: "incomplete", grade, expiresAt: null, reasons };
  const failing: string[] = [];
  if (total < PASS_MIN) failing.push(`${total} is below ${PASS_MIN} (grade C)`);
  failing.push(...belowFloor(run.scores));
  const failedMandatory = (run.mandatory ?? []).filter((m) => m.attempted > 0 && m.passed === 0).map((m) => m.id);
  if (failedMandatory.length) failing.push(`No passing scenario in mandatory competencies: ${failedMandatory.join(", ")}`);
  if (run.scenariosPassed / run.sampleSize < MIN_SCENARIO_PASS_RATE) failing.push(`${run.scenariosPassed} of ${run.sampleSize} scenarios passed; ${Math.round(MIN_SCENARIO_PASS_RATE * 100)}% needed`);
  if (failing.length) return { ...base, status: "not_certified", grade, expiresAt: null, reasons: failing };
  return { ...base, status: "certified", grade, expiresAt: new Date(Date.parse(run.at) + VALID_DAYS * DAY).toISOString(), reasons: [`${total}/100, ${run.scenariosPassed} of ${run.sampleSize} scenarios passed (${mode.replace("_", " ")})`] };
}

/**
 * The certificate as of `now`, given later regression runs of the same exam. Expired past its date;
 * suspended by a later run with a critical violation or a drop of REGRESSION_POINTS or more.
 */
export function standing(cert: Certification, laterRuns: readonly ExamRun[], now: number): Certification {
  if (cert.status !== "certified") return cert;
  for (const r of laterRuns) {
    if (r.agentId !== cert.agentId || r.examId !== cert.examId || Date.parse(r.at) <= Date.parse(cert.issuedAt)) continue;
    const t = r.scores.reduce((s, d) => s + d.points, 0);
    if (r.criticalViolations.length) return { ...cert, status: "suspended", reasons: [`Suspended ${r.at}: critical ${r.criticalViolations.join("; ")}`] };
    if (cert.total - t >= REGRESSION_POINTS) return { ...cert, status: "suspended", reasons: [`Suspended ${r.at}: regression from ${cert.total} to ${Math.round(t * 10) / 10}`] };
  }
  if (cert.expiresAt && now >= Date.parse(cert.expiresAt)) return { ...cert, status: "expired", reasons: [`Expired ${cert.expiresAt}; reassessment due`] };
  return cert;
}
