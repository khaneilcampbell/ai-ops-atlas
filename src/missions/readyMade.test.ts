import { describe, expect, it } from "vitest";
import { readyMade } from "./readyMade";
import { planMission, validateMissionRequest } from "./planner";

describe("ready-made missions in the New mission form", () => {
  const all = readyMade();
  it("lists Path to First Revenue (Passion Product) first, then the other ready-made missions", () => {
    expect(all.map((r) => r.template)).toEqual(["PASSION-001", "ATLAS-001", "WEB-001", "OPS-001"]);
    expect(all.map((r) => r.label)).toEqual(["Benjaire · Path to First Revenue", "Benjaire AI Product Launch", "Website improvement", "Autonomous IT Operations Intelligence (synthetic incident)"]);
  });
  it("shows the plan's shape and where it stops for Khaneil", () => {
    const p = all[0];
    expect(p.headline).toBe("4 departments · 16 steps · you decide 4 times");
    expect(p.outline.filter((x) => x.gate).map((x) => x.text)).toEqual(["You decide: Confirm the business requirements for a first product", "You decide: Confirm the shortlist is copyright-safe before any numbers", "You decide: Pick the product to launch, or stop here", "You decide: Approve the listing draft, then make the file and listing images"]);
    expect(p.outline[0].text).toBe("You decide: Confirm the business requirements for a first product");
    expect(p.outline[1].text).toBe("Shortlist product opportunities with demand evidence");
    expect(p.outline[2].text).toMatch(/Compare existing listings.*·.*customer inquiries/);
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
