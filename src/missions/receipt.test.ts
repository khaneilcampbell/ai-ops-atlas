import { describe, expect, it } from "vitest";
import { missionReceipt, receiptCountsTowardSuccess, type ReceiptReview } from "./receipt";
import type { MissionDetail, MissionTaskView } from "./types";

// Controlled fixtures only: no row here is production evidence.

const task = (over: Partial<MissionTaskView> = {}): MissionTaskView =>
  ({
    id: "t1",
    key: "market",
    title: "Market research",
    kind: "work",
    department: "business_operations",
    work: "research.market",
    agentId: "benjaire-product-lab",
    agentName: "Priya",
    state: "completed",
    attempts: 1,
    revisions: 0,
    costUsd: 0.14,
    maxCostUsd: 0.5,
    externalExecutionId: "1210",
    error: null,
    blockedReason: null,
    deliverables: ["market-brief"],
    startedAt: "2026-12-20T10:00:00.000Z",
    finishedAt: "2026-12-20T10:02:00.000Z",
    ...over,
  }) as MissionTaskView;

const deliverable = (over: object = {}) => ({
  key: "market-brief",
  version: 1,
  title: "Market brief",
  taskId: "t1",
  summary: "Three competitors.",
  evidence: [{ kind: "url", ref: "https://example.com/market" }, { kind: "n8n_execution", ref: "1210" }],
  verified: true,
  dryRun: false,
  createdBy: "benjaire-product-lab",
  at: "2026-12-20T10:02:00.000Z",
  ...over,
});

function detail(over: Partial<MissionDetail["mission"]> = {}, tasks = [task()], deliverables: object[] = [deliverable()], events: MissionDetail["events"] = []): MissionDetail {
  return {
    mission: {
      id: "m1",
      code: "ATLAS-900",
      title: "Practice research",
      objective: "Research the market for a practice planner",
      desiredOutcome: "A sourced brief",
      state: "COMPLETED",
      mode: "live",
      partial: false,
      budgetUsd: 1.5,
      spentUsd: 0.14,
      deadline: null,
      constraints: ["No spend"],
      stateReason: null,
      goalCode: "LS-004",
      results: null,
      tasks,
      progress: { done: 1, total: 1, blocked: 0, awaitingApproval: 0 },
      createdAt: "2026-12-20T09:59:00.000Z",
      updatedAt: "2026-12-20T10:05:00.000Z",
      completedAt: "2026-12-20T10:05:00.000Z",
      ...over,
    } as MissionDetail["mission"],
    events,
    handoffs: [],
    deliverables: deliverables as MissionDetail["deliverables"],
  };
}

const review = (verdict: ReceiptReview["verdict"], over: Partial<ReceiptReview> = {}): ReceiptReview => ({
  deliverableKey: "market-brief",
  version: 1,
  lens: "product",
  reviewer: "agent-operations-lead",
  verdict,
  method: "agent",
  at: "2026-12-20T10:04:00.000Z",
  ...over,
});

describe("Mission Receipt", () => {
  it("is successful only when accepted, every step ran and every check passed", () => {
    const r = missionReceipt(detail());
    expect(r.outcome).toBe("successful");
    expect(r.verification.acceptedByOwner).toBe(true);
    expect(r.objective).toMatchObject({ text: "Research the market for a practice planner", goalCode: "LS-004", constraints: ["No spend"] });
    expect(r.agents).toEqual([{ id: "benjaire-product-lab", name: "Priya", steps: 1 }]);
    expect(r.actions[0]).toMatchObject({ tool: "n8n", executionId: "1210", attempts: 1, startedAt: "2026-12-20T10:00:00.000Z" });
    expect(r.tools).toEqual(["n8n"]);
    expect(r.evidence[0].refs).toHaveLength(2);
    expect(r.timeline).toMatchObject({ firstStepAt: "2026-12-20T10:00:00.000Z", lastStepAt: "2026-12-20T10:02:00.000Z" });
  });

  it("never calls an agent-finished mission successful before Khaneil accepts it", () => {
    const r = missionReceipt(detail({ state: "REVIEW", completedAt: null }));
    expect(r.outcome).toBe("unverified");
    expect(r.reasons).toContain("Waiting for Khaneil to accept the result.");
  });

  it("is unverified when a deliverable failed its check, has no outside source, or a step has no run id", () => {
    expect(missionReceipt(detail({}, undefined, [deliverable({ verified: false })])).outcome).toBe("unverified");
    expect(missionReceipt(detail({}, undefined, [deliverable({ evidence: [{ kind: "n8n_execution", ref: "1210" }] })])).outcome).toBe("unverified");
    const noRun = missionReceipt(detail({}, [task({ externalExecutionId: null })]));
    expect(noRun.outcome).toBe("unverified");
    expect(noRun.reasons.join(" ")).toMatch(/No n8n execution recorded for: Market research/);
  });

  it("is unverified when an independent review of the latest version sent the work back", () => {
    const r = missionReceipt(detail(), [review("passed", { reviewer: "trade-desk", lens: "financial" }), review("verification_failed")]);
    expect(r.outcome).toBe("unverified");
    expect(r.verification.reviews).toMatchObject({ passed: 1, failed: 1, waiting: 0 });
  });

  it("counts only the latest verdict on the latest version", () => {
    const r = missionReceipt(detail({}, undefined, [deliverable({ version: 2 })]), [
      review("verification_failed", { version: 1 }),
      review("changes_required", { version: 2, at: "2026-12-20T10:03:00.000Z" }),
      review("passed", { version: 2, at: "2026-12-20T10:04:30.000Z" }),
    ]);
    expect(r.verification.reviews).toMatchObject({ passed: 1, failed: 0 });
    expect(r.outcome).toBe("successful");
  });

  it("is partial when Khaneil closed it partial and what finished is proven", () => {
    const tasks = [task(), task({ id: "t2", key: "pricing", title: "Pricing", state: "cancelled", externalExecutionId: null, startedAt: null, finishedAt: null, deliverables: [] })];
    const r = missionReceipt(detail({ partial: true }, tasks));
    expect(r.outcome).toBe("partial");
    expect(r.reasons).toContain("Closed as a partial completion.");
    expect(r.problems.map((p) => p.task)).toEqual(["pricing"]);
  });

  it("is failed, blocked or not finished from the mission state, with the reason", () => {
    expect(missionReceipt(detail({ state: "FAILED", stateReason: "n8n timed out" })).reasons[0]).toMatch(/n8n timed out/);
    expect(missionReceipt(detail({ state: "FAILED" })).outcome).toBe("failed");
    const stopped = missionReceipt(detail({ state: "CANCELLED", stateReason: "Cancelled by Khaneil" }, [task({ state: "cancelled" })]));
    expect(stopped.outcome).toBe("cancelled");
    expect(stopped.reasons).toEqual(["Cancelled before any step finished: Cancelled by Khaneil"]);
    // Cancelled after some work finished is still judged on what finished (never accepted, so unverified).
    expect(missionReceipt(detail({ state: "CANCELLED" }, [task(), task({ id: "t2", key: "pricing", state: "cancelled" })])).outcome).toBe("unverified");
    const blocked = missionReceipt(detail({ state: "BLOCKED" }, [task({ state: "blocked", blockedReason: "No verified adapter" })]));
    expect(blocked.outcome).toBe("blocked");
    expect(blocked.reasons).toContain("Market research: No verified adapter.");
    expect(missionReceipt(detail({ state: "AWAITING_APPROVAL" })).outcome).toBe("blocked");
    expect(missionReceipt(detail({ state: "RUNNING" }, [task({ state: "running" })])).outcome).toBe("in_progress");
  });

  it("never verifies a dry run or claims impact that wasn't measured", () => {
    const r = missionReceipt(detail({ mode: "dry_run" }, undefined, [deliverable({ dryRun: true })]));
    expect(r.outcome).toBe("unverified");
    expect(r.impact).toEqual({ measured: false, summary: "Not measured: dry run.", results: null });
    expect(missionReceipt(detail()).impact.measured).toBe(false);
  });

  it("carries measured results, usage, errors and recoveries from the records", () => {
    const results = { goal: null, forecast: null, actual: { customers: 0, netUsd: 0, firstPaidOn: null }, day: 2, status: "not_started" as const, summary: "Day 2: 0 paying customers and $0.00 net." };
    const ev = (kind: string, detail: string | null, at: string) => ({ id: 1, missionId: "m1", taskId: "t1", kind, fromState: null, toState: null, actor: "Khaneil", detail, at });
    const r = missionReceipt(
      detail({ results }, [task({ attempts: 2, error: "First send timed out" })], undefined, [
        ev("task.usage", JSON.stringify({ model_calls: 1, input_tokens: 3200, output_tokens: 900 }), "2026-12-20T10:01:00.000Z"),
        ev("task.usage", JSON.stringify({ model_calls: 1, input_tokens: 100 }), "2026-12-20T10:02:00.000Z"),
        ev("task.usage", "not json", "2026-12-20T10:02:00.000Z"),
        ev("task.state", "Timed out; retrying (attempt 1 of 3)", "2026-12-20T10:01:10.000Z"),
        ev("task.state", "Retried by Khaneil", "2026-12-20T10:01:30.000Z"),
        ev("task.state", "Sent to n8n", "2026-12-20T10:01:40.000Z"),
      ]),
    );
    expect(r.impact).toMatchObject({ measured: true, summary: results.summary });
    expect(r.resources).toMatchObject({ budgetUsd: 1.5, spentUsd: 0.14, modelCalls: 2, inputTokens: 3300, outputTokens: 900, attempts: 2 });
    expect(r.recoveries.map((x) => x.detail)).toEqual(["Timed out; retrying (attempt 1 of 3)", "Retried by Khaneil"]);
    expect(r.problems[0]).toMatchObject({ task: "market", error: "First send timed out" });
  });

  it("leaves open, blocked and never-started missions out of a success rate", () => {
    expect(["successful", "partial", "failed", "unverified"].every((o) => receiptCountsTowardSuccess(o as never))).toBe(true);
    expect(["in_progress", "cancelled", "blocked"].some((o) => receiptCountsTowardSuccess(o as never))).toBe(false);
  });

  it("reports no token use when no step reported it, instead of zero", () => {
    expect(missionReceipt(detail()).resources).toMatchObject({ modelCalls: null, inputTokens: null, outputTokens: null });
  });
});
