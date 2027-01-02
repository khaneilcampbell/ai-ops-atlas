import { checkResult, type ResultCheck } from "../intelligenceCore/resultCheck";
import { executionProviderOf } from "./adapters";
import { workKind } from "./departments";
import type { MissionResults } from "./results";
import type { MissionDetail, MissionState, MissionTaskState } from "./types";

// Mission Receipt (ATLAS-PRODUCT-001 Phase A, Khaneil 2026-12-22): one standard record of what a mission
// set out to do, who did what with which tool, what proves it, what went wrong and was recovered, what it
// cost, and what it changed. Derived on read from the records the engine already keeps (the mission and its
// tasks, deliverables, events, independent reviews of 0022 and the measured results). Nothing is stored or
// copied, so a receipt can never disagree with the mission history it is drawn from.
//
// The outcome is Atlas's code reading those records. An agent saying it finished counts for nothing: a
// mission is "successful" only when Khaneil accepted it, every step finished, the existing result checks
// (resultCheck.ts) all pass and no independent review failed. Anything short of that says so, and why.
// Pure: no database, no clock.

export const RECEIPT_VERSION = 1;

// "cancelled" is a mission stopped before any step finished: nothing was attempted, so it is neither a success
// nor a failure, and a success rate leaves it out (receiptCountsTowardSuccess).
export type ReceiptOutcome = "successful" | "partial" | "failed" | "blocked" | "unverified" | "in_progress" | "cancelled";

export const RECEIPT_OUTCOME_LABEL: Record<ReceiptOutcome, string> = {
  successful: "Successful",
  partial: "Partially successful",
  failed: "Failed",
  blocked: "Blocked",
  unverified: "Unverified",
  in_progress: "Not finished yet",
  cancelled: "Cancelled before work began",
};

/** Whether a receipt belongs in a mission success rate: finished or stopped work, not open or never-started missions. */
export const receiptCountsTowardSuccess = (o: ReceiptOutcome): boolean => o !== "in_progress" && o !== "cancelled" && o !== "blocked";

/** One independent review verdict (atlas.deliverable_reviews), for the latest version of a deliverable. */
export interface ReceiptReview {
  deliverableKey: string;
  version: number;
  lens: string;
  reviewer: string;
  verdict: "assigned" | "passed" | "changes_required" | "rejected" | "verification_failed" | "escalated";
  method: string;
  at: string;
  /** What the reviewer found, in words (send-backs only). */
  findings?: string[];
}

export interface ReceiptAction {
  task: string;
  title: string;
  agentId: string;
  agentName: string;
  work: string;
  /** Where the step runs: n8n, the Oracle runtime, Atlas itself, Khaneil, or no verified path. */
  tool: "n8n" | "oracle" | "atlas" | "owner" | "unavailable";
  state: MissionTaskState;
  attempts: number;
  revisions: number;
  startedAt: string | null;
  finishedAt: string | null;
  costUsd: number;
  /** The run id the tool reported (an n8n execution id), the proof the step really ran. */
  executionId: string | null;
  deliverables: string[];
}

export interface ReceiptEvidence {
  deliverable: string;
  title: string;
  version: number;
  verified: boolean;
  dryRun: boolean;
  refs: { kind: string; ref: string; title?: string }[];
}

export interface ReceiptProblem {
  task: string;
  title: string;
  state: MissionTaskState;
  attempts: number;
  error: string | null;
  blockedReason: string | null;
}

export interface MissionReceipt {
  version: typeof RECEIPT_VERSION;
  missionId: string;
  code: string;
  title: string;
  mode: MissionDetail["mission"]["mode"];
  state: MissionState;
  outcome: ReceiptOutcome;
  outcomeLabel: string;
  /** Plain reasons for the outcome; always at least one. */
  reasons: string[];
  objective: { text: string; desiredOutcome: string | null; goalCode: string | null; deadline: string | null; constraints: string[] };
  /** Agents with at least one step (approval gates and Khaneil left out). */
  agents: { id: string; name: string; steps: number }[];
  actions: ReceiptAction[];
  /** Distinct tools that steps ran on. */
  tools: ReceiptAction["tool"][];
  timeline: { createdAt: string; firstStepAt: string | null; lastStepAt: string | null; completedAt: string | null };
  evidence: ReceiptEvidence[];
  verification: {
    /** The existing result checks (resultCheck.ts), unchanged. */
    checks: ResultCheck[];
    reviews: { passed: number; failed: number; waiting: number; latest: ReceiptReview[] };
    acceptedByOwner: boolean;
  };
  problems: ReceiptProblem[];
  /** Retries, resumes and other recoveries recorded in the mission history. */
  recoveries: { at: string; actor: string; detail: string }[];
  resources: {
    budgetUsd: number;
    spentUsd: number;
    /** Sum of what the steps reported, from the usage events; null when no step reported it. */
    modelCalls: number | null;
    inputTokens: number | null;
    outputTokens: number | null;
    attempts: number;
  };
  /** Goal against measured sales (results.ts); null when nothing is measured. Never estimated here. */
  impact: { measured: boolean; summary: string; results: MissionResults | null };
}

const FAILED_VERDICTS = new Set(["changes_required", "rejected", "verification_failed"]);

function toolOf(work: string, agentId: string, kind: string): ReceiptAction["tool"] {
  if (agentId === "owner" || kind === "approval_gate") return "owner";
  if (workKind(work)?.local) return "atlas";
  return executionProviderOf(work);
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

function usageTotals(events: MissionDetail["events"]) {
  const sums = { modelCalls: null as number | null, inputTokens: null as number | null, outputTokens: null as number | null };
  for (const e of events) {
    if (e.kind !== "task.usage" || !e.detail) continue;
    let u: Record<string, unknown>;
    try {
      u = JSON.parse(e.detail) as Record<string, unknown>;
    } catch {
      continue;
    }
    for (const [k, src] of [["modelCalls", "model_calls"], ["inputTokens", "input_tokens"], ["outputTokens", "output_tokens"]] as const) {
      const n = num(u[src]);
      if (n !== null) sums[k] = (sums[k] ?? 0) + n;
    }
  }
  return sums;
}

function isRecovery(e: MissionDetail["events"][number]): boolean {
  if (e.kind === "task.recovered" || e.kind === "owner.resumed" || e.kind === "owner.closed_partial") return true;
  // Khaneil's Retry ("Retried ...") and the engine's own retry after a failed or timed-out attempt
  // ("Failed; retrying (attempt 1 of 3)"), which the receipt used to leave out (ATLAS-FACTORY-006).
  return e.kind === "task.state" && /^(Retried\b|(Failed|Timed out); retrying\b)/.test(e.detail ?? "");
}

/** The latest verdict of each reviewer and lens, on the latest version of each deliverable. */
function latestReviews(reviews: readonly ReceiptReview[], latestVersion: Map<string, number>): ReceiptReview[] {
  const byKey = new Map<string, ReceiptReview>();
  for (const r of [...reviews].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))) {
    if (latestVersion.get(r.deliverableKey) !== r.version) continue;
    byKey.set(`${r.deliverableKey}|${r.lens}|${r.reviewer}`, r);
  }
  return [...byKey.values()];
}

const BLOCKED_STATES = new Set<MissionState>(["BLOCKED", "AWAITING_APPROVAL", "PAUSED"]);
const OPEN_STATES = new Set<MissionState>(["DRAFT", "PLANNING", "APPROVED", "RUNNING"]);

export function missionReceipt(d: MissionDetail, reviews: readonly ReceiptReview[] = []): MissionReceipt {
  const m = d.mission;
  const result = checkResult(d);
  const steps = m.tasks.filter((t) => t.kind !== "approval_gate");
  const actions: ReceiptAction[] = steps.map((t) => ({
    task: t.key,
    title: t.title,
    agentId: t.agentId,
    agentName: t.agentName,
    work: t.work,
    tool: toolOf(t.work, t.agentId, t.kind),
    state: t.state,
    attempts: t.attempts,
    revisions: t.revisions,
    startedAt: t.startedAt,
    finishedAt: t.finishedAt,
    costUsd: t.costUsd,
    executionId: t.externalExecutionId,
    deliverables: t.deliverables,
  }));
  const agents = new Map<string, { id: string; name: string; steps: number }>();
  for (const a of actions) {
    if (a.agentId === "owner") continue;
    const x = agents.get(a.agentId) ?? { id: a.agentId, name: a.agentName, steps: 0 };
    x.steps++;
    agents.set(a.agentId, x);
  }
  const started = actions.map((a) => a.startedAt).filter((x): x is string => !!x).sort();
  const finished = actions.map((a) => a.finishedAt).filter((x): x is string => !!x).sort();

  const latestVersion = new Map(d.deliverables.map((x) => [x.key, x.version]));
  const latest = latestReviews(reviews, latestVersion);
  const reviewCounts = {
    passed: latest.filter((r) => r.verdict === "passed").length,
    failed: latest.filter((r) => FAILED_VERDICTS.has(r.verdict)).length,
    waiting: latest.filter((r) => r.verdict === "assigned" || r.verdict === "escalated").length,
  };
  const acceptedByOwner = m.state === "COMPLETED";
  const problems: ReceiptProblem[] = steps
    .filter((t) => t.error || t.blockedReason || ["failed", "blocked", "cancelled"].includes(t.state))
    .map((t) => ({ task: t.key, title: t.title, state: t.state, attempts: t.attempts, error: t.error, blockedReason: t.blockedReason }));

  const done = steps.filter((t) => t.state === "completed" || t.state === "skipped").length;
  const failedChecks = result.checks.filter((c) => !c.ok);
  const reasons: string[] = [];
  let outcome: ReceiptOutcome;
  if (m.state === "FAILED") {
    outcome = "failed";
    reasons.push(`Mission failed${m.stateReason ? `: ${m.stateReason}` : "."}`);
  } else if (m.state === "CANCELLED" && done === 0) {
    outcome = "cancelled";
    reasons.push(`Cancelled before any step finished${m.stateReason ? `: ${m.stateReason}` : "."}`);
  } else if (BLOCKED_STATES.has(m.state)) {
    outcome = "blocked";
    reasons.push(m.state === "AWAITING_APPROVAL" ? "Waiting for Khaneil's approval." : m.state === "PAUSED" ? "Paused." : `Blocked${m.stateReason ? `: ${m.stateReason}` : "."}`);
    for (const p of problems) reasons.push(`${p.title}: ${p.blockedReason ?? p.error ?? p.state}.`);
  } else if (OPEN_STATES.has(m.state)) {
    outcome = "in_progress";
    reasons.push(`${done} of ${steps.length} steps done.`);
  } else {
    // REVIEW, COMPLETED, or CANCELLED after some work finished.
    // "Every step finished" decides partial against successful; the other checks decide whether anything is proven.
    const evidenceFailed = failedChecks.filter((c) => c.label !== "Every step finished");
    const verified = m.mode === "live" && evidenceFailed.length === 0 && reviewCounts.failed === 0;
    const someStepsShort = steps.some((t) => t.state !== "completed" && t.state !== "skipped");
    if (m.mode === "dry_run") reasons.push("Dry run: nothing real happened, so nothing is verified.");
    for (const c of failedChecks) reasons.push(`${c.label}: ${c.detail}`);
    // The rules check (atlas-rules) runs on every live deliverable as it is filed; people and agents review on top.
    const ruleFails = latest.filter((r) => r.reviewer === "atlas-rules" && FAILED_VERDICTS.has(r.verdict)).length;
    const reviewFails = reviewCounts.failed - ruleFails;
    if (ruleFails) reasons.push(`${ruleFails} deliverable${ruleFails === 1 ? "" : "s"} failed Atlas's rules check.`);
    if (reviewFails) reasons.push(`${reviewFails} independent review${reviewFails === 1 ? "" : "s"} sent work back.`);
    if (m.state === "REVIEW") reasons.push("Waiting for Khaneil to accept the result.");
    if (m.state === "CANCELLED") reasons.push(`Cancelled after ${done} of ${steps.length} steps finished.`);
    if (m.partial) reasons.push("Closed as a partial completion.");
    if (!verified || !acceptedByOwner) outcome = "unverified";
    else if (m.partial || someStepsShort) outcome = "partial";
    else {
      outcome = "successful";
      reasons.push("Accepted by Khaneil; every step ran and every check passed.");
    }
    if (reviewCounts.waiting) reasons.push(`${reviewCounts.waiting} independent review${reviewCounts.waiting === 1 ? "" : "s"} still open.`);
  }

  const usage = usageTotals(d.events);
  const recoveries = d.events
    .filter(isRecovery)
    .map((e) => ({ at: e.at, actor: e.actor, detail: e.detail ?? e.kind }))
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const results = m.results ?? null;

  return {
    version: RECEIPT_VERSION,
    missionId: m.id,
    code: m.code,
    title: m.title,
    mode: m.mode,
    state: m.state,
    outcome,
    outcomeLabel: RECEIPT_OUTCOME_LABEL[outcome],
    reasons,
    objective: { text: m.objective, desiredOutcome: m.desiredOutcome, goalCode: m.goalCode ?? null, deadline: m.deadline, constraints: m.constraints },
    agents: [...agents.values()],
    actions,
    tools: [...new Set(actions.map((a) => a.tool))],
    timeline: { createdAt: m.createdAt, firstStepAt: started[0] ?? null, lastStepAt: finished[finished.length - 1] ?? null, completedAt: m.completedAt },
    evidence: d.deliverables.map((x) => ({ deliverable: x.key, title: x.title, version: x.version, verified: x.verified, dryRun: x.dryRun, refs: x.evidence })),
    verification: { checks: result.checks, reviews: { ...reviewCounts, latest }, acceptedByOwner },
    problems,
    recoveries,
    resources: {
      budgetUsd: m.budgetUsd,
      spentUsd: m.spentUsd,
      ...usage,
      attempts: steps.reduce((n, t) => n + t.attempts, 0),
    },
    impact: results
      ? { measured: true, summary: results.summary, results }
      : { measured: false, summary: m.mode === "dry_run" ? "Not measured: dry run." : "Not measured: no measurable result is recorded for this mission.", results: null },
  };
}
