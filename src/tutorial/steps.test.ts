import { describe, expect, it } from "vitest";
import { SECTIONS } from "../lib/sections";
import { GLOSSARY, startHere } from "../commandCenter/startHere";
import { clampStep, TUTORIAL_STEPS } from "./steps";

describe("the Atlas tutorial", () => {
  it("walks the first-mission path in order: ask, approve in Needs you, then the briefing", () => {
    const ids = TUTORIAL_STEPS.map((s) => s.id);
    expect(ids[0]).toBe("welcome");
    expect(ids.indexOf("ask")).toBeLessThan(ids.indexOf("needs"));
    expect(ids.indexOf("needs")).toBeLessThan(ids.indexOf("briefing"));
    expect(ids.at(-1)).toBe("finish");
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("stays short and in plain words: every step has a title and a body that fits a card", () => {
    expect(TUTORIAL_STEPS.length).toBeLessThanOrEqual(10);
    for (const s of TUTORIAL_STEPS) {
      expect(s.title.length, s.id).toBeGreaterThan(3);
      expect(s.body.length, s.id).toBeLessThan(380);
    }
  });

  it("only opens pages that have a place in the navigation", () => {
    const pages = SECTIONS.flatMap((x) => x.tabs.map((t) => t.view));
    for (const s of TUTORIAL_STEPS) {
      if (s.view) expect(pages, s.id).toContain(s.view);
      for (const t of s.target ?? []) expect(t.trim().length, s.id).toBeGreaterThan(1);
    }
  });

  it("promises the same safety the glossary does: nothing leaves Atlas without a yes", () => {
    const safety = TUTORIAL_STEPS.find((s) => s.id === "safety")!.body;
    expect(safety).toMatch(/without your yes/);
    expect(GLOSSARY.find((g) => g.term === "Approval")!.means).toMatch(/always asks first/);
  });

  it("keeps the step inside the walkthrough", () => {
    expect(clampStep(-1)).toBe(0);
    expect(clampStep(99)).toBe(TUTORIAL_STEPS.length - 1);
  });

  it("is the first Start here step", () => {
    const strip = startHere({ tourTaken: false, hidden: false, missions: [] });
    expect(strip.steps[0]).toMatchObject({ id: "tour", label: "Take the tutorial", done: false });
  });
});
