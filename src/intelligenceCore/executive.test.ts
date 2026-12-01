import { describe, expect, it } from "vitest";
import type { MissionView } from "../missions/types";
import { buildOperationalState, type CoreInput } from "./state";
import { buildExecutivePlan, followMission, interpret, INTENTS, loadRequests, newRequest, transition, TransitionError } from "./executive";

const NOW = Date.parse("2026-11-30T21:00:00Z");

function state(over: Partial<CoreInput> = {}) {
  return buildOperationalState({
    now: NOW,
    agents: [{ id: "a1", name: "Yusuf Demir", projectId: "p", status: "active" }],
    buildingName: () => "Agent Operations Center",
    statuses: new Map(),
    feed: { state: "off", checkedAt: null, message: null },
    tasks: [],
    missions: { state: "ready", value: { missions: [], live: false, orchestrator: true, emergencyStop: null } },
    n8n: {
      state: "ready",
      message: null,
      value: { state: "ok", instance: "n8n", fetchedAt: new Date(NOW).toISOString(), window: 50, workflows: [{ id: "w1", name: "Health Check", active: true, failures24h: 1, runs: [{ id: "r9", status: "error", mode: "trigger", startedAt: "2026-11-30T20:00:00Z", stoppedAt: "2026-11-30T20:01:00Z" }] }] },
    },
    repositories: { summary: { failing: ["khaneilcampbell/benjaire.com"], passing: 5, checked: 6, total: 6 }, loaded: 6, lastFetched: new Date(NOW).toISOString(), failingSync: 0 },
    health: { kind: "not-configured", message: "off" },
    proposals: [],
    alerts: [],
    usage: { kind: "unavailable", message: "off" },
    outputs: { kind: "unavailable", message: "off" },
    ...over,
  });
}

describe("Executive Intelligence: interpreting requests", () => {
  it("maps every example request to its own intent", () => {
    for (const i of INTENTS) expect(interpret(i.example).id).toBe(i.id);
  });
  it("turns anything else into a mission", () => {
    expect(interpret("Launch a candle subscription box for Benjaire customers").id).toBe("mission");
  });
});

describe("Executive Intelligence: plans", () => {
  it("answers questions from Atlas data only, citing each source and saying what was unavailable", () => {
    const p = buildExecutivePlan("Investigate failed workflows.", state(), NOW);
    expect(p.kind).toBe("answer");
    expect(p.approval.required).toBe(false);
    expect(p.findings.map((f) => f.text)).toEqual(expect.arrayContaining([expect.stringContaining("Health Check run r9 error"), expect.stringContaining("Site health: unavailable")]));
    expect(p.findings.every((f) => f.source && f.freshness)).toBe(true);
    expect(p.risks[0]).toMatch(/stale or unavailable/);
  });

  it("drafts a mission with Yusuf's planner and always requires approval", () => {
    const p = buildExecutivePlan("Find opportunities for Benjaire.", state(), NOW);
    expect(p.kind).toBe("mission");
    expect(p.mission?.plan.schema).toBe("atlas-mission-plan/1");
    expect(p.steps.length).toBeGreaterThan(1);
    expect(p.approval.required).toBe(true);
    expect(p.risks).toEqual(expect.arrayContaining([expect.stringMatching(/dry run/)]));
  });

  it("never plans a sensitive action; it is held for Khaneil", () => {
    const p = buildExecutivePlan("Research candle demand and then deploy to production and email all customers", state(), NOW);
    expect(p.held.length).toBeGreaterThan(0);
    expect(p.steps.every((s) => !/deploy|email/i.test(s.title))).toBe(true);
  });

  it("can preview but not send a mission when the engine can't be reached", () => {
    const p = buildExecutivePlan("Coordinate the engineering team.", state({ missions: { state: "off", message: "web only" } }), NOW);
    expect(p.mission).not.toBeNull();
    expect(p.problems[0]).toMatch(/can't be reached/);
  });
});

describe("Executive Intelligence: lifecycle", () => {
  it("presents answers straight away and holds missions until Khaneil sends them", () => {
    expect(newRequest("Brief me on Atlas today.", state(), NOW).state).toBe("PRESENTED");
    const m = newRequest("Prepare a strategy meeting.", state(), NOW);
    expect(m.state).toBe("PLANNED");
    expect(m.audit.map((a) => a.to)).toEqual(["RECEIVED", "PLANNED"]);
  });

  it("refuses illegal moves: a plan can't jump to dispatched without approval", () => {
    const m = newRequest("Prepare a strategy meeting.", state(), NOW);
    expect(() => transition(m, "DISPATCHED", "Atlas", "x", "t")).toThrow(TransitionError);
  });

  it("follows the mission's own state and never decides it", () => {
    let r = newRequest("Prepare a strategy meeting.", state(), NOW);
    r = transition(r, "AWAITING_APPROVAL", "Khaneil", "send", "t1");
    r = transition(r, "DISPATCHED", "Atlas", "created", "t2", { missionId: "m1" });
    expect(followMission(r, "AWAITING_APPROVAL", "t3").state).toBe("DISPATCHED");
    const running = followMission(r, "RUNNING" satisfies MissionView["state"], "t3");
    expect(running.state).toBe("MONITORING");
    expect(followMission(running, "COMPLETED", "t4").state).toBe("PRESENTED");
    expect(followMission(running, "FAILED", "t4").state).toBe("REFUSED");
  });

  it("drops damaged history instead of failing", () => {
    expect(loadRequests(() => "nope")).toEqual([]);
    expect(loadRequests(() => JSON.stringify([{ id: "x", state: "PRESENTED" }, { id: 3 }]))).toHaveLength(1);
  });
});
