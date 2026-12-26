import { describe, expect, it } from "vitest";
import { readyMade } from "./readyMade";
import { planMission, validateMissionRequest } from "./planner";

describe("ready-made missions in the New mission form", () => {
  const all = readyMade();
  it("lists Path to First Revenue (Passion Product) first, then the other ready-made missions", () => {
    expect(all.map((r) => r.template)).toEqual(["PASSION-001", "ATLAS-001", "WEB-001", "OPS-001", "CLOUD-001", "PRODUCT-INTEL-001", "OPS-CREW-001", "ENG-REPO-001", "EXEC-001"]);
    expect(all.map((r) => r.label)).toEqual(["Benjaire · Path to First Revenue", "Benjaire AI Product Launch", "Website improvement", "Autonomous IT Operations Intelligence (synthetic incident)", "Operation Cloud Independence", "Operation Product Intelligence", "Operation Crew Health", "Repository health report", "Operation Market-to-Product"]);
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
  it("offers Samuel's repository health report on the Oracle worker (Khaneil's card 2026-12-21), no decision gates", () => {
    const r = all.find((x) => x.template === "ENG-REPO-001")!;
    expect(r.headline).toBe("2 departments · 3 steps · no decisions after you start it");
    expect(r.budgetUsd).toBe(0.25);
    expect(r.objective).toContain("khaneilcampbell/ai-ops-atlas");
    expect(validateMissionRequest({ objective: r.objective, title: r.title, mode: "live", budgetUsd: r.budgetUsd }, Date.parse("2026-12-21T12:00:00Z")).ok).toBe(true);
  });
  it("offers Operation Cloud Independence: Andre's review on the Oracle worker, no decision gates, $0 work", () => {
    const c = all.find((r) => r.template === "CLOUD-001")!;
    expect(c.headline).toBe("2 departments · 3 steps · no decisions after you start it");
    expect(c.outline.map((x) => x.text)[0]).toBe("Review Atlas's operational readiness on the cloud worker");
  });
  it("offers Operation Market-to-Product (Khaneil's card 2026-12-22): Firecrawl reads and a browser check, no decision gates, drafts only", () => {
    const r = all.find((x) => x.template === "EXEC-001")!;
    expect(r.headline).toBe("4 departments · 6 steps · no decisions after you start it");
    expect(r.budgetUsd).toBe(1.5);
    expect(r.outline.some((x) => x.gate)).toBe(false);
    expect(r.outline[0].text).toMatch(/Read named public marketplace pages.*·.*sandboxed browser/);
    expect(r.outline.at(-1)!.text).toMatch(/Nothing is published, bought, sent or merged/);
  });
  it("offers both CrewAI crews on the Oracle worker with no decision gates", () => {
    for (const t of ["PRODUCT-INTEL-001", "OPS-CREW-001"]) {
      const c = all.find((r) => r.template === t)!;
      expect(c.headline, t).toBe("2 departments · 3 steps · no decisions after you start it");
      expect(c.outline.some((x) => x.gate), t).toBe(false);
    }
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
