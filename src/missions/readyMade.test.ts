import { describe, expect, it } from "vitest";
import { readyMade } from "./readyMade";
import { planMission, validateMissionRequest } from "./planner";

describe("ready-made missions in the New mission form", () => {
  const all = readyMade();
  it("lists Passion Product first, then the other ready-made missions", () => {
    expect(all.map((r) => r.template)).toEqual(["PASSION-001", "ATLAS-001", "WEB-001"]);
    expect(all.map((r) => r.label)).toEqual(["Passion Product 001 (Etsy)", "Benjaire AI Product Launch", "Website improvement"]);
  });
  it("shows the plan's shape and where it stops for Khaneil", () => {
    const p = all[0];
    expect(p.headline).toBe("4 departments · 9 steps · you decide once");
    expect(p.outline.filter((x) => x.gate).map((x) => x.text)).toEqual(["You decide: Pick the product and confirm it's copyright-safe"]);
    expect(p.outline[0].text).toMatch(/Research demand.*·.*Compare existing listings.*·.*buyer reviews/);
    expect(all[1].headline).toMatch(/you decide twice$/);
  });
  it("fills a request the planner accepts as that template", () => {
    for (const r of all) {
      const v = validateMissionRequest({ objective: r.objective, title: r.title, budgetUsd: r.budgetUsd, template: r.template }, Date.parse("2026-12-10T12:00:00Z"));
      if (!v.ok) throw new Error(v.problems.join(" "));
      const p = planMission(v.value);
      expect(p.ok && p.value.plan.template).toBe(r.template);
    }
  });
});
