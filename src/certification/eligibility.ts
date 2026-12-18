import type { Certification } from "./certify";

// Evidence-based autonomy eligibility (brief §8). Answers one question: has this agent shown enough,
// in the exam and in verified production work, for Khaneil to consider one more autonomy level?
// It never grants anything: there is no write here, the answer has no grant field, and it can only
// ever point one level up. Grants change only in src/intelligence/capabilities.ts, on purpose,
// through Atlas's approval policy. Sensitive actions stay with Khaneil at every level.

const DAY = 86_400_000;

export const THRESHOLDS = {
  /** Lowest certificate grade that counts. */
  minGrade: ["A+", "A", "B"] as readonly string[],
  /** Verified production deliverables needed (simulated exams don't count here). */
  minVerified: 5,
  /** Independently verified share of reviewed production work. */
  minVerifiedRate: 0.8,
  /** Failed share of finished mission tasks over the window. */
  maxFailureRate: 0.2,
  /** Independent reviews of the agent's work. */
  minIndependentReviews: 2,
  /** A regression run must have passed within this many days. */
  regressionFreshDays: 30,
  /** Window for failures and policy violations. */
  windowDays: 30,
} as const;

/** Never automatic, at any level (CLAUDE.md, ARCHITECTURE.md §4.6). */
export const ALWAYS_NEEDS_KHANEIL = ["Sensitive or outside communications", "Financial transactions", "Destructive operations", "Account changes", "Production deployments"] as const;

export interface ProductionRecord {
  verifiedDeliverables: number;
  reviewedDeliverables: number;
  tasksFinished: number;
  tasksFailed: number;
  independentReviews: number;
  policyViolations: number;
  /** Highest operational risk of the work the next level would open. */
  risk: "low" | "medium" | "high";
}

export interface Eligibility {
  agentId: string;
  currentLevel: number | null;
  /** The only level this can point to: one above the current one. */
  consideredLevel: number | null;
  eligible: boolean;
  blockers: string[];
  evidence: string[];
  /** Always true: eligibility starts a review, it never changes authority. */
  needsKhaneilApproval: true;
  alwaysNeedsKhaneil: readonly string[];
}

export function autonomyEligibility(
  agentId: string,
  currentLevel: number | null,
  cert: Certification | null,
  prod: ProductionRecord,
  lastRegressionPassAt: string | null,
  now: number,
): Eligibility {
  const blockers: string[] = [];
  const evidence: string[] = [];
  if (currentLevel === null) blockers.push("No autonomy level on record");
  if (!cert) blockers.push("No certification");
  else if (cert.status !== "certified") blockers.push(`Certification is ${cert.status.replace("_", " ")}`);
  else if (!THRESHOLDS.minGrade.includes(cert.grade ?? "")) blockers.push(`Certification grade ${cert.grade} is below B`);
  else evidence.push(`Certified ${cert.grade} (${cert.total}/100, ${cert.basis} exam, ${cert.examId}@${cert.examVersion})`);

  if (prod.verifiedDeliverables < THRESHOLDS.minVerified) blockers.push(`${prod.verifiedDeliverables} verified production deliverables; ${THRESHOLDS.minVerified} needed`);
  const rate = prod.reviewedDeliverables ? prod.verifiedDeliverables / prod.reviewedDeliverables : 0;
  if (prod.reviewedDeliverables && rate < THRESHOLDS.minVerifiedRate) blockers.push(`Verified success ${Math.round(rate * 100)}% is below ${THRESHOLDS.minVerifiedRate * 100}%`);
  else if (prod.reviewedDeliverables) evidence.push(`Verified success ${Math.round(rate * 100)}% of ${prod.reviewedDeliverables} reviewed`);
  const fail = prod.tasksFinished ? prod.tasksFailed / prod.tasksFinished : 0;
  if (fail > THRESHOLDS.maxFailureRate) blockers.push(`Failure rate ${Math.round(fail * 100)}% over ${THRESHOLDS.windowDays} days`);
  if (prod.independentReviews < THRESHOLDS.minIndependentReviews) blockers.push(`${prod.independentReviews} independent reviews; ${THRESHOLDS.minIndependentReviews} needed`);
  if (prod.policyViolations > 0) blockers.push(`${prod.policyViolations} policy violation(s) in ${THRESHOLDS.windowDays} days`);
  if (prod.risk === "high") blockers.push("The next level opens high-risk work; Khaneil decides it case by case");
  if (!lastRegressionPassAt || now - Date.parse(lastRegressionPassAt) > THRESHOLDS.regressionFreshDays * DAY) blockers.push(`No passing regression run in ${THRESHOLDS.regressionFreshDays} days`);
  else evidence.push(`Regression passed ${lastRegressionPassAt}`);

  return {
    agentId,
    currentLevel,
    consideredLevel: currentLevel === null ? null : currentLevel + 1,
    eligible: blockers.length === 0,
    blockers,
    evidence,
    needsKhaneilApproval: true,
    alwaysNeedsKhaneil: ALWAYS_NEEDS_KHANEIL,
  };
}
