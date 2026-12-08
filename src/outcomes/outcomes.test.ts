import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { LIFE_STRATEGY_SEEDS } from "../strategy/seeds";
import { PROGRAMS } from "../strategy/programs";
import { evaluateOutcome, OUTCOME_LEVELS, windowFor, type MeasuredValue, type OutcomeEvidence } from "./ladder";
import { missionAgents, missionRunIds, OUTCOME_MISSIONS, outcomeMission } from "./missions";

const M = outcomeMission("ascend-applications")!;
const W = { windowStart: "2026-12-07T05:00:00.000Z", windowEnd: "2026-12-14T05:00:00.000Z" };
const AFTER = "2026-12-14T06:00:00.000Z";
const DURING = "2026-12-10T12:00:00.000Z";
const GOAL = { code: "LS-001", status: "active", ownerConfirmedAt: "2026-12-06T12:00:00Z", metricUnit: "count" as const };
const NONE = { succeeded: 0, failed: 0, attributed: 0, costedRuns: 0, costUsd: 0, tokens: 0, agents: [] };

const owner = (value: number, at = "2026-12-09T15:00:00Z", url: string | null = null): MeasuredValue => ({ value, unit: "count", measuredAt: at, source: "Khaneil in Compass", evidenceUrl: url, origin: "owner", ownerVerifiedAt: at });
const agentNumber = (value: number): MeasuredValue => ({ value, unit: "count", measuredAt: "2026-12-09T15:00:00Z", source: "Grace", evidenceUrl: null, origin: "agent", ownerVerifiedAt: null });
const ev = (o: Partial<OutcomeEvidence> = {}): OutcomeEvidence => ({ ...W, now: AFTER, goal: GOAL, runs: NONE, tasks: { completed: 0, failed: 0 }, deliverables: { produced: 0, verified: 0 }, measurements: [], ...o });
const busy = { succeeded: 12, failed: 1, attributed: 4, costedRuns: 13, costUsd: 0.0412, tokens: 9000, agents: ["career-studio-lead"] };

describe("outcome ladder", () => {
  it("never counts runs, tasks or deliverables as an outcome", () => {
    const r = evaluateOutcome(M, ev({ runs: busy, tasks: { completed: 3, failed: 0 }, deliverables: { produced: 3, verified: 3 } }));
    expect(r.levels.map((l) => l.status)).toEqual(["proven", "proven", "proven", "proven", "unverified", "unverified"]);
    expect(r.highest).toBe("deliverable_verified");
    expect(r.outcome).toBe("unverified");
    expect(r.actual).toBeNull();
    expect(r.resources.activityWithoutOutcome).toBe(true);
    expect(r.feedback[0]).toMatchObject({ to: "agent-operations-lead", signal: "needs_owner" });
  });

  it("keeps an unknown week unverified, never zero", () => {
    const r = evaluateOutcome(M, ev());
    expect(r.outcome).toBe("unverified");
    expect(r.actual).toBeNull();
    expect(r.confidence).toBe("none");
    expect(r.highest).toBeNull();
    expect(r.nextAction).toMatch(/Khaneil records/);
  });

  it("ignores an agent's own number until Khaneil verifies it", () => {
    const r = evaluateOutcome(M, ev({ measurements: [agentNumber(5)] }));
    expect(r.outcome).toBe("unverified");
    expect(r.confidence).toBe("low");
    expect(r.nextAction).toMatch(/checks the agent's number/);
  });

  it("sums verified counts and calls the week achieved at the target", () => {
    const r = evaluateOutcome(M, ev({ runs: busy, measurements: [owner(2), owner(1, "2026-12-11T15:00:00Z"), agentNumber(4)] }));
    expect(r.actual).toBe(3);
    expect(r.outcome).toBe("achieved");
    expect(r.highest).toBe("goal_advanced");
    expect(r.confidence).toBe("medium"); // Khaneil's entries carry no link
    expect(r.resources.costPerOutcomeUsd).toBe(0.0412);
    expect(r.feedback.every((f) => f.signal === "keep")).toBe(true);
  });

  it("leaves cost per outcome unknown when some runs reported no cost", () => {
    const r = evaluateOutcome(M, ev({ runs: { ...busy, costedRuns: 5 }, measurements: [owner(3)] }));
    expect(r.resources.costPerOutcomeUsd).toBeNull();
  });

  it("calls a verified, linked week high confidence", () => {
    expect(evaluateOutcome(M, ev({ measurements: [owner(3, undefined, "https://example.com/tracker")] })).confidence).toBe("high");
  });

  it("never calls an open week short", () => {
    const r = evaluateOutcome(M, ev({ now: DURING, measurements: [owner(1)] }));
    expect(r.outcome).toBe("unverified");
    expect(r.levels[4].status).toBe("unverified");
    expect(r.nextAction).toMatch(/2 to go/);
    expect(evaluateOutcome(M, ev({ now: DURING, measurements: [owner(3)] })).outcome).toBe("achieved");
  });

  it("tells Yusuf to reprioritise when work happened but the week fell short", () => {
    const r = evaluateOutcome(M, ev({ runs: busy, deliverables: { produced: 2, verified: 0 }, measurements: [owner(1)] }));
    expect(r.outcome).toBe("short");
    expect(r.feedback[0].signal).toBe("reprioritize");
    expect(r.nextAction).toMatch(/waiting for review/);
    expect(evaluateOutcome(M, ev({ measurements: [owner(1)] })).feedback[0].signal).toBe("unblock");
  });

  it("does not advance a goal Khaneil hasn't confirmed", () => {
    const r = evaluateOutcome(M, ev({ goal: { ...GOAL, status: "proposed", ownerConfirmedAt: null }, measurements: [owner(3)] }));
    expect(r.levels[5].status).toBe("not_proven");
    expect(r.feedback[0].signal).toBe("needs_owner");
  });

  it("asks for the goal's measure before anything can be recorded", () => {
    expect(evaluateOutcome(M, ev({ goal: { ...GOAL, metricUnit: null } })).nextAction).toMatch(/isn't measured in count yet/);
  });

  it("gives the Executive the signal without the evidence", () => {
    const r = evaluateOutcome(M, ev({ runs: busy, measurements: [owner(1)] }));
    const exec = r.feedback.find((f) => f.to === "atlas-executive")!;
    expect(exec.reason).not.toMatch(/\d+ of \d+/);
  });

  it("is deterministic", () => {
    const e = ev({ runs: busy, measurements: [owner(2)] });
    expect(evaluateOutcome(M, e)).toEqual(evaluateOutcome(M, e));
  });

  it("finds back-to-back weekly windows from the Monday anchor", () => {
    expect(windowFor(M, new Date("2026-12-10T12:00:00Z"))).toEqual({ start: W.windowStart, end: W.windowEnd });
    expect(windowFor(M, new Date("2026-12-14T05:00:00Z")).start).toBe(W.windowEnd);
  });
});

describe("outcome missions", () => {
  const agents = new Set(catalog.agents.map((a) => a.id));
  it.each(OUTCOME_MISSIONS)("$key points at real goals, agents and programmes", (m) => {
    const goal = LIFE_STRATEGY_SEEDS.find((g) => g.code === m.goalCode);
    expect(goal).toBeTruthy();
    expect(goal!.metricUnit).toBe(m.metric.unit);
    // A mission is the goal's whole target or a slice of it, never more than the goal asks for in its window.
    expect(m.metric.target).toBeGreaterThan(0);
    expect(m.metric.target).toBeLessThanOrEqual((goal!.targetValue ?? 0) * (m.windowDays / 7));
    if (!m.deliverables) expect(goal!.targetValue).toBe(m.metric.target);
    for (const d of m.deliverables ?? []) {
      expect(agents.has(d.agent), d.agent).toBe(true);
      expect(d.outputKey.startsWith(d.agent + ":")).toBe(true);
      expect(d.acceptance.length).toBeGreaterThan(0);
      for (const n of d.handsTo) expect(missionAgents(m), n).toContain(n);
    }
    expect(goal!.ownerAgentId).toBe(m.accountable);
    expect(PROGRAMS.find((p) => p.id === m.programme)?.goals).toContain(m.goalCode);
    for (const a of [...missionAgents(m), m.verifier]) expect(agents.has(a), a).toBe(true);
    expect(m.verifier).not.toBe(m.accountable);
    expect(missionAgents(m)).not.toContain(m.verifier);
  });
  it("counts the automations Grace and her team run as the mission's work", () => {
    expect(missionRunIds(M)).toEqual(expect.arrayContaining(["career-studio-lead", "career-execution", "development-hub-lead"]));
    // A supporting agent's work for other goals isn't the mission's (Nina's uptime pings serve LS-007).
    expect(missionRunIds(M)).not.toContain("nina-website-reliability");
    expect(missionRunIds(M)).not.toContain("site-checks");
    expect(missionRunIds(M)).not.toContain("atlas-ci");
  });
  it("has six levels in order", () => {
    expect(OUTCOME_LEVELS).toHaveLength(6);
  });
});
