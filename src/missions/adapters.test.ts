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
