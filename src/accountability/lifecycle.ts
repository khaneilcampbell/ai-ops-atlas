// Agent Accountability, Phase 2 (docs/accountability/README.md, Khaneil's directive of 2026-12-17).
//
// The verified outcome lifecycle of one assignment:
//   ASSIGNED -> ACCEPTED -> IN_PROGRESS -> DELIVERABLE_SUBMITTED -> UNDER_REVIEW -> VERIFIED
//            -> OUTCOME_MEASURED -> CLOSED
// plus BLOCKED, CHANGES_REQUIRED, REJECTED, AWAITING_APPROVAL, VERIFICATION_FAILED, CANCELLED, SUPERSEDED.
//
// No second state column: the stage is DERIVED from the records that already exist (mission_tasks.state,
// the deliverable versions, the independent reviews of 0022 and the outcome rows). That way a view can
// never disagree with the engine, and nothing is copied. The explicit transition table below is what
// the review engine asks before it records a review verdict, so a screen or a callback can't skip a step.
// Pure: no database, no clock.

export const STAGES = [
  "ASSIGNED",
  "ACCEPTED",
  "IN_PROGRESS",
  "DELIVERABLE_SUBMITTED",
  "UNDER_REVIEW",
  "VERIFIED",
  "OUTCOME_MEASURED",
  "CLOSED",
  "BLOCKED",
  "CHANGES_REQUIRED",
  "REJECTED",
  "AWAITING_APPROVAL",
  "VERIFICATION_FAILED",
  "CANCELLED",
  "SUPERSEDED",
] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABEL: Record<Stage, string> = {
  ASSIGNED: "Assigned",
  ACCEPTED: "Accepted",
  IN_PROGRESS: "In progress",
  DELIVERABLE_SUBMITTED: "Deliverable submitted",
  UNDER_REVIEW: "Under review",
  VERIFIED: "Verified",
  OUTCOME_MEASURED: "Outcome measured",
  CLOSED: "Closed",
  BLOCKED: "Blocked",
  CHANGES_REQUIRED: "Changes required",
  REJECTED: "Rejected",
  AWAITING_APPROVAL: "Awaiting approval",
  VERIFICATION_FAILED: "Verification failed",
  CANCELLED: "Cancelled",
  SUPERSEDED: "Superseded",
};

const NEXT: Record<Stage, readonly Stage[]> = {
  ASSIGNED: ["ACCEPTED", "BLOCKED", "AWAITING_APPROVAL", "CANCELLED"],
  ACCEPTED: ["IN_PROGRESS", "BLOCKED", "CANCELLED"],
  IN_PROGRESS: ["DELIVERABLE_SUBMITTED", "BLOCKED", "CANCELLED"],
  DELIVERABLE_SUBMITTED: ["UNDER_REVIEW", "SUPERSEDED", "CANCELLED"],
  UNDER_REVIEW: ["VERIFIED", "CHANGES_REQUIRED", "REJECTED", "VERIFICATION_FAILED", "AWAITING_APPROVAL", "SUPERSEDED"],
  // A verified deliverable is not an outcome: it waits for a measurement, or closes with "no outcome expected".
  VERIFIED: ["OUTCOME_MEASURED", "CLOSED", "SUPERSEDED"],
  OUTCOME_MEASURED: ["CLOSED"],
  CLOSED: [],
  BLOCKED: ["ASSIGNED", "ACCEPTED", "IN_PROGRESS", "CANCELLED"],
  // Remediation: the owner submits a new version (the old version and its reviews stay).
  CHANGES_REQUIRED: ["IN_PROGRESS", "DELIVERABLE_SUBMITTED", "CANCELLED"],
  REJECTED: ["CLOSED", "IN_PROGRESS"],
  AWAITING_APPROVAL: ["UNDER_REVIEW", "IN_PROGRESS", "VERIFIED", "REJECTED", "CANCELLED"],
  VERIFICATION_FAILED: ["IN_PROGRESS", "DELIVERABLE_SUBMITTED", "CANCELLED"],
  CANCELLED: [],
  SUPERSEDED: [],
};

export const canMove = (from: Stage, to: Stage): boolean => NEXT[from].includes(to);
export const isTerminal = (s: Stage): boolean => NEXT[s].length === 0;

/** Review verdicts recorded in atlas.deliverable_reviews (0022). */
export const VERDICTS = ["assigned", "passed", "changes_required", "rejected", "verification_failed", "escalated"] as const;
export type Verdict = (typeof VERDICTS)[number];

export interface TaskFacts {
  /** atlas.mission_tasks.state */
  state: string;
  /** Set once the agent's acknowledgment arrived (department_handoffs task_acknowledgment). */
  acknowledged: boolean;
}
export interface DeliverableFacts {
  key: string;
  version: number;
  createdBy: string;
  dryRun: boolean;
}
export interface ReviewFacts {
  deliverableKey: string;
  version: number;
  reviewer: string;
  verdict: Verdict;
  /** Deterministic and independent: counts toward VERIFIED. AI-only and self reviews never do. */
  counts: boolean;
}

/**
 * The stage of one deliverable version, from its reviews. VERIFIED needs every required reviewer to have
 * passed it with a counting review; one rejection wins over any pass; a newer version supersedes it.
 */
export function deliverableStage(
  d: DeliverableFacts,
  reviews: readonly ReviewFacts[],
  requiredReviewers: readonly string[],
  latestVersion: number,
  outcomeMeasured: boolean,
): Stage {
  if (d.version < latestVersion) return "SUPERSEDED";
  const mine = reviews.filter((r) => r.deliverableKey === d.key && r.version === d.version);
  // The latest verdict per reviewer wins (a reviewer can pass after asking for changes on the same version? no: changes need a new version).
  const byReviewer = new Map<string, ReviewFacts>();
  for (const r of mine) byReviewer.set(r.reviewer, r);
  const verdicts = [...byReviewer.values()];
  if (verdicts.some((r) => r.verdict === "rejected")) return "REJECTED";
  if (verdicts.some((r) => r.verdict === "verification_failed")) return "VERIFICATION_FAILED";
  if (verdicts.some((r) => r.verdict === "changes_required")) return "CHANGES_REQUIRED";
  if (verdicts.some((r) => r.verdict === "escalated")) return "AWAITING_APPROVAL";
  if (d.dryRun) return "DELIVERABLE_SUBMITTED"; // a simulation is never reviewed into verified work
  const passed = new Set(verdicts.filter((r) => r.verdict === "passed" && r.counts && r.reviewer !== d.createdBy).map((r) => r.reviewer));
  if (requiredReviewers.length && requiredReviewers.every((r) => passed.has(r))) return outcomeMeasured ? "OUTCOME_MEASURED" : "VERIFIED";
  return verdicts.length ? "UNDER_REVIEW" : "DELIVERABLE_SUBMITTED";
}

/** The stage of an assignment before it has a deliverable, from the mission task alone. */
export function taskStage(t: TaskFacts): Stage {
  switch (t.state) {
    case "pending":
    case "ready":
    case "dispatching":
      return t.acknowledged ? "ACCEPTED" : "ASSIGNED";
    case "running":
      return "IN_PROGRESS";
    case "awaiting_approval":
      return "AWAITING_APPROVAL";
    case "blocked":
    case "failed":
      return "BLOCKED";
    case "cancelled":
    case "skipped":
      return "CANCELLED";
    // A completed task only says the workflow finished. It is submitted work, not verified work.
    case "completed":
      return "DELIVERABLE_SUBMITTED";
    default:
      return "ASSIGNED";
  }
}

/**
 * Whether `actor` may record `verdict` on a deliverable by `author`. Separation of duties: nobody reviews
 * their own work, a review only passes with evidence, and only the owner settles an escalation.
 */
export function mayReview(actor: string, author: string, verdict: Verdict, evidenceCount: number, assigned: readonly string[]): { ok: true } | { ok: false; reason: string } {
  if (actor === author) return { ok: false, reason: "An agent can't review its own work." };
  if (verdict === "assigned") return { ok: false, reason: "Assignments are made by the routing rules, not by a reviewer." };
  if (actor !== "owner" && !assigned.includes(actor)) return { ok: false, reason: `${actor} isn't an assigned reviewer of this deliverable.` };
  if (verdict === "passed" && evidenceCount < 1) return { ok: false, reason: "A pass needs at least one piece of evidence the reviewer checked." };
  return { ok: true };
}
