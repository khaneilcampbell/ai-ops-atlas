import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { WORKSPACE, hostOf, housedIn, onMapKey, parseWorkspace } from "./workspace";
import { buildingForSelection, landmarkModuleStatus } from "./lookup";
import type { ManifestIssue } from "../catalog/types";
import { financialKey } from "../views/map3d/financialPlan";

// Khaneil, 2026-11-24: eight core buildings hold the modules. The other buildings stay on the map
// but house no module for now (workspace.yaml `merged`); nothing is deleted.
const CORE = ["project:ai-ops-atlas", "project:intelligence-hub", "service:atlas-station", "service:ai-engineering-center", "project:portfolio-site", "service:business-operations-hq", "service:benjaire-marketing", "project:soc-lab"];

describe("eight core buildings", () => {
  it("groups every other building with a core building or Atlas Commons, and never a core building itself", () => {
    for (const h of new Set(Object.values(WORKSPACE.merged ?? {}))) expect([...CORE, "service:atlas-commons"]).toContain(h);
    for (const k of [...CORE, "service:atlas-commons", "service:logistics-airport", financialKey("circa")]) expect(hostOf(k), k).toBeUndefined();
    expect(housedIn("service:business-operations-hq")).toEqual(expect.arrayContaining(["project:benjaire-site", financialKey("banks"), financialKey("insurance"), financialKey("budget"), financialKey("records"), "service:atlas-galleria", "service:supplier-hub"]));
    // Nov 25: the AI Engineering & Research Center's work moved to AI Engineering Center; the old building is a filler grouped with it.
    expect(housedIn("service:ai-engineering-center")).toEqual([financialKey("financial-planning"), "service:airport-building:cargo", "project:github-profile"]);
    expect(housedIn("project:github-profile")).toEqual([]);
    expect(onMapKey("project:github-profile")).toBe("service:ai-engineering-center");
    expect(housedIn("service:benjaire-marketing")).toEqual(["service:atlas-marketplace", "project:commerce-pipeline"]);
    expect(housedIn("project:soc-lab")).toEqual(["service:bmw-dealership", "service:airport-building:operations"]);
    expect(onMapKey("project:benjaire-site")).toBe("service:business-operations-hq");
  });

  it("gives a grouped building no module of its own, while core buildings keep theirs", () => {
    expect(buildingForSelection({ kind: "project", id: "commerce-pipeline" }, catalog)).toBeUndefined();
    expect(buildingForSelection({ kind: "project", id: "benjaire-site" }, catalog)).toBeUndefined();
    expect(landmarkModuleStatus("financial:banks")).toBeUndefined();
    // Khaneil, 2026-11-24: Business Operations HQ has its own building; the Galleria that held it houses no module now.
    expect(buildingForSelection({ kind: "service", id: "business-operations-hq" }, catalog)?.moduleType).toBe("business-operations-hq");
    expect(buildingForSelection({ kind: "service", id: "atlas-galleria" }, catalog)).toBeUndefined();
    expect(buildingForSelection({ kind: "service", id: "benjaire-marketing" }, catalog)?.moduleType).toBe("growth-marketing-studio");
  });

  it("keeps every grouped building's data: catalog project, agents and module assignment", () => {
    expect(catalog.projects.some((p) => p.id === "commerce-pipeline")).toBe(true);
    expect(catalog.agents.some((a) => a.projectId === "commerce-pipeline")).toBe(true);
    for (const id of ["atlas-marketplace", "business-operations-hq", "bmw-dealership", "financial:records", "financial:banks", "financial:residence"]) expect(WORKSPACE.landmarks.some((l) => l.id === id), id).toBe(true);
  });

  it("rejects a bad merged entry without dropping the rest", () => {
    const issues: ManifestIssue[] = [];
    const ws = parseWorkspace("w.yaml", `schema: atlas/workspace-v1\nworkspace: { id: a, name: A }\nmerged:\n  "service:x": "project:host"\n  "service:y": "service:x"\n  "bad": "project:host"\n  "project:self": "project:self"\n`, issues);
    expect(ws.merged).toEqual({ "service:x": "project:host" });
    expect(issues).toHaveLength(3);
  });
});
