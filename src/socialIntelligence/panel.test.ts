import { describe, expect, it } from "vitest";
import { costLabel, ideasLocked, limitsSummary, quietLabel, shareChoiceOf, shareChoicePatch } from "./panel";
import { DEFAULT_POLICY, REASONING_LIMITS, SERVER_CEILING, type IntelligencePolicy } from "./policy";

const open: IntelligencePolicy = { ...SERVER_CEILING, ...REASONING_LIMITS, mode: "research", enabled: true };

describe("City life panel view of City intelligence", () => {
  it("starts on Checked facts with no AI cost, and ideas locked by the code", () => {
    expect(ideasLocked()).toBe(true);
    expect(shareChoiceOf(DEFAULT_POLICY)).toBe("facts");
    expect(costLabel(DEFAULT_POLICY)).toBe("No AI cost");
  });
  it("shows a saved Ideas as Checked facts while ideas are locked", () => {
    expect(shareChoiceOf({ ...DEFAULT_POLICY, mode: "balanced", dailyUsd: 1 })).toBe("facts");
    expect(costLabel({ ...DEFAULT_POLICY, mode: "balanced", dailyUsd: 1 })).toBe("No AI cost");
  });
  it("shows Ideas and the daily cap once the code allows it", () => {
    const p = { ...DEFAULT_POLICY, mode: "balanced" as const, dailyUsd: 0.25 };
    expect(ideasLocked(open)).toBe(false);
    expect(shareChoiceOf(p, open)).toBe("ideas");
    expect(costLabel(p, open)).toBe("AI up to $0.25 a day");
  });
  it("Nothing turns sharing off; off or paused shows so", () => {
    expect(shareChoiceOf({ ...DEFAULT_POLICY, ...shareChoicePatch("nothing", DEFAULT_POLICY) })).toBe("nothing");
    expect(shareChoiceOf({ ...DEFAULT_POLICY, mode: "off" })).toBe("nothing");
    expect(costLabel({ ...DEFAULT_POLICY, paused: true })).toBe("Paused");
  });
  it("picking Ideas keeps a deeper saved style", () => {
    expect(shareChoicePatch("ideas", DEFAULT_POLICY)).toEqual({ enabled: true, mode: "balanced" });
    expect(shareChoicePatch("ideas", { ...DEFAULT_POLICY, mode: "research" })).toEqual({ enabled: true, mode: "research" });
    expect(shareChoicePatch("facts", { ...DEFAULT_POLICY, enabled: false })).toEqual({ enabled: true, mode: "passive" });
  });
  it("labels quiet hours and summarizes the limits that apply", () => {
    expect(quietLabel([22, 7])).toBe("Quiet 10 PM–7 AM");
    expect(quietLabel([0, 12])).toBe("Quiet 12 AM–12 PM");
    expect(quietLabel(null)).toBe("No quiet hours");
    expect(limitsSummary({ ...DEFAULT_POLICY, dailyUsd: 5 })).toBe("Daily $0 · 2 at once · 4 turns");
  });
});
