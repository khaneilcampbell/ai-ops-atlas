import { describe, expect, it } from "vitest";
import { STATUSES } from "../catalog/types";
import { MISSION_STATE_LABEL, type MissionState } from "../missions/types";
import { catalogWord, missionWord, rollupWord, STATUS_WORD_LABEL } from "./statusWord";

describe("status words", () => {
  it("words every mission state and keeps the exact state", () => {
    for (const s of Object.keys(MISSION_STATE_LABEL) as MissionState[]) {
      const w = missionWord(s);
      expect(Object.values(STATUS_WORD_LABEL)).toContain(w.label);
      expect(w.exact).toBe(MISSION_STATE_LABEL[s]);
    }
    expect(missionWord("AWAITING_APPROVAL").label).toBe("Needs you");
    expect(missionWord("REVIEW").label).toBe("Needs you");
    expect(missionWord("FAILED").label).toBe("Blocked");
    expect(missionWord("CANCELLED").label).toBe("Done");
  });

  it("a running mission with a step waiting on approval needs you", () => {
    expect(missionWord("RUNNING").word).toBe("working");
    const w = missionWord("RUNNING", 2);
    expect(w.word).toBe("needs-you");
    expect(w.exact).toContain("2 waiting for approval");
    expect(missionWord("BLOCKED", 2).word).toBe("blocked");
  });

  it("words every catalog status", () => {
    for (const s of STATUSES) expect(catalogWord(s).exact.length).toBeGreaterThan(0);
    expect(catalogWord("active").label).toBe("Working");
    expect(catalogWord("attention").label).toBe("Blocked");
    expect(catalogWord("paused").label).toBe("Idle");
    expect(catalogWord("retired").label).toBe("Done");
  });

  it("rolls a department up with Blocked first", () => {
    expect(rollupWord(["working", "blocked", "needs-you"])).toBe("blocked");
    expect(rollupWord(["idle", "needs-you", "working"])).toBe("needs-you");
    expect(rollupWord(["done", "idle"])).toBe("idle");
    expect(rollupWord([])).toBeNull();
  });
});
