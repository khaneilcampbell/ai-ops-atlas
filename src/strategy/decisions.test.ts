import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { EMPTY_DATA } from "../business/types";
import { KHANEIL, type StoredTask } from "../tasks/types";
import { briefing } from "./dashboard";
import { DEFAULT_WEIGHTS, decisionQueue, dueForReview, impactOf, parseDecision, parseOutcome, parseWeights, type PendingApprovalRow, type StoredDecisionRow } from "./decisions";
import { LIFE_STRATEGY_SEEDS } from "./seeds";
import { withStoredGoals } from "./stored";

const NOW = new Date("2026-12-05T15:00:00Z");
const ID = "0b8f8a6e-6a51-4c1e-9d43-2f7c9e3b1a10";
const confirmed = withStoredGoals(LIFE_STRATEGY_SEEDS, [
  { id: ID, code: "LS-004", title: "Revenue", description: null, status: "active", target_date: "2026-12-20", target_value: "1000", baseline_value: "0", budget_limit_usd: null, owner_confirmed_at: "2026-12-01T00:00:00Z", archived_at: null, version: 1, updated_at: "2026-12-01T00:00:00Z" },
]);
const task = (over: Partial<StoredTask>): StoredTask => ({ id: `t-${Math.random()}`, title: "t", description: "", status: "awaiting_approval", priority: "medium", source: "manual", dependencyIds: [], requiresApproval: true, createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(), rev: 1, createdBy: KHANEIL, categories: [], maxAttempts: 3, attempts: [], approvals: [], artifacts: [], usage: [], events: [], eventsTrimmed: 0, ...over });
const approval = (over: Partial<PendingApprovalRow> = {}): PendingApprovalRow => ({ id: ID, kind: "financial", proposed_action: "Buy a domain", context: null, area: "business", requested_by: "agent:x", goal_code: null, created_at: NOW.toISOString(), expires_at: null, ...over });

describe("strategic impact score", () => {
  it("ranks a confirmed, high-priority goal due soon above an unlinked item, and explains itself", () => {
    const linked = impactOf("LS-004", confirmed, DEFAULT_WEIGHTS, NOW);
    expect(linked.score).toBeGreaterThan(impactOf(null, confirmed, DEFAULT_WEIGHTS, NOW).score);
    expect(linked.reasons.join(" ")).toMatch(/target date in 15 days/);
  });
  it("follows Khaneil's weights, and a draft counts half", () => {
    const heavy = impactOf("LS-004", confirmed, { ...DEFAULT_WEIGHTS, business: 3 }, NOW).score;
    const off = impactOf("LS-004", confirmed, { ...DEFAULT_WEIGHTS, business: 0 }, NOW).score;
    expect(heavy).toBeGreaterThan(impactOf("LS-004", confirmed, DEFAULT_WEIGHTS, NOW).score);
    expect(off).toBe(0);
    expect(impactOf("LS-004", LIFE_STRATEGY_SEEDS, DEFAULT_WEIGHTS, NOW).reasons).toContain("still a draft, so it counts half");
  });
  it("clamps weights and drops junk", () => {
    expect(parseWeights({ business: 9, career: -2, finance: "x" })).toMatchObject({ business: 3, career: 0, finance: 1 });
  });
});

describe("decision queue", () => {
  it("merges database approvals and Task Center approvals, highest impact first", () => {
    const q = decisionQueue([approval()], [task({ title: "Pay for ads", objective: "LS-004 · Revenue" }), task({ status: "queued" })], confirmed, DEFAULT_WEIGHTS, NOW);
    expect(q.map((x) => [x.source, x.title])).toEqual([["task", "Pay for ads"], ["approval", "Buy a domain"]]);
  });
});

describe("decision journal", () => {
  const ok = { decision: "Price at $49", options: [{ label: "$29" }, { label: "$49", costUsd: 0 }], chosenOption: "$49" };
  it("needs two to six named options and a chosen one among them", () => {
    expect(parseDecision(ok, "2026-12-05")).toMatchObject({ ok: true, value: { goalCode: null, chosenOption: "$49" } });
    expect(parseDecision({ ...ok, options: [{ label: "$29" }] }, "2026-12-05").ok).toBe(false);
    expect(parseDecision({ ...ok, chosenOption: "$99" }, "2026-12-05").ok).toBe(false);
    expect(parseDecision({ ...ok, options: [{ label: "A" }, { label: "a" }], chosenOption: "A" }, "2026-12-05").ok).toBe(false);
    expect(parseDecision({ ...ok, reviewOn: "2026-12-05" }, "2026-12-05").ok).toBe(false);
    expect(parseDecision({ ...ok, goalCode: "BJR-001" }, "2026-12-05").ok).toBe(false);
    expect(parseDecision({ ...ok, area: "life" }, "2026-12-05").ok).toBe(false);
    expect(parseOutcome({ outcome: "" }).ok).toBe(false);
  });
  it("finds entries due for review", () => {
    const d = (over: Partial<StoredDecisionRow>): StoredDecisionRow => ({ id: ID, decision: "d", rationale: null, area: "life", decided_on: "2026-11-01", goal_code: null, options: [], chosen_option: null, recommendation: null, expected_outcome: null, review_on: "2026-12-01", outcome: null, lessons: null, outcome_recorded_at: null, ...over });
    expect(dueForReview([d({}), d({ review_on: "2027-01-01" }), d({ outcome: "done" })], "2026-12-05")).toHaveLength(1);
  });
});

describe("daily brief", () => {
  const input = { seeds: confirmed, measurements: [], business: EMPTY_DATA, tasks: [], agents: catalog.agents, now: NOW, approvals: [approval()], decisions: [] };
  it("names due and unmeasured objectives and counts database approvals, without any money figure", () => {
    const b = briefing(input);
    const text = b.facts.map((f) => f.text).join(" ");
    expect(text).toMatch(/due within 30 days: LS-004/);
    expect(text).toMatch(/No verified number in a month for LS-004/);
    expect(b.facts.find((f) => f.section === "Decisions")!.text).toMatch(/1 item waiting.*1 from agents/);
  });
});
