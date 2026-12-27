import { describe, expect, it } from "vitest";
import { PAGE_TABS } from "./Agents";
import { SECTIONS } from "../lib/sections";
import { STRATEGY_PAGES } from "../strategy/commands";
import { MODULE_TYPE_LIST } from "../modules/catalog";
import { AGENTS_TAB_PLACEMENT, COMPASS_PAGE_PLACEMENT, HOMES, VIEW_PLACEMENT, allPlacements, currentNavCounts, proposedNavCounts } from "../lib/navPlan";

// ATLAS-UX-004A: every page, tab and building destination has a planned home, so a later
// navigation change can't drop a capability without this test saying so.

describe("feature placement matrix", () => {
  const all = allPlacements();
  const homes = new Set(HOMES.map((h) => h.id));

  it("plans a home for every page a section shows", () => {
    for (const s of SECTIONS) for (const t of s.tabs) expect(VIEW_PLACEMENT[t.view], t.view).toBeTruthy();
  });

  it("plans a home for every Agents and Automations tab the page draws", () => {
    for (const t of PAGE_TABS) {
      const planned = (["agents", "automations"] as const).filter((k) => AGENTS_TAB_PLACEMENT[`${k}:${t.id}` as keyof typeof AGENTS_TAB_PLACEMENT]);
      expect(planned.length, t.id).toBeGreaterThan(0);
    }
  });

  it("plans a home for every Compass page", () => {
    for (const p of STRATEGY_PAGES) expect(COMPASS_PAGE_PLACEMENT[`compass:${p}`], p).toBeTruthy();
  });

  it("sends every building's pages to a planned home, so the city keeps leading somewhere", () => {
    for (const m of MODULE_TYPE_LIST) for (const v of m.views) expect(VIEW_PLACEMENT[v], `${m.id} -> ${v}`).toBeTruthy();
  });

  it("uses only the proposed homes, and every merge names an entry that exists", () => {
    for (const [k, p] of Object.entries(all)) {
      expect(homes.has(p.home), k).toBe(true);
      expect(p.source.trim(), `${k} needs its source of truth`).not.toBe("");
      expect(p.navIds.length, `${k} needs the ids that must keep working`).toBeGreaterThan(0);
      if (p.treatment === "consolidate" && p.mergeWith) expect(all[p.mergeWith], `${k} merges into ${p.mergeWith}`).toBeTruthy();
    }
  });

  it("keeps the city, Needs you, the update button and the emergency stop's page out of Advanced", () => {
    expect(VIEW_PLACEMENT.map.home).toBe("city");
    expect(all["overlay:needs-you"].home).toBe("today");
    expect(all["header:update"].treatment).toBe("retain");
    expect(VIEW_PLACEMENT.production.home).toBe("health");
  });

  it("records today's counts and the proposed ones", () => {
    // UX-004B added Library to the sidebar (8 → 9), as Khaneil picked.
    expect(currentNavCounts()).toEqual({ topSwitch: 3, sidebar: 9, primary: 12, sectionTabs: 12, pageTabs: 41 });
    const p = proposedNavCounts();
    expect(p.sidebar).toBe(6);
    expect(p.everydayTabs).toBeLessThan(currentNavCounts().pageTabs / 2);
  });
});
