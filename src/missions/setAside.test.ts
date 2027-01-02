import { describe, expect, it } from "vitest";
import { canMoveMission } from "./lifecycle";
import { HOLDS_SLOT_SQL, holdsSlot, isSetAside, SET_ASIDE, setAsideCandidates, setAsideReason, type BlockedMission } from "./setAside";

const H = 3_600_000;
const NOW = Date.parse("2027-01-02T13:00:00Z");
const m = (code: string, hoursAgo: number, extra: Partial<BlockedMission> = {}): BlockedMission => ({ id: code, code, state: "BLOCKED", lastActivityAt: NOW - hoursAgo * H, waiting: false, ...extra });

describe("set-aside missions (VELOCITY-001 2b)", () => {
  it("frees the slot only for a set-aside pause, and the SQL says the same", () => {
    const reason = setAsideReason(m("ATLAS-021", 30), NOW);
    expect(reason).toContain("30 hours");
    expect(holdsSlot({ state: "PAUSED", stateReason: reason })).toBe(false);
    expect(isSetAside({ state: "PAUSED", stateReason: reason })).toBe(true);
    expect(holdsSlot({ state: "PAUSED", stateReason: "Paused by Khaneil" })).toBe(true);
    expect(holdsSlot({ state: "BLOCKED", stateReason: reason })).toBe(true);
    expect(holdsSlot({ state: "COMPLETED" })).toBe(false);
    expect(holdsSlot({ state: "DRAFT" })).toBe(false);
    expect(HOLDS_SLOT_SQL).toContain(`LIKE '${SET_ASIDE.reasonPrefix}%'`);
  });

  it("picks quiet blocked missions with no way forward, oldest first, within the day's allowance", () => {
    const rows = [m("new", 23), m("waiting", 50, { waiting: true }), m("b", 30), m("a", 60), m("c", 25), m("d", 24), m("paused", 90, { state: "PAUSED" })];
    expect(setAsideCandidates(rows, NOW, 0).map((x) => x.code)).toEqual(["a", "b", "c"]);
    expect(setAsideCandidates(rows, NOW, 2).map((x) => x.code)).toEqual(["a"]);
    expect(setAsideCandidates(rows, NOW, SET_ASIDE.maxPerDay)).toEqual([]);
  });

  it("is allowed from BLOCKED only", () => {
    expect(canMoveMission("BLOCKED", "PAUSED", "standing.set_aside")).toBe(true);
    expect(canMoveMission("RUNNING", "PAUSED", "standing.set_aside")).toBe(false);
    expect(canMoveMission("REVIEW", "PAUSED", "standing.set_aside")).toBe(false);
    expect(canMoveMission("PAUSED", "BLOCKED", "owner.resumed")).toBe(true);
  });
});
