import { describe, expect, it } from "vitest";
import { currentStep, geminiAnswers, geminiSteps, type GeminiStatus } from "./geminiPanel";

const base = (over: Partial<GeminiStatus["configured"]> = {}, extra: Partial<GeminiStatus> = {}): GeminiStatus => ({
  configured: { key: false, freeTierConfirmed: false, switchOn: false, enabledInAtlas: true, switchReason: "", ...over },
  freeTierEvidence: { confirmedByOwner: false, seenFromGoogle: null, seenAt: null },
  models: [], pilot: [],
  today: { done: 0, failed: 0, denied: 0, deferred: 0, reserved: 0, inputTokens: 0, outputTokens: 0, avgLatencyMs: null },
  lastSuccess: null, lastHealth: null,
  costUsd: { estimated: 0, confirmed: null, note: "" },
  ...extra,
});

describe("Gemini Journey card", () => {
  it("never calls Gemini working because a key exists", () => {
    const s = base({ key: true, freeTierConfirmed: true, switchOn: true });
    expect(geminiAnswers(s)[0].big).toBe("Key added, not checked");
    expect(geminiAnswers(base({ key: true, freeTierConfirmed: true, switchOn: true }, { lastHealth: { at: "x", note: "m ok" } }))[0].big).toBe("Connected, not proven");
    expect(geminiAnswers(base({ key: true }, { lastSuccess: { at: "x", note: "gemini-3.5-flash-lite benjaire-ops-monitor" } }))[0]).toMatchObject({ big: "Working", tone: "good" });
  });

  it("shows today's real state: nothing set up", () => {
    const s = base();
    expect(geminiAnswers(s).map((a) => a.big)).toEqual(["Not yet", "Not confirmed", "$0.00"]);
    expect(currentStep(geminiSteps(s))).toBe(0);
    expect(geminiAnswers(null)[0].big).toBe("Unknown");
  });

  it("tells Google's tier proof apart from Khaneil's confirmation, and a failed health check", () => {
    expect(geminiAnswers(base({ freeTierConfirmed: true }))[1].big).toBe("Confirmed by you");
    expect(geminiAnswers(base({}, { freeTierEvidence: { confirmedByOwner: false, seenFromGoogle: "X-FreeTier", seenAt: "t" } }))[1].big).toBe("Confirmed by Google");
    const steps = geminiSteps(base({ key: true, freeTierConfirmed: true, switchOn: true }, { lastHealth: { at: "t", note: "m failed (403)" } }));
    expect(currentStep(steps)).toBe(3);
  });

  it("says when Atlas switched it off", () => {
    expect(geminiAnswers(base({ key: true, switchOn: true, enabledInAtlas: false, switchReason: "Google reported a quota that isn't free tier" }))[0].why).toContain("isn't free tier");
  });
});
