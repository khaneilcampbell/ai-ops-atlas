import { describe, expect, it } from "vitest";
import type { MissionView } from "../missions/types";
import { buildScenario, costHistory, DEFAULT_ASSUMPTIONS, recommend, scenarioMarkdown, STRATEGIES, type ScenarioInput } from "./scenarios";

const NOW = Date.parse("2026-11-30T22:00:00Z");
const INPUT: ScenarioInput = {
  objective: "Research the candle market and write a launch plan for the Benjaire store",
  budgetUsd: 5,
  maxOwnerHours: 4,
  assumptions: DEFAULT_ASSUMPTIONS,
};

const build = (over: Partial<ScenarioInput> = {}, missions: MissionView[] = []) => {
  const r = buildScenario({ ...INPUT, ...over }, missions, NOW);
  if (!r.ok) throw new Error(r.problems.join("; "));
  return r.scenario;
};
const by = (s: ReturnType<typeof build>, id: string) => s.strategies.find((x) => x.id === id)!;

/** A past live mission whose tasks did the given work at the given cost. */
const past = (mode: MissionView["mode"], tasks: { work: string; costUsd: number; state?: string }[]): MissionView =>
  ({ id: "m", mode, tasks: tasks.map((t) => ({ kind: "work", state: "completed", ...t })) }) as unknown as MissionView;

describe("Scenario planning: comparing strategies", () => {
  it("compares all six strategies over the planner's own plan, and is deterministic", () => {
    const a = build();
    expect(a.strategies.map((s) => s.id)).toEqual([...STRATEGIES]);
    expect(a.plan.tasks.length).toBeGreaterThan(2);
    expect(build()).toEqual(a);
  });

  it("labels every figure: caps are recorded, your time is an estimate from your assumptions", () => {
    for (const s of build().strategies) {
      expect(s.maxCostUsd.basis).toBe("recorded");
      expect(s.typicalCostUsd.basis).toBe("recorded");
      expect(s.ownerHours.basis).toBe("estimate");
      expect(s.maxDurationHours.basis).toBe("estimate");
      expect(s.ownerHours.note).toMatch(/your assumptions/);
    }
  });

  it("has no typical cost without history instead of inventing one", () => {
    const s = build();
    expect(by(s, "balanced").typicalCostUsd.value).toBeNull();
    expect(by(s, "balanced").typicalCostUsd.note).toMatch(/No history/);
    expect(by(s, "balanced").risks.join(" ")).toMatch(/only the worst case is known/);
  });

  it("uses what past live missions actually cost, never dry runs", () => {
    const works = build().plan.tasks.filter((t) => t.maxCostUsd > 0).map((t) => t.work);
    const live = past("live", works.map((w) => ({ work: w, costUsd: 0.1 })));
    const dry = past("dry_run", works.map((w) => ({ work: w, costUsd: 9 })));
    expect(costHistory([dry]).size).toBe(0);
    const s = build({}, [live, dry]);
    expect(by(s, "balanced").typicalCostUsd.value).toBeCloseTo(works.length * 0.1, 5);
    expect(s.history.tasks).toBe(works.length);
  });

  it("manual costs nothing and puts every step on you; worst-case cost is the sum of the caps", () => {
    const s = build();
    const manual = by(s, "manual");
    expect(manual.maxCostUsd.value).toBe(0);
    expect(manual.agentSteps).toHaveLength(0);
    expect(manual.ownerHours.value).toBe(manual.manualSteps.length * DEFAULT_ASSUMPTIONS.manualHours);
    const balanced = by(s, "balanced");
    expect(balanced.maxCostUsd.value).toBeCloseTo(s.plan.tasks.reduce((n, t) => n + t.maxCostUsd, 0), 5);
  });

  it("low-cost keeps agents to cheap steps; high-resource adds independent reviews and costs more", () => {
    const s = build();
    expect(by(s, "low-cost").agentSteps.every((t) => t.maxCostUsd <= 0.3)).toBe(true);
    const hi = by(s, "high-resource");
    expect(hi.agentSteps.length).toBeGreaterThan(by(s, "balanced").agentSteps.length);
    expect(hi.agentSteps.filter((t) => t.key.startsWith("extra-")).every((t) => t.kind === "review" && t.reviews)).toBe(true);
    expect(hi.maxCostUsd.value!).toBeGreaterThan(by(s, "balanced").maxCostUsd.value!);
  });

  it("AI-assisted costs the same as automated but more of your time", () => {
    const s = build();
    expect(by(s, "ai-assisted").maxCostUsd.value).toBe(by(s, "automated").maxCostUsd.value);
    expect(by(s, "ai-assisted").ownerHours.value!).toBeGreaterThan(by(s, "automated").ownerHours.value!);
  });

  it("follows your edited assumptions", () => {
    const slow = build({ assumptions: { ...DEFAULT_ASSUMPTIONS, manualHours: 5 } });
    expect(by(slow, "manual").ownerHours.value).toBe(by(slow, "manual").manualSteps.length * 5);
  });
});

describe("Scenario planning: recommendation", () => {
  it("recommends the cheapest strategy that fits budget and hours, and says why", () => {
    const s = build();
    const rec = by(s, s.recommended!);
    expect(rec.fitsBudget && rec.fitsHours).toBe(true);
    for (const o of s.strategies.filter((x) => x.fitsBudget && x.fitsHours)) expect(rec.maxCostUsd.value!).toBeLessThanOrEqual(o.maxCostUsd.value!);
    expect(s.why).toContain(rec.label);
  });

  it("with no budget for agents, recommends doing it yourself only if your hours allow", () => {
    expect(build({ budgetUsd: 0.1, maxOwnerHours: 40 }).recommended).toBe("manual");
    const none = build({ budgetUsd: 0.1, maxOwnerHours: 1 });
    expect(none.recommended).toBeNull();
    expect(none.why).toMatch(/No strategy fits/);
  });

  it("returns nothing when there is nothing to compare", () => {
    expect(recommend([]).id).toBeNull();
  });

  it("refuses objectives the planner refuses", () => {
    const r = buildScenario({ ...INPUT, objective: "" }, [], NOW);
    expect(r.ok).toBe(false);
  });

  it("lists sensitive actions in the objective as held for you, not planned", () => {
    const s = build({ objective: "Write a launch plan and email all customers about the candle sale" });
    expect(s.held).toContain("Contacting customers");
  });
});

describe("Scenario planning: export", () => {
  it("exports a Markdown report with assumptions, the comparison, the recommendation and the steps", () => {
    const s = build();
    const md = scenarioMarkdown(s, INPUT, "2026-11-30 5:00 PM");
    expect(md).toMatch(/^# Scenario: Research the candle market/);
    expect(md).toContain("## Assumptions");
    expect(md).toContain("| Manual | 0 |");
    expect(md).toContain(s.why);
    expect(md).toContain("nothing was run");
    expect(md.match(/^- .* · cap \$/gm)).toHaveLength(s.plan.tasks.length);
  });
});
