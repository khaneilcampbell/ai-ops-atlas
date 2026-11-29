import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { buildCatalog } from "../catalog/parse";
import { CORE_MODULES, MODULE_TYPE_LIST, MODULE_TYPE_SOURCE, MODULE_TYPES, isModuleType, moduleAvailability } from "./catalog";
import { buildingInstance, buildingInstances, instancesOf, landmarkInstances, moduleHealth, workspaceBuildings } from "./instances";
import { AGENCY_KEY, AGENCY_NAME } from "../views/map3d/marketingAgencyPlan";
import { MALL_KEY } from "../views/map3d/mallPlan";
import { DEALERSHIP_KEY } from "../views/map3d/dealershipPlan";
import { ATLAS_STATION_KEY } from "../views/map3d/hillsCommunityPlan";
import { LOOP_STATIONS } from "../views/map3d/perimeterRailPlan";
import { GITHUB_TOWER } from "../views/map3d/githubTowerPlan";
import { airportBuilding, airportBuildingKey } from "../views/map3d/airportBuildings";
import { financialBrand } from "../views/map3d/financialBrands";
import { financialKey } from "../views/map3d/financialPlan";
import { LANDMARK_MODULES, WORKSPACE, isEntitled, type AtlasWorkspace } from "./workspace";
import { MODULE_TYPE_IDS } from "./types";

describe("module catalog", () => {
  it("defines each module type exactly once", () => {
    expect(MODULE_TYPE_SOURCE.map((t) => t.id).sort()).toEqual([...MODULE_TYPE_IDS].sort());
    expect(MODULE_TYPE_LIST).toHaveLength(16);
    for (const id of CORE_MODULES) expect(MODULE_TYPES[id]).toBeDefined();
  });

  it("backs every available capability with code that exists", () => {
    for (const t of MODULE_TYPE_LIST) {
      expect(new Set(t.capabilities.map((c) => c.id)).size, t.id).toBe(t.capabilities.length);
      for (const c of t.capabilities.filter((c) => c.state === "available")) {
        const file = c.evidence?.split(" ")[0] ?? "";
        expect(existsSync(file), `${t.id}.${c.id}: ${c.evidence}`).toBe(true);
      }
    }
  });

  it("never names a workspace or business in a platform module", () => {
    expect(JSON.stringify(MODULE_TYPE_LIST)).not.toMatch(/benjaire|khaneil|\bkc\b/i);
  });

  it("gives planned modules no views or actions", () => {
    for (const t of MODULE_TYPE_LIST.filter((t) => moduleAvailability(t) === "planned")) {
      expect(t.views, t.id).toEqual([]);
      expect(t.actions, t.id).toEqual([]);
    }
  });

  it("works out availability from the capabilities", () => {
    expect(moduleAvailability(MODULE_TYPES["agent-operations-center"])).toBe("available");
    expect(moduleAvailability(MODULE_TYPES["workflow-automation-plant"])).toBe("available");
    expect(moduleAvailability(MODULE_TYPES["business-operations-hq"])).toBe("partial");
    expect(moduleAvailability(MODULE_TYPES["infrastructure-control-tower"])).toBe("available");
    expect(MODULE_TYPES["finance-analytics-tower"].capabilities.find((c) => c.id === "caps")?.state).toBe("available");
    expect(moduleAvailability(MODULE_TYPES["model-intelligence-lab"])).toBe("partial");
    // Every module now has at least one built capability; one with none still reads planned.
    expect(moduleAvailability({ capabilities: [{ id: "evals", label: "Evaluations", state: "planned" }] })).toBe("planned");
    expect(moduleAvailability(MODULE_TYPES["security-operations-center"])).toBe("partial");
    expect(isModuleType("business-operations-hq")).toBe(true);
    expect(isModuleType("Benjaire HQ")).toBe(false);
  });
});

describe("building instances", () => {
  const instances = buildingInstances(catalog);

  it("keeps every building's id, name and district exactly as the manifest has them", () => {
    expect(instances.map((i) => [i.id, i.name])).toEqual(catalog.projects.map((p) => [p.id, p.name]));
    expect(instances.find((i) => i.id === "ai-ops-atlas")).toMatchObject({ name: "Atlas Command Center", organization: "Atlas", districtId: "ai-operations", moduleType: "atlas-command-center", enabled: true });
  });

  it("separates the workspace's building name from its platform module", () => {
    // Khaneil, 2026-11-24: Business Operations HQ, its own building in the Financial District corner, linked
    // to Benjaire's project; Benjaire's own tower keeps its id and agents but houses no module.
    const hq = workspaceBuildings(catalog).find((i) => i.id === "business-operations-hq")!;
    expect(hq).toMatchObject({ name: "Business Operations Center", organization: "Benjaire", moduleType: "business-operations-hq", moduleProvenance: "declared", enabled: true, linked: { projectId: "benjaire-site" } });
    expect(MODULE_TYPES[hq.moduleType!].name).toBe("Business Operations Center");
    expect(instances.find((i) => i.id === "benjaire-site")).toMatchObject({ name: "Business Operations Tower", moduleType: null });
  });

  it("leaves buildings without a module as personal buildings, and switches on modules with a working capability", () => {
    const portfolio = catalog.projects.find((p) => p.id === "portfolio-site")!;
    expect(buildingInstance({ ...portfolio, module: undefined }, catalog)).toMatchObject({ moduleType: null, moduleProvenance: "none", enabled: false });
    // Khaneil gave Portfolio Web Studio the Development & Repository Hub module (2026-11-17).
    expect(instances.find((i) => i.id === "portfolio-site")).toMatchObject({ moduleType: "development-repository-hub", moduleProvenance: "declared" });
    expect(instances.find((i) => i.id === "soc-lab")).toMatchObject({ moduleType: "security-operations-center", enabled: true });
  });

  it("reports health as unknown until telemetry is connected", () => {
    expect(new Set(instances.map((i) => i.health))).toEqual(new Set(["unknown"]));
    expect([moduleHealth("good"), moduleHealth("warn"), moduleHealth("bad"), moduleHealth("unknown"), moduleHealth(undefined)]).toEqual(["healthy", "warning", "critical", "unknown", "unknown"]);
  });

  it("lets another workspace use the same module under its own name, and rejects unknown modules", () => {
    const yaml = (id: string, name: string, module: string) => `schema: atlas/v2\nproject:\n  id: ${id}\n  name: ${name}\n  status: active\n  repository: acme/${id}\n  module: ${module}\n`;
    const { catalog: other, issues } = buildCatalog({ "a.yaml": yaml("acme-hq", "Acme HQ", "business-operations-hq"), "b.yaml": yaml("acme-x", "Acme X", "made-up-module") });
    expect(buildingInstances(other).map((i) => [i.name, i.moduleType])).toEqual([["Acme HQ", "business-operations-hq"], ["Acme X", null]]);
    expect(issues.map((i) => i.message).join()).toMatch(/must be one of/);
  });

  it("houses each module in the building named for it, keeping the map's own ids", () => {
    const all = workspaceBuildings(catalog);
    const home = (t: string) => instancesOf(all, t as never).map((i) => i.name);
    expect(home("atlas-command-center")).toEqual(["Atlas Command Center"]);
    expect(home("business-operations-hq")).toEqual(["Business Operations Center"]);
    expect(home("agent-operations-center")).toEqual(["Agent Operations Center"]);
    expect(home("commerce-product-marketplace")).toEqual(["Product & Growth Tower", "Product Marketplace"]);
    expect(home("security-operations-center")).toEqual(["Security & Infrastructure Center"]);
    expect(home("growth-marketing-studio")).toEqual(["Product & Growth Studio"]);
    expect(home("workflow-automation-plant")).toEqual(["Workflow Automation Hub"]);
    expect(home("data-intelligence-center")).toEqual(["Data Intelligence Center"]);
    expect(home("finance-analytics-tower")).toEqual(["Financial Operations Tower", "Investment Operations Center", "Business Finance Center"]);
    expect(home("identity-governance-tower")).toEqual(["Governance & Compliance Center"]);
    expect(home("infrastructure-control-tower")).toEqual(["Ironwood Hall"]);
    expect(home("integration-exchange")).toEqual(["Vendor & Supplier Hub"]);
    expect(home("observability-center")).toEqual(["Atlas Airport Control Tower", "Atlas Airport Operations Office"]);
    // Nov 25: the Development & Repository Hub moved with the AI Engineering & Research Center to AI Engineering Center.
    expect(home("development-repository-hub")).toContain("AI Engineering Center");
    expect(all.find((i) => i.id === GITHUB_TOWER.projectId)?.moduleType ?? null).toBeNull();
    expect(home("model-intelligence-lab")).toEqual(["Atlas Airport Cargo Hangar"]);
    expect(home("knowledge-repository")).toEqual(["Atlas Command Center", "Knowledge & Research Center"]);
    expect(all.filter((i) => i.districtId === null).map((i) => i.id)).toEqual(LANDMARK_MODULES.map((l) => l.id));
    // Modules are placed in their buildings and switched on once a capability is built.
    expect(all.find((i) => i.id === "atlas-marketplace")).toMatchObject({ moduleType: "commerce-product-marketplace", enabled: true });
    expect(all.find((i) => i.id === "airport-building:cargo")).toMatchObject({ moduleType: "model-intelligence-lab", enabled: true });
    expect(all.find((i) => i.id === "benjaire-marketing")).toMatchObject({ moduleType: "growth-marketing-studio", enabled: true, organization: "Benjaire" });
  });

  it("ties each landmark to the map's own key and name, so a rename on the map fails here", () => {
    const named = Object.fromEntries(LANDMARK_MODULES.map((l) => [`service:${l.id}`, l.name]));
    expect(named[AGENCY_KEY]).toBe(AGENCY_NAME);
    expect(named[MALL_KEY]).toBe("Atlas Marketplace");
    expect(named[DEALERSHIP_KEY]).toBe("Vantor Motors");
    expect(named[ATLAS_STATION_KEY]).toBe(LOOP_STATIONS.find((s) => s.id === ATLAS_STATION_KEY)!.name);
    expect(named[airportBuildingKey("operations")]).toBe(airportBuilding("operations")!.name);
    for (const id of ["banks", "records", "investments", "residence", "business-finance", "financial-planning"]) expect(named[financialKey(id)], id).toBe(financialBrand(id)!.name);
    expect(named[airportBuildingKey("cargo")]).toBe(airportBuilding("cargo")!.name);
  });
});

describe("workspace configuration", () => {
  it("gives every module type at least one building in this workspace (Khaneil, 2026-11-10)", () => {
    const housed = new Set(workspaceBuildings(catalog).map((b) => b.moduleType));
    expect(MODULE_TYPE_LIST.filter((t) => !housed.has(t.id)).map((t) => t.id)).toEqual([]);
  });

  it("keeps this install's landmark names in the workspace, not in the module catalog", () => {
    expect(WORKSPACE.landmarks).toBe(LANDMARK_MODULES);
    expect(WORKSPACE.entitlements).toBe("all");
    expect(workspaceBuildings(catalog).filter((b) => b.enabled).length).toBeGreaterThan(0);
  });

  it("switches off modules a workspace is not entitled to, without renaming or moving buildings", () => {
    const limited: AtlasWorkspace = { ...WORKSPACE, entitlements: ["business-operations-hq"] };
    const all = workspaceBuildings(catalog, limited);
    expect(all.map((b) => [b.id, b.name, b.moduleType])).toEqual(workspaceBuildings(catalog).map((b) => [b.id, b.name, b.moduleType]));
    expect(all.filter((b) => b.enabled).map((b) => b.moduleType)).toEqual(["business-operations-hq"]);
    expect(isEntitled(limited, "atlas-command-center")).toBe(false);
    expect(isEntitled(WORKSPACE, null)).toBe(false);
  });

  it("lets another workspace bring its own landmark names for the same modules", () => {
    const acme: AtlasWorkspace = { id: "acme", name: "Acme", entitlements: "all", landmarks: [{ id: "acme-ops", name: "Acme Ops Floor", moduleType: "agent-operations-center" }] };
    expect(landmarkInstances(acme)).toMatchObject([{ id: "acme-ops", name: "Acme Ops Floor", moduleType: "agent-operations-center", enabled: true }]);
  });
});
