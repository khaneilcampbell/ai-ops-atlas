import { describe, expect, it } from "vitest";
import { sampleProposal } from "./fixtures";
import { actionSummary, decisionAnswers, decisionSteps } from "./journey";
import type { ProposalInput } from "./proposal";
import type { ActionView, DecisionDetail, DecisionView } from "./types";

const p = sampleProposal() as unknown as ProposalInput;
const decision = (over: Partial<DecisionView> = {}): DecisionView => ({
  id: "d1", code: "DEC-001", kind: "proposal", state: "awaiting_approval", stateLabel: "Awaiting approval", stateReason: null, title: p.title, area: "career",
  goalId: null, missionId: null, objective: p.objective, decisionOwner: "owner", proposingAgent: p.proposingAgent, reviewers: p.reviewers, problem: p.problem,
  recommendation: p.recommendation, confidence: "medium", reviewOn: null, alternatives: p.alternatives, evidence: p.evidence, assumptions: [], benefits: p.benefits, costs: p.costs, risks: p.risks,
  dependencies: [], actionPlan: p.actionPlan.map((a) => ({ ...a, targetSystem: "GitHub", expectedChange: "", verificationMethod: "", rollback: "" })), maxCostUsd: 0,
  successCriteria: p.successCriteria, verificationMethod: p.verificationMethod, approvalRequirements: null, reassessIf: [], conditions: null, approvalId: null, version: 1,
  expiresAt: "2026-12-18T12:00:00Z", deferredUntil: null, createdAt: null, updatedAt: null, ...over,
});
const action = (state: string, levels: [string, boolean][] = []): ActionView => ({
  id: "a1", key: "open-pr", agent: "site-builder", tool: "github", operation: "open_draft_pr", targetSystem: "GitHub", params: p.actionPlan[0].params, state, attempts: 0,
  idempotencyKey: "DEC-001:v1:open-pr", expectedChange: "", verificationMethod: "", rollback: null, result: null, error: state === "verification_failed" ? "Wrong page." : null, sentAt: null,
  verifications: levels.map(([level, passed]) => ({ action_id: "a1", level: level as ActionView["verifications"][number]["level"], passed, evidence_kind: "github_read", evidence: {}, checker: "x", note: null, checked_at: "2026-12-11T12:00:00Z" })),
});
const detail = (d: DecisionView, actions: ActionView[] = [], passed = true): DecisionDetail => ({
  decision: d,
  actions,
  events: passed ? [{ event: "review.passed", from_state: null, to_state: null, actor: d.reviewers[0], note: null, detail: {}, proposal_version: 1, created_at: null }] : [],
});
const statuses = (x: DecisionDetail) => decisionSteps(x, (id) => id).map((s) => s.status).join(" ");

describe("Decision Center journey", () => {
  it("waiting for Khaneil: step 3 is now, reviewer named", () => {
    const x = detail(decision());
    expect(statuses(x)).toBe("done done now todo todo todo");
    expect(decisionSteps(x, (id) => id.toUpperCase())[1].detail).toMatch(/passed version 1/);
    expect(decisionAnswers([x.decision], { d1: x }, () => 7).needs).toEqual({ value: "1 decision", detail: "DEC-001 · expires in 7 days" });
  });

  it("approved: the action is next and counts as something to send", () => {
    const x = detail(decision({ state: "approved", stateLabel: "Approved" }), [action("authorized")]);
    expect(statuses(x)).toBe("done done done now todo todo");
    expect(decisionAnswers([x.decision], { d1: x }, () => 7).needs.value).toBe("1 item");
  });

  it("reported then confirmed on GitHub, then accepted", () => {
    const sent = detail(decision({ state: "executing" }), [action("reported", [["attempted", true], ["reported_succeeded", true]])]);
    expect(statuses(sent)).toBe("done done done done now todo");
    expect(decisionAnswers([sent.decision], { d1: sent }, () => 1).running.value).toBe("1 action");
    const ok = detail(decision({ state: "outcome_evaluation" }), [action("verified", [["state_confirmed", true]])]);
    expect(statuses(ok)).toBe("done done done done done now");
    expect(decisionAnswers([ok.decision], { d1: ok }, () => 1).checked.value).toBe("1 of 1");
    const closed = { ...ok, decision: decision({ state: "closed" }), events: [...ok.events, { event: "x", from_state: "awaiting_approval", to_state: "approved", actor: "owner", note: null, detail: {}, proposal_version: 1, created_at: null }] };
    closed.actions = [action("verified", [["state_confirmed", true], ["accepted", true]])];
    expect(statuses(closed)).toBe("done done done done done done");
  });

  it("a failed GitHub check is shown, not hidden", () => {
    const x = detail(decision({ state: "executing" }), [action("verification_failed", [["state_confirmed", false]])]);
    expect(decisionSteps(x, (id) => id)[4]).toMatchObject({ status: "failed", detail: "Wrong page." });
  });

  it("rejected stops the later steps", () => {
    expect(statuses(detail(decision({ state: "rejected", stateLabel: "Rejected" })))).toBe("done done stopped stopped stopped stopped");
  });

  it("says the action in plain words", () => {
    expect(actionSummary(p.actionPlan[0])).toBe("Open one draft PR on khaneilcampbell.com adding case-studies/mission-engine.html");
  });
});
