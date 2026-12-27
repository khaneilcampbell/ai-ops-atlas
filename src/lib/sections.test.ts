import { describe, expect, it } from "vitest";
import type { View } from "../state";
import { SECTIONS, SIDEBAR_SECTIONS, sectionEntry, sectionOf, tabOf } from "./sections";

const ALL: View[] = ["overview", "workflows", "tasks", "business", "agents", "automations", "repos", "map", "projects", "grid", "activity", "intel", "review", "usage", "api-costs", "api-github", "intel-api", "settings", "preferences", "guide", "life-strategy", "explorer", "studio", "cloud", "production", "library"];

describe("sidebar sections", () => {
  it("lists the sidebar sections with their pages in order", () => {
    expect(SIDEBAR_SECTIONS.map((s) => [s.label, s.tabs.map((t) => t.label)])).toEqual([
      ["Projects", ["Projects"]],
      ["Compass", ["Atlas Compass"]],
      ["Agents", ["Agents"]],
      ["Auto", ["Automations"]],
      ["Tasks", ["Tasks"]],
      // ATLAS-UX-004B (Khaneil picked design A, 2026-12-24): Library between Tasks and Intel.
      ["Library", ["Library"]],
      ["Intel", ["Explorer", "Overview", "Intelligence", "Engineering Review", "Production", "Repositories", "Cloud", "Activity", "API"]],
      ["Grid", ["Grid"]],
      ["Settings", ["Connections", "Preferences", "Atlas Studio"]],
    ]);
  });

  it("gives every view exactly one home, so old links and saved views still land", () => {
    for (const v of ALL) expect(sectionOf(v).tabs.some((t) => t.view === tabOf(v))).toBe(true);
    const placed = SECTIONS.flatMap((s) => s.tabs.map((t) => t.view));
    expect(new Set(placed).size).toBe(placed.length);
  });

  it("keeps Workflow Intelligence under Mission Control, Task Center on its own and Activity under Intel", () => {
    expect(["overview", "workflows"].map((v) => sectionOf(v as View).id)).toEqual(["overview", "overview"]);
    expect(sectionOf("tasks").id).toBe("tasks");
    expect(sectionOf("activity").id).toBe("intel");
    expect(tabOf("workflows")).toBe("overview");
  });

  it("keeps Mission to one page; the deleted Command Center and Career Studio pages are gone (2026-12-21)", () => {
    expect(SECTIONS.find((s) => s.id === "overview")!.tabs.map((t) => t.view)).toEqual(["overview"]);
    const placed = SECTIONS.flatMap((s) => s.tabs.map((t) => t.view as string));
    expect(placed).not.toContain("command-center");
    expect(placed).not.toContain("career-studio");
    expect(sectionOf("command-center" as View).id).toBe("map");
  });

  it("maps the old standalone entries to their new parent", () => {
    expect(sectionOf("repos").id).toBe("intel");
    expect(sectionOf("usage").id).toBe("intel");
    expect(tabOf("usage")).toBe("intel-api");
    expect(sectionOf("automations").id).toBe("automations");
    // Hub (the Workspace page) was removed 2026-12-17; an old saved "workspace" view opens the Map.
    expect(SECTIONS.some((s) => s.id === "workspace")).toBe(false);
    expect(sectionOf("workspace" as View).id).toBe("map");
    // Older links to "settings" open Connections, where the GitHub token and keys live.
    expect(SECTIONS.find((s) => s.id === "settings")!.tabs.find((t) => t.view === "settings")!.label).toBe("Connections");
  });

  it("keeps the API pages under Intel → API, including the old GitHub requests link", () => {
    for (const v of ["usage", "api-costs", "api-github"] as View[]) {
      expect(sectionOf(v).id).toBe("intel");
      expect(tabOf(v)).toBe("intel-api");
    }
  });

  it("keeps the Projects list in the sidebar and the city Map in the top switch", () => {
    expect(sectionOf("projects").id).toBe("projects");
    expect(SIDEBAR_SECTIONS.some((s) => s.id === "map")).toBe(false);
  });

  it("falls back to Projects for a view it does not know", () => {
    expect(sectionOf("not-a-view" as View).id).toBe("map");
  });

  it("reopens a section on its last tab, else its first", () => {
    const intel = SECTIONS.find((s) => s.id === "intel")!;
    expect(sectionEntry(intel, {})).toBe("explorer");
    expect(sectionEntry(intel, { intel: "repos" })).toBe("repos");
    expect(sectionEntry(intel, { intel: "agents" })).toBe("explorer");
  });
});
