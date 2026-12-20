import { describe, expect, it } from "vitest";
import { decideScheduledStart, deferralKey, dueOrder, SCHEDULE_LIMITS, validateSchedule, type Conditions, type DueMission } from "./schedule";

const NOW = Date.parse("2026-12-18T15:00:00Z");
const H = 3_600_000;

describe("validateSchedule", () => {
  it("needs an instant with a time zone, a minute ahead, at most 30 days out", () => {
    expect(validateSchedule({ startAt: "2026-12-19T09:00" }, NOW).ok).toBe(false);
    expect(validateSchedule({ startAt: "tomorrow" }, NOW).ok).toBe(false);
    expect(validateSchedule({ startAt: "2026-12-18T15:00:30Z" }, NOW).ok).toBe(false);
    expect(validateSchedule({ startAt: "2027-02-01T00:00:00Z" }, NOW).ok).toBe(false);
    const ok = validateSchedule({ startAt: "2026-12-19T09:00:00-05:00" }, NOW);
    expect(ok).toEqual({ ok: true, value: { startAt: "2026-12-19T14:00:00.000Z", startBy: "2026-12-19T20:00:00.000Z" } });
  });

  it("keeps UTC across the daylight saving change", () => {
    // 2027-03-14 02:00 New York jumps to 03:00: an offset-qualified time is still one exact instant.
    const v = validateSchedule({ startAt: "2027-03-14T03:30:00-04:00" }, Date.parse("2027-03-01T00:00:00Z"));
    expect(v.ok && v.value.startAt).toBe("2027-03-14T07:30:00.000Z");
  });

  it("checks the latest start", () => {
    expect(validateSchedule({ startAt: "2026-12-19T14:00:00Z", startBy: "2026-12-19T13:00:00Z" }, NOW).ok).toBe(false);
    expect(validateSchedule({ startAt: "2026-12-19T14:00:00Z", startBy: "2026-12-30T14:00:00Z" }, NOW).ok).toBe(false);
    const v = validateSchedule({ startAt: "2026-12-19T14:00:00Z", startBy: "2026-12-19T15:00:00Z" }, NOW);
    expect(v.ok && v.value.startBy).toBe("2026-12-19T15:00:00.000Z");
  });
});

const due = (over: Partial<DueMission> = {}): DueMission => ({ state: "APPROVED", startAt: NOW - H, startBy: NOW + H, deadline: null, goal: null, ...over });
const ok = (over: Partial<Conditions> = {}): Conditions => ({ now: NOW, stop: null, refusals: [], running: 0, startedThisBeat: 0, ...over });

describe("decideScheduledStart", () => {
  it("waits before the start, starts inside the window", () => {
    expect(decideScheduledStart(due({ startAt: NOW + 1 }), ok())).toEqual({ kind: "wait" });
    expect(decideScheduledStart(due(), ok())).toEqual({ kind: "start" });
  });

  it("lets the window lapse instead of starting late (missed beats, worker down)", () => {
    expect(decideScheduledStart(due({ startBy: NOW - 1 }), ok())).toMatchObject({ kind: "lapse", code: "missed" });
  });

  it("hard conditions win: stop, ceiling, approval, capacity defer; objective and deadline lapse", () => {
    expect(decideScheduledStart(due(), ok({ stop: "on" }))).toMatchObject({ kind: "defer", code: "stop" });
    expect(decideScheduledStart(due(), ok({ refusals: ["Live work is off."] }))).toMatchObject({ kind: "defer", code: "ceiling" });
    expect(decideScheduledStart(due({ state: "AWAITING_APPROVAL" }), ok())).toMatchObject({ kind: "defer", code: "approval" });
    expect(decideScheduledStart(due({ state: "PAUSED" }), ok())).toMatchObject({ kind: "defer", code: "paused" });
    expect(decideScheduledStart(due(), ok({ running: SCHEDULE_LIMITS.maxRunning }))).toMatchObject({ kind: "defer", code: "capacity" });
    expect(decideScheduledStart(due(), ok({ startedThisBeat: 1 }))).toMatchObject({ kind: "defer", code: "beat" });
    expect(decideScheduledStart(due({ goal: { code: "LS-004", status: "paused", deadline: null } }), ok())).toMatchObject({ kind: "lapse", code: "goal" });
    expect(decideScheduledStart(due({ goal: { code: "LS-004", status: "active", deadline: NOW - 1 } }), ok())).toMatchObject({ kind: "lapse", code: "goal-date" });
    expect(decideScheduledStart(due({ deadline: NOW }), ok())).toMatchObject({ kind: "lapse", code: "deadline" });
    expect(decideScheduledStart(due({ state: "RUNNING" }), ok())).toMatchObject({ kind: "lapse", code: "state" });
    // The emergency stop beats a high score or an urgent deadline: nothing outranks it.
    expect(decideScheduledStart(due({ deadline: NOW + 60_000 }), ok({ stop: "unreadable" })).kind).toBe("defer");
  });
});

describe("dueOrder and deferralKey", () => {
  it("puts critical before low, then the earlier start", () => {
    const rows = dueOrder([
      { code: "ATLAS-012", priority: "low", startAt: 1 },
      { code: "ATLAS-011", priority: "critical", startAt: 5 },
      { code: "ATLAS-010", priority: "critical", startAt: 2 },
    ]);
    expect(rows.map((r) => r.code)).toEqual(["ATLAS-010", "ATLAS-011", "ATLAS-012"]);
  });
  it("gives one key per mission, schedule and reason", () => {
    expect(deferralKey("m", "t", "stop")).toBe(deferralKey("m", "t", "stop"));
    expect(deferralKey("m", "t", "stop")).not.toBe(deferralKey("m", "t2", "stop"));
  });
});
