import { describe, expect, it } from "vitest";
import { hasLiveAdapter, LIVE_ADAPTERS, missionLimitRefusal, modelCallsFor } from "./adapters";
import { workKind } from "./departments";
import { MISSION_LIMITS } from "./types";

const base = { work: "research.market", attemptsSent: [], createdAtMs: 0, nowMs: 1_000, maxModelCalls: 3, maxHours: 72 };

describe("department adapters", () => {
  it("lists only real work kinds, each pinned to a published n8n version", () => {
    for (const a of LIVE_ADAPTERS) {
      expect(workKind(a.work), a.work).toBeTruthy();
      expect(a.publishedVersion).toMatch(/^[0-9a-f-]{36}$/);
      expect(a.modelCallsPerAttempt).toBeGreaterThanOrEqual(1);
    }
  });
  it("knows Business Operations research is live and engineering is not", () => {
    expect(hasLiveAdapter("research.competitors")).toBe(true);
    expect(hasLiveAdapter("engineering.feasibility")).toBe(false);
    expect(modelCallsFor("anything.unknown")).toBe(1);
  });
});

describe("mission-wide limits", () => {
  it("allows a task inside the model-call limit", () => {
    expect(missionLimitRefusal({ ...base, attemptsSent: [{ work: "research.market", attempts: 2 }] })).toBeNull();
  });
  it("refuses the call that would go over the limit, counting retries", () => {
    expect(missionLimitRefusal({ ...base, attemptsSent: [{ work: "research.market", attempts: 3 }] })).toMatch(/4 model calls, over its limit of 3/);
  });
  it("refuses anything new once the mission is older than its duration limit", () => {
    expect(missionLimitRefusal({ ...base, nowMs: 73 * 3_600_000 })).toMatch(/72-hour limit/);
  });
  it("keeps the defaults bounded", () => {
    expect(MISSION_LIMITS.maxModelCallsPerMission).toBeLessThanOrEqual(MISSION_LIMITS.maxTasks * MISSION_LIMITS.maxAttempts);
    expect(MISSION_LIMITS.maxMissionHours).toBeGreaterThan(0);
  });
});

describe("mission call limit counts what attempts really made (ATLAS-019, 2026-12-30)", () => {
  const pi = { ...base, work: "research.product_intelligence", maxModelCalls: 16 };
  const per = modelCallsFor("research.product_intelligence");

  it("counts unmeasured attempts at the full allowance, as before", () => {
    expect(missionLimitRefusal({ ...pi, attemptsSent: [{ work: pi.work, attempts: 2 }] })).toMatch(new RegExp(`${3 * per} model calls`));
  });

  it("an attempt that expired unclaimed and one that stopped before any call count as 0", () => {
    const measured = new Map([[1, 0], [2, 0]]);
    expect(missionLimitRefusal({ ...pi, attemptsSent: [{ work: pi.work, attempts: 2, measured }] })).toBeNull();
  });

  it("a measured attempt counts its real calls, an unmeasured one its allowance", () => {
    const measured = new Map([[1, 4]]);
    const r = missionLimitRefusal({ ...pi, maxModelCalls: 4 + per + per - 1, attemptsSent: [{ work: pi.work, attempts: 2, measured }] });
    expect(r).toMatch(new RegExp(`${4 + per + per} model calls`));
  });
});
