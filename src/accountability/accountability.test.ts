import { describe, expect, it } from "vitest";
import { canMove, deliverableStage, mayReview, taskStage, type ReviewFacts } from "./lifecycle";
import { assignReviewers, reviewCycles, LIVE_REVIEW_GRANTS } from "./routing";
import { parseCosting, reconcileCosting, verify, type SubmittedDeliverable } from "./verification";
import { checkStandard, workClassOf, type AssignmentRecord } from "./standard";
import { checkMeasurement, shares, splitExecutions, type Measurement } from "./attribution";
import { scorePerformance, type AccountabilityFacts } from "./performance";
import { candidateLessons, isRepeat, recommendationFingerprint } from "./learning";
import { STAFF } from "../organization/staff";

// PRACTICE DATA only (the repository is public): the costing line has the same shape as Atlas's
// computed costing, with made-up products and the published Etsy fee schedule.
const COSTING = [
  "Computed by Atlas from the inputs below (code, not the model):",
  "Practice planner pack (Etsy): price $19.00, fees $3.00 a sale (Etsy transaction fee 6.5% [S1]; Etsy payment processing (US) 3% + $0.25 [S1]; Refund/chargeback allowance 5% [assumption]), delivery $0.00, net $16.00 a sale (84% margin). Start-up $0.20 (listing). Break-even 1 sale. 90 days [assumption]: conservative 1 sales, revenue $19.00, profit $15.80; baseline 3 sales, revenue $57.00, profit $47.78; optimistic 8 sales, revenue $152.00, profit $127.76.",
  "Practice sticker set (Etsy): price $12.00, fees $1.99 a sale (Etsy transaction fee 6.5% [S1]; Etsy payment processing (US) 3% + $0.25 [S1]; Refund/chargeback allowance 5% [assumption]), delivery $0.00, net $10.01 a sale (83% margin). Start-up $0.20 (listing). Break-even 1 sale. 90 days [assumption]: conservative 1 sales, revenue $12.00, profit $9.81; baseline 3 sales, revenue $36.00, profit $29.83; optimistic 8 sales, revenue $96.00, profit $79.88.",
  "",
  "Recommendation: do not treat any candidate as viable yet. Confidence: low. 3 checked sources.",
].join("\n");

const deliverable = (over: Partial<SubmittedDeliverable> = {}): SubmittedDeliverable => ({
  key: "unit-economics",
  version: 2,
  kind: "financial_analysis",
  title: "Unit economics",
  summary: COSTING,
  evidence: [{ kind: "n8n_execution", ref: "1" }, { kind: "url", ref: "https://example.com/fees" }],
  createdBy: "benjaire-ops-monitor",
  dryRun: false,
  verification: { verified: false, factCheck: { checked: 2, supported: 2, unclear: 0, unsupported: [] } },
  contentSha256: "a".repeat(64),
  ...over,
});
const assignment = { promised: ["unit-economics"], acceptance: ["Break-even against the goal"], goalId: "goal-1", workClass: "strategic" as const };

describe("lifecycle", () => {
  it("only allows the canonical moves", () => {
    expect(canMove("ASSIGNED", "ACCEPTED")).toBe(true);
    expect(canMove("ASSIGNED", "VERIFIED")).toBe(false);
    expect(canMove("DELIVERABLE_SUBMITTED", "VERIFIED")).toBe(false);
    expect(canMove("VERIFIED", "OUTCOME_MEASURED")).toBe(true);
    expect(canMove("CLOSED", "ASSIGNED")).toBe(false);
  });
  it("a completed workflow is submitted work, never verified", () => {
    expect(taskStage({ state: "completed", acknowledged: true })).toBe("DELIVERABLE_SUBMITTED");
  });
  const d = { key: "unit-economics", version: 1, createdBy: "andre", dryRun: false };
  const r = (reviewer: string, verdict: ReviewFacts["verdict"], counts = true): ReviewFacts => ({ deliverableKey: "unit-economics", version: 1, reviewer, verdict, counts });
  it("is verified only when every required reviewer passed with a counting review", () => {
    expect(deliverableStage(d, [r("marcus", "passed")], ["marcus", "sofia"], 1, false)).toBe("UNDER_REVIEW");
    expect(deliverableStage(d, [r("marcus", "passed"), r("sofia", "passed", false)], ["marcus", "sofia"], 1, false)).toBe("UNDER_REVIEW");
    expect(deliverableStage(d, [r("marcus", "passed"), r("sofia", "passed")], ["marcus", "sofia"], 1, false)).toBe("VERIFIED");
    expect(deliverableStage(d, [r("marcus", "passed"), r("sofia", "rejected")], ["marcus", "sofia"], 1, false)).toBe("REJECTED");
  });
  it("self review never counts and a newer version supersedes", () => {
    expect(deliverableStage(d, [r("andre", "passed")], ["andre"], 1, false)).toBe("UNDER_REVIEW");
    expect(deliverableStage(d, [], ["marcus"], 2, false)).toBe("SUPERSEDED");
  });
  it("prevents self approval and evidence-free passes", () => {
    expect(mayReview("andre", "andre", "passed", 3, ["andre"]).ok).toBe(false);
    expect(mayReview("marcus", "andre", "passed", 0, ["marcus"]).ok).toBe(false);
    expect(mayReview("sofia", "andre", "passed", 2, ["marcus"]).ok).toBe(false);
    expect(mayReview("owner", "andre", "passed", 1, []).ok).toBe(true);
  });
});

describe("routing", () => {
  const ctx = {
    available: new Set(Object.keys(STAFF)),
    grants: { "trade-desk": [...LIVE_REVIEW_GRANTS], "commerce-operations-manager": ["memory.retrieve"] },
    managerOf: (a: string) => (a === "benjaire-ops-monitor" ? "commerce-operations-manager" : "agent-operations-lead"),
  };
  it("sends Andre's money work to Marcus and Sofia, never back to Andre", () => {
    const a = assignReviewers("benjaire-ops-monitor", ["financial", "commercial"], ctx);
    expect(a.map((x) => x.reviewer)).toEqual(["trade-desk", "commerce-operations-manager"]);
    expect(a[0].canRunLive).toBe(true);
    expect(a[1].canRunLive).toBe(false); // Sofia has no live review grants: assigned, a person runs it
  });
  it("falls back to a qualified reviewer, then the manager, then Khaneil", () => {
    const busy = { ...ctx, available: new Set(Object.keys(STAFF).filter((id) => id !== "trade-desk")) };
    expect(assignReviewers("benjaire-ops-monitor", ["financial"], busy)[0].reviewer).not.toBe("benjaire-ops-monitor");
    const nobody = { ...ctx, available: new Set<string>() };
    expect(assignReviewers("benjaire-ops-monitor", ["security"], nobody)[0].reviewer).toBe("owner");
  });
  it("skips reviewers whose own work the deliverable builds on", () => {
    expect(assignReviewers("benjaire-ops-monitor", ["financial"], ctx, ["trade-desk"])[0].reviewer).not.toBe("trade-desk");
  });
  it("finds circular approvals", () => {
    expect(reviewCycles([{ reviewer: "a", author: "b" }, { reviewer: "b", author: "a" }])).toEqual([["a", "b"]]);
    expect(reviewCycles([{ reviewer: "a", author: "b" }])).toEqual([]);
  });
});

describe("verification", () => {
  it("recomputes every costing figure", () => {
    const lines = parseCosting(COSTING);
    expect(lines).toHaveLength(2);
    expect(reconcileCosting(lines).problems).toEqual([]);
  });
  it("catches a wrong figure", () => {
    const bad = COSTING.replace("profit $47.78", "profit $52.00");
    expect(reconcileCosting(parseCosting(bad)).problems[0]).toMatch(/baseline: profit recomputes/);
  });
  it("is ready for review when the deterministic gate holds, and leaves judgment to reviewers", () => {
    const v = verify(deliverable(), assignment);
    expect(v.failures).toEqual([]);
    expect(v.readyForReview).toBe(true);
    expect(v.needsJudgment).toEqual(expect.arrayContaining(["accuracy", "alignment", "usefulness", "compliance"]));
  });
  it("needs actual evidence, not just an artifact", () => {
    const v = verify(deliverable({ evidence: [] }), assignment);
    expect(v.failures.map((f) => f.id)).toEqual(expect.arrayContaining(["evidence-listed", "sources"]));
  });
  it("records-only work may cite Atlas records only when they resolve; other work still needs https", () => {
    const records = [{ kind: "run", ref: "oracle:atlas-cloud-runtime-01:job-1" }];
    const sources = (v: ReturnType<typeof verify>) => v.checks.find((c) => c.id === "sources")!;
    const ops = { ...assignment, recordsOnly: true };
    expect(sources(verify(deliverable({ evidence: records }), { ...ops, recordsResolved: 1 })).status).toBe("pass");
    // A label or unknown id is not proof: the server resolved none.
    const unresolved = sources(verify(deliverable({ evidence: [{ kind: "run", ref: "made-up-label" }] }), ops));
    expect(unresolved.status).toBe("fail");
    expect(unresolved.detail).toMatch(/^Unverifiable evidence/);
    // Missing evidence reads differently from evidence that didn't check out.
    const missing = sources(verify(deliverable({ evidence: [] }), { ...ops, recordsResolved: 3 }));
    expect(missing.status).toBe("fail");
    expect(missing.detail).toMatch(/^Missing evidence/);
    // Research and business work: a resolved record is never a substitute for an https source.
    expect(sources(verify(deliverable({ evidence: records }), { ...assignment, recordsResolved: 1 })).status).toBe("fail");
    // A link it does cite must still be https, records or not.
    expect(sources(verify(deliverable({ evidence: [...records, { kind: "url", ref: "http://example.com" }] }), { ...ops, recordsResolved: 1 })).status).toBe("fail");
  });
  it("an AI fact check alone is never proof, and an unsupported claim fails", () => {
    const v = verify(deliverable({ verification: { factCheck: { checked: 5, supported: 2, unclear: 1, unsupported: ["x", "y"] } } }), assignment);
    expect(v.failures.find((f) => f.id === "fact-check")?.method).toBe("ai_assisted");
  });
  it("strategic work without a goal can't count; maintenance doesn't need one", () => {
    const orphan = verify(deliverable(), { ...assignment, goalId: null });
    expect(orphan.countsTowardGoal).toBe(false);
    expect(orphan.checks.find((c) => c.id === "goal-link")?.status).toBe("unclear");
    expect(verify(deliverable(), assignment).countsTowardGoal).toBe(true);
    expect(verify(deliverable(), { ...assignment, goalId: null, workClass: "maintenance" }).checks.find((c) => c.id === "goal-link")?.status).toBe("not_applicable");
  });
  it("fails credentials and claims of unauthorized action", () => {
    expect(verify(deliverable({ summary: `${COSTING}\nkey sk_live_abcdefghijkl` }), assignment).failures.map((f) => f.id)).toContain("no-secrets");
    expect(verify(deliverable({ summary: `${COSTING}\nI published the listing.` }), assignment).failures.map((f) => f.id)).toContain("no-unauthorized-action");
  });
  it("one text filed under several deliverable names fails", () => {
    expect(verify(deliverable(), { ...assignment, identicalTo: ["break-even-analysis"] }).failures.map((f) => f.id)).toContain("distinct");
  });
  it("a dry run never verifies", () => {
    expect(verify(deliverable({ dryRun: true }), assignment).failures.map((f) => f.id)).toContain("live");
  });
});

describe("standard", () => {
  const full: AssignmentRecord = {
    workClass: "strategic", goalId: "g", missionCode: "ATLAS-1", taskKey: "economics", owner: "andre", accountableManager: "sofia",
    deliverables: ["unit-economics"], acceptance: ["x"], evidenceRequired: ["fee schedule"], verifiers: ["marcus"], expectedValue: "go/no-go", downstream: ["launch decision"], authorization: "Level 1",
  };
  it("strategic work answers all twelve questions to count", () => {
    expect(checkStandard(full).countsTowardGoal).toBe(true);
    expect(checkStandard({ ...full, goalId: null }).missing).toEqual(["goal"]);
    expect(checkStandard({ ...full, verifiers: ["andre"] }).missing).toContain("verifier");
  });
  it("maintenance work doesn't need a goal", () => {
    expect(checkStandard({ ...full, workClass: "maintenance", goalId: null, expectedValue: null, downstream: [], missionCode: null }).missing).toEqual([]);
    expect(workClassOf("monitor.uptime")).toBe("maintenance");
    expect(workClassOf("business.profitability")).toBe("strategic");
  });
});

describe("attribution", () => {
  const m = (over: Partial<Measurement>): Measurement => ({ category: "commercial", metric: "revenue_reconciled_usd", value: null, status: "unavailable", source: "atlas.commerce_payments", periodStart: "2026-12-01", periodEnd: "2026-12-17", method: "sum of verified payments", confidence: "none", ...over });
  it("keeps zero, unavailable and unmeasured apart", () => {
    expect(checkMeasurement(m({}))).toEqual([]);
    expect(checkMeasurement(m({ status: "zero", value: 0, confidence: "high" }))).toEqual([]);
    expect(checkMeasurement(m({ status: "unavailable", value: 0 }))).toContain("unavailable carries no value");
  });
  it("counts revenue only from reconciled payments", () => {
    expect(checkMeasurement(m({ status: "measured", value: 19, confidence: "low", source: "atlas.mission_deliverables" }))).toContain("money results count only from reconciled transactions (atlas.commerce_payments)");
  });
  it("a successful workflow is not a business outcome", () => {
    expect(checkMeasurement(m({ category: "organizational", metric: "deliverables_verified", status: "measured", value: 3, confidence: "high", source: "atlas.agent_runs" }))).toContain("a workflow execution is not an outcome");
  });
  it("splits shared credit so totals never inflate", () => {
    const s = shares([{ agentId: "a", verifiedDeliverables: 3 }, { agentId: "b", verifiedDeliverables: 1 }]);
    expect([...s.values()].reduce((x, y) => x + y, 0)).toBeCloseTo(1);
    expect(s.get("a")).toBeCloseTo(0.75);
  });
  it("shared orchestrator runs don't count for every participant", () => {
    const runs = [
      { agentId: "andre", workflowId: "own", forAgent: null, finished: true, succeeded: true },
      { agentId: "andre", workflowId: "orchestrator", forAgent: "leila", finished: true, succeeded: true },
      { agentId: "andre", workflowId: "orchestrator", forAgent: "andre", finished: true, succeeded: true },
    ];
    expect(splitExecutions("andre", new Set(["own"]), runs)).toMatchObject({ individual: 2, shared: 1 });
  });
});

describe("performance", () => {
  const facts: AccountabilityFacts = { individualRuns: 16, individualOk: 16, sharedRuns: 0, tasksAssigned: 4, tasksCompleted: 1, deliverablesSubmitted: 4, deliverablesReviewed: 0, deliverablesVerified: 0, verifiedFirstPass: 0, revised: 0, decisionsCiting: 0, goalContributions: 0, crossDepartmentUses: 0, costUsd: 0.5, outcomes: 0, revenueShareUsd: null };
  it("reports unscored apart from failed, and runs alone don't make a good score", () => {
    const r = scorePerformance(facts);
    expect(r.find((k) => k.dimension === "reliability")?.status).toBe("met");
    expect(r.find((k) => k.dimension === "acceptance")?.status).toBe("unscored");
    expect(r.find((k) => k.dimension === "completion")?.status).toBe("not_met");
    expect(r.find((k) => k.dimension === "commercial")?.value).toBe("Unavailable");
  });
});

describe("learning", () => {
  it("refuses the same recommendation on the same evidence", async () => {
    const a = await recommendationFingerprint("Do NOT launch yet.", ["u2", "u1"]);
    const b = await recommendationFingerprint("do not launch yet", ["u1", "u2"]);
    expect(isRepeat(b, [{ ...a, state: "rejected" }])).toBe(true);
    const c = await recommendationFingerprint("do not launch yet", ["u1", "u2", "u3"]);
    expect(isRepeat(c, [{ ...a, state: "rejected" }])).toBe(false);
  });
  it("only approved findings become candidate lessons, with their trace", () => {
    const rows = candidateLessons([
      { kind: "correction", ref: "unit-economics@2", approved: true, text: "Cost the shop setup fee.", trace: { mission: "ATLAS-1", review: "r1" } },
      { kind: "review_finding", ref: "x", approved: false, text: "Unreviewed.", trace: {} },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0].note).toBe("mission:ATLAS-1 review:r1");
  });
});
