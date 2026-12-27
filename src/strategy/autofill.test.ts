import { describe, expect, it } from "vitest";
import { amountIn, closestEarlier, guessObjective, learnable } from "./autofill";
import { LIFE_STRATEGY_SEEDS, type StrategySeed } from "./seeds";
import { createdSeed } from "./stored";
import { MAX_SUGGESTIONS, objectiveSuggestions } from "./suggestions";
import { LIFE_DOMAIN_IDS } from "./types";

const made = (code: string, title: string, o: Partial<StrategySeed> = {}): StrategySeed => ({
  ...createdSeed(code, { domain: "career", title, description: null, priority: "critical", progressMethod: "verified_measurement", metricUnit: "count", targetValue: 5, baselineValue: null, targetDate: null, budgetUsd: null }),
  id: "8b688270-0000-4000-8000-000000000012",
  ownerConfirmedAt: "2026-12-26T08:00:00Z",
  ...o,
});

describe("autofill from the objective's words", () => {
  it("reads amounts, but not years", () => {
    expect(amountIn("Reach $1,000 a month")).toBe(1000);
    expect(amountIn("Save 2.5k by June")).toBe(2500);
    expect(amountIn("Publish three case studies by 2027")).toBe(3);
    expect(amountIn("Launch the shop in 2027")).toBeNull();
  });
  it("tells money, counts, hours, rates, projects and personal goals apart", () => {
    expect(guessObjective("Reach $1,000 in Benjaire sales")).toMatchObject({ progressMethod: "verified_measurement", metricUnit: "usd", targetValue: 1000, priority: "high", domain: "business" });
    expect(guessObjective("Send 5 job applications a week")).toMatchObject({ metricUnit: "count", targetValue: 5, domain: "career" });
    expect(guessObjective("Get 10 hours a week back")).toMatchObject({ metricUnit: "hours", targetValue: 10 });
    expect(guessObjective("Lift the Etsy conversion rate to 3%")).toMatchObject({ metricUnit: "percent", targetValue: 3 });
    expect(guessObjective("Finish the AWS certification")).toMatchObject({ progressMethod: "milestones", metricUnit: null, targetValue: null, domain: "career" });
    expect(guessObjective("Travel with family twice")).toMatchObject({ progressMethod: "owner_confirmation", domain: "lifestyle" });
    expect(guessObjective("Hmm")).toBeNull();
    expect(guessObjective("Something vague here")).toBeNull();
  });
  it("learns from objectives already set up, and says which one it followed", () => {
    const earlier = made("LS-012", "Publish AI engineering case studies");
    const g = guessObjective("Publish two more AI engineering case studies", [...LIFE_STRATEGY_SEEDS, earlier]);
    expect(g).toMatchObject({ learnedFrom: "LS-012", progressMethod: "verified_measurement", metricUnit: "count", targetValue: 2, priority: "critical", domain: "career" });
    expect(g!.reason).toContain("LS-012");
    // Without that earlier one, the plain rule decides (publish = a project, no priority).
    expect(guessObjective("Publish two more AI engineering case studies")).toMatchObject({ learnedFrom: null, priority: null });
  });
  it("never learns from drafts or placeholder wording", () => {
    expect(learnable(LIFE_STRATEGY_SEEDS)).toEqual([]);
    expect(closestEarlier("Career goal 1", [made("LS-012", "Career goal 1")])).toBeNull();
    expect(closestEarlier("Publish case studies", [made("LS-012", "Publish case studies", { status: "proposed" })])).toBeNull();
  });
});

describe("suggestions for each area", () => {
  it("gives every area up to three, each with a source", () => {
    for (const d of LIFE_DOMAIN_IDS) {
      const list = objectiveSuggestions(d, LIFE_STRATEGY_SEEDS);
      expect(list.length, d).toBeGreaterThan(0);
      expect(list.length).toBeLessThanOrEqual(MAX_SUGGESTIONS);
      for (const s of list) expect(s.source.length, s.id).toBeGreaterThan(10);
    }
  });
  it("puts drafts first, and a draft opens its row instead of filling the form", () => {
    const career = objectiveSuggestions("career", LIFE_STRATEGY_SEEDS);
    expect(career[0]).toMatchObject({ kind: "draft", fill: null });
  });
  it("offers Benjaire objectives no confirmed objective measures, and finished missions without one", () => {
    const seeds = LIFE_STRATEGY_SEEDS.map((s) => (s.domain === "business" ? { ...s, status: "active" as const } : s));
    const list = objectiveSuggestions("business", seeds, [
      { code: "ATLAS-012", title: "Product page refresh", state: "COMPLETED", goalId: null, mode: "live", tasks: [{ department: "business_operations" } as never] },
      { code: "ATLAS-015", title: "Linked one", state: "COMPLETED", goalId: "g", mode: "dry_run", tasks: [{ department: "business_operations" } as never] },
    ]);
    const covered = new Set(seeds.filter((s) => s.status === "active").flatMap((s) => s.linkedObjectiveIds));
    for (const s of list.filter((x) => x.kind === "benjaire")) expect(covered.has(s.ref!)).toBe(false);
    expect(list.some((s) => s.ref === "ATLAS-015")).toBe(false);
    expect(list.every((s) => s.fill)).toBe(true);
  });
  it("falls back to the focus list where nothing is recorded", () => {
    const impact = objectiveSuggestions("impact", LIFE_STRATEGY_SEEDS);
    expect(impact.every((s) => s.kind === "focus")).toBe(true);
  });
});
