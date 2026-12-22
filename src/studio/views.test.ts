import { describe, expect, it } from "vitest";
import { SIDEBAR_IDS, validateNav, visibleSidebar, resolveNav, DEFAULT_NAV } from "./navigation";
import { currentView, navForView, WORKSPACE_VIEWS } from "./views";
import { SECTIONS } from "../lib/sections";

describe("workspace views", () => {
  it("are plain Studio layouts: only order and hidden, nothing that can grant or run", () => {
    for (const v of WORKSPACE_VIEWS) {
      const nav = navForView(v);
      const check = validateNav(nav);
      expect(check.ok, v.id).toBe(true);
      // Permission invariance: a view carries no keys beyond the Studio schema.
      for (const item of nav.sidebar) for (const k of Object.keys(item)) expect(["id", "hidden"]).toContain(k);
      expect(Object.keys(nav).sort()).toEqual(["sidebar", "version"]);
    }
  });

  it("match the approved left panes, with Settings last", () => {
    const shown = (id: string) => visibleSidebar(navForView(WORKSPACE_VIEWS.find((v) => v.id === id)!)).map((s) => s.label);
    expect(shown("executive")).toEqual(["Compass", "Agents", "Tasks", "Auto", "Projects", "Settings"]);
    expect(shown("operator")).toEqual(["Tasks", "Agents", "Auto", "Projects", "Intel", "Settings"]);
    expect(shown("engineer")).toEqual(["Intel", "Grid", "Projects", "Auto", "Tasks", "Agents", "Settings"]);
  });

  it("never list Map, Mission Control or Business in the left pane (they stay in the top switch)", () => {
    for (const v of WORKSPACE_VIEWS) for (const s of visibleSidebar(navForView(v))) expect(["map", "overview", "business"]).not.toContain(s.id);
  });

  it("keep every section reachable: hidden ones are still in the layout, for All", () => {
    for (const v of WORKSPACE_VIEWS) {
      const ids = resolveNav(navForView(v)).map((i) => i.section.id).sort();
      expect(ids).toEqual([...SIDEBAR_IDS].sort());
    }
  });

  it("open on pages that exist", () => {
    const views = SECTIONS.flatMap((s) => s.tabs.map((t) => t.view));
    for (const v of WORKSPACE_VIEWS) expect(views).toContain(v.firstPage);
  });

  it("are recognized from the saved layout, and a hand-made layout is none of them", () => {
    for (const v of WORKSPACE_VIEWS) expect(currentView(navForView(v))).toBe(v.id);
    expect(currentView(DEFAULT_NAV)).toBe("classic");
    expect(currentView({ version: 1, sidebar: [{ id: "grid", hidden: true }] })).toBeNull();
  });
});
