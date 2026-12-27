import { describe, expect, it } from "vitest";
import { missionReceipt, type MissionReceipt } from "./receipt";
import { receiptCard } from "./receiptView";
import type { MissionDetail, MissionTaskView } from "./types";

// Controlled fixtures only: no row here is production evidence.

const when = (iso: string) => iso.slice(0, 10);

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

function receipt(over: Partial<MissionDetail["mission"]> = {}, verified = true, tasks = [task()]): MissionReceipt {
  const d: MissionDetail = {
    mission: {
      id: "m1",
      code: "ATLAS-900",
      title: "Practice research",
      objective: "Research the market",
      desiredOutcome: null,
      state: "COMPLETED",
      mode: "live",
      partial: false,
      budgetUsd: 1.5,
      spentUsd: 0.14,
      deadline: null,
      constraints: [],
      stateReason: null,
      goalCode: null,
      results: null,
      tasks,
      progress: { done: 1, total: 1, blocked: 0, awaitingApproval: 0 },
      createdAt: "2026-12-20T09:59:00.000Z",
      updatedAt: "2026-12-20T10:05:00.000Z",
      completedAt: "2026-12-20T10:05:00.000Z",
      ...over,
    } as MissionDetail["mission"],
    events: [],
    handoffs: [],
    deliverables: [
      {
        key: "market-brief",
        version: 1,
        title: "Market brief",
        taskId: "t1",
        summary: "Three competitors.",
        evidence: [{ kind: "url", ref: "https://example.com/market" }, { kind: "n8n_execution", ref: "1210" }],
        verified,
        dryRun: false,
        createdBy: "benjaire-product-lab",
        at: "2026-12-20T10:02:00.000Z",
      },
    ] as MissionDetail["deliverables"],
  };
  return missionReceipt(d);
}

describe("receiptCard (design A)", () => {
  it("answers outcome, proof and cost for a proven mission, accepted by Khaneil", () => {
    const c = receiptCard(receipt(), when);
    expect(c.subtitle).toBe("Accepted by Khaneil · 2026-12-20");
    expect(c.answers).toEqual([
      { label: "Outcome", value: "Successful", sub: "proven", tone: "good" },
      { label: "Proof", value: "1 of 1", sub: "reports checked", tone: "good" },
      { label: "Cost", value: "$0.14", sub: "of $1.50", tone: "neutral" },
    ]);
    expect(c.whyTitle).toBe("Why it counts as proven");
    expect(c.why.length).toBeGreaterThan(0);
    expect(c.folds.map((f) => f.label)).toEqual(["Who did what", "Problems and retries", "Evidence", "Cost and use", "Impact"]);
    expect(c.folds[0]!.summary).toBe("1 agent, 1 step, all on n8n");
    expect(c.folds[0]!.lines).toEqual(["Market research · Priya on n8n · run 1210"]);
    expect(c.folds[1]!.summary).toBe("None");
    expect(c.folds[2]).toMatchObject({ summary: "2 links", lines: ["Market brief · checked · 2 links"] });
  });

  it("says why an unchecked report isn't proven, and never calls it successful", () => {
    const c = receiptCard(receipt({}, false), when);
    expect(c.answers[0]).toMatchObject({ value: "Unverified", sub: "not proven", tone: "warn" });
    expect(c.answers[1]).toMatchObject({ value: "0 of 1", tone: "warn" });
    expect(c.whyTitle).toBe("Why it isn't proven");
  });

  it("keeps a mission waiting for Khaneil from reading as accepted", () => {
    const c = receiptCard(receipt({ state: "REVIEW", completedAt: null }), when);
    expect(c.subtitle).toBe("Started 2026-12-20");
    expect(c.answers[0]!.value).toBe("Unverified");
  });

  it("shows an empty mission plainly and flags spend over budget", () => {
    const r = receipt({ state: "RUNNING", spentUsd: 2, completedAt: null }, true, []);
    const c = receiptCard({ ...r, evidence: [] }, when);
    expect(c.answers[1]).toMatchObject({ value: "None yet", sub: "no reports filed", tone: "neutral" });
    expect(c.answers[2]).toMatchObject({ value: "$2.00", tone: "bad" });
    expect(c.folds[0]!.summary).toBe("No steps yet");
    expect(c.folds[3]!.lines).toContain("Model calls: not reported");
  });
});
