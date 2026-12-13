// Pure: turns what the decision routes return into the Decision Center's Journey layout (design A,
// picked Dec 13): three plain answers on top, then each decision as six numbered steps. Every step
// reads stored states and checks only; nothing here guesses that work happened.

import type { PlannedAction } from "./proposal";
import type { ActionView, DecisionDetail, DecisionView } from "./types";

/** One plain line for a planned action. */
export function actionSummary(p: Pick<PlannedAction, "key" | "tool" | "operation"> & { params: Record<string, unknown> }): string {
  if (p.tool === "github" && p.operation === "open_draft_pr") {
    const repo = String(p.params.repo ?? "").split("/").pop();
    return `Open one draft PR on ${repo} adding ${String(p.params.path ?? "one page")}`;
  }
  return `${p.tool} · ${p.operation} (${p.key})`;
}

export type StepStatus = "done" | "now" | "todo" | "stopped" | "failed";

export interface JourneyStep {
  key: "proposal" | "review" | "call" | "action" | "check" | "outcome";
  title: string;
  status: StepStatus;
  detail: string;
}

export interface Answer {
  value: string;
  detail: string;
}

const APPROVED = new Set(["approved", "approved_with_conditions", "executing", "executed", "outcome_evaluation"]);
const RUNNING = new Set(["dispatching", "sent", "reported"]);
const SENT = new Set(["dispatching", "sent", "reported", "verified", "verification_failed"]);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const confirmed = (a: ActionView) => a.verifications.some((v) => v.level === "state_confirmed" && v.passed);
const accepted = (a: ActionView) => {
  const list = a.verifications.filter((v) => v.level === "accepted");
  return list[list.length - 1];
};

/** Actions of the decision's current version that weren't cancelled. */
export function liveActions(d: DecisionDetail): ActionView[] {
  return d.actions.filter((a) => a.state !== "cancelled" && a.idempotencyKey.startsWith(`${d.decision.code}:v${d.decision.version}:`));
}

export function decisionAnswers(list: DecisionView[], details: Record<string, DecisionDetail>, days: (iso: string) => number): { needs: Answer; running: Answer; checked: Answer } {
  const waiting = list.filter((d) => d.state === "awaiting_approval");
  const all = Object.values(details).flatMap(liveActions);
  const toSend = all.filter((a) => a.state === "authorized");
  const running = all.filter((a) => RUNNING.has(a.state));
  const sent = all.filter((a) => SENT.has(a.state));
  const ok = sent.filter(confirmed);
  const needsN = waiting.length + toSend.length;
  const first = waiting[0];
  return {
    needs: {
      value: needsN ? plural(needsN, waiting.length && !toSend.length ? "decision" : "item") : "Nothing",
      detail: first
        ? `${first.code}${first.expiresAt ? ` · expires in ${plural(Math.max(0, days(first.expiresAt)), "day")}` : ""}${toSend.length ? ` · ${plural(toSend.length, "action")} to send` : ""}`
        : toSend.length
          ? `${plural(toSend.length, "approved action")} to send`
          : "No decision is waiting for you",
    },
    running: { value: running.length ? plural(running.length, "action") : "Nothing", detail: running.length ? "Sent; waiting for the result" : "No action sent" },
    checked: { value: `${ok.length} of ${sent.length}`, detail: "Atlas reads GitHub itself" },
  };
}

export function decisionSteps(d: DecisionDetail, name: (agent: string) => string): JourneyStep[] {
  const x = d.decision;
  const s = x.state;
  const acts = liveActions(d);
  const passedBy = new Set(d.events.filter((e) => e.event === "review.passed" && e.proposal_version === x.version).map((e) => e.actor));
  const ended = s === "rejected" || s === "expired" || (s === "closed" && !d.events.some((e) => e.to_state === "approved" || e.to_state === "approved_with_conditions"));
  const approved = APPROVED.has(s) || (s === "closed" && !ended);
  const accepts = acts.map(accepted);

  const proposal: JourneyStep = {
    key: "proposal",
    title: "Proposal",
    status: s === "draft" || s === "revision_requested" ? "now" : "done",
    detail: s === "revision_requested" ? `Sent back for changes: ${x.stateReason ?? "see the history"}` : (x.problem ?? x.title),
  };
  const review: JourneyStep = {
    key: "review",
    title: "Review",
    status: s === "under_review" ? "now" : s === "draft" || s === "revision_requested" ? "todo" : "done",
    detail: !x.reviewers.length
      ? "No reviewer was named; it came straight to you."
      : x.reviewers.map((r) => `${name(r)} ${passedBy.has(r) ? `passed version ${x.version}` : "has not passed it yet"}`).join(" · ") + `. ${name(x.proposingAgent)} can't review their own proposal.`,
  };
  const call: JourneyStep = {
    key: "call",
    title: "Your call",
    status: s === "awaiting_approval" ? "now" : ended ? "stopped" : approved ? "done" : "todo",
    detail:
      s === "awaiting_approval"
        ? `Approving unlocks exactly ${plural(x.actionPlan.length, "action")} below. If the plan changes, your approval is cancelled.`
        : ended
          ? `${x.stateLabel}${x.stateReason ? `: ${x.stateReason}` : ""}`
          : approved
            ? `You approved version ${x.version}${x.conditions ? ` with conditions: ${x.conditions.note}` : ""}.`
            : x.deferredUntil
              ? "Deferred."
              : "Waits for review first.",
  };
  const anyFailed = acts.some((a) => a.state === "failed" || a.state === "blocked");
  const allSent = acts.length > 0 && acts.every((a) => SENT.has(a.state));
  const action: JourneyStep = {
    key: "action",
    title: "Action",
    status: !approved ? (ended ? "stopped" : "todo") : anyFailed ? "failed" : allSent ? "done" : "now",
    detail: x.actionPlan.map(actionSummary).join(" · ") + (anyFailed ? ` · ${acts.find((a) => a.error)?.error ?? "A send failed or is unclear; it is never resent."}` : allSent ? " · Sent once." : " · Sent once, when you press Send."),
  };
  const checkFailed = acts.some((a) => a.state === "verification_failed");
  const allOk = acts.length > 0 && acts.every(confirmed);
  const check: JourneyStep = {
    key: "check",
    title: "Checked on GitHub",
    status: checkFailed ? "failed" : allOk ? "done" : acts.some((a) => a.state === "reported") ? "now" : ended ? "stopped" : "todo",
    detail: checkFailed
      ? (acts.find((a) => a.state === "verification_failed")?.error ?? "The change isn't what you approved.")
      : allOk
        ? "Atlas read GitHub: exactly what you approved."
        : "Branch, draft, one file, content hash, and the site's checks.",
  };
  const outcome: JourneyStep = {
    key: "outcome",
    title: "Outcome",
    status: s === "closed" && approved && accepts.every(Boolean) ? "done" : s === "outcome_evaluation" ? "now" : ended ? "stopped" : "todo",
    detail:
      s === "outcome_evaluation"
        ? "Waiting for you to merge or close the pull request."
        : s === "closed" && approved
          ? accepts.every((v) => v?.passed)
            ? "Accepted: you merged it. The lesson stays marked unverified."
            : "Turned down: closed without your merge."
          : "Your merge counts as accepted. The lesson stays marked unverified.",
  };
  return [proposal, review, call, action, check, outcome];
}
