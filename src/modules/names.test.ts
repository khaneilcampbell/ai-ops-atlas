import { describe, expect, it } from "vitest";
import { ISC_KEY } from "../views/map3d/innovationCenterPlan";
import { AIENG_KEY } from "../views/map3d/aiEngineeringPlan";
import { catalog } from "../catalog";
import type { ManifestIssue } from "../catalog/types";
import { buildingPlaque } from "../views/map3d/plaques";
import { AGENCY_KEY, AGENCY_NAME } from "../views/map3d/marketingAgencyPlan";
import { CAMPUS_KEY } from "../views/map3d/creativeCampusPlan";
import { MALL_KEY } from "../views/map3d/mallPlan";
import { DEALERSHIP_KEY } from "../views/map3d/dealershipPlan";
import { FINANCIAL_BUILDINGS, financialKey } from "../views/map3d/financialPlan";
import { LOOP_STATIONS } from "../views/map3d/perimeterRailPlan";
import { GALLERIA_KEY } from "../views/map3d/galleriaPlan";
import { BOH_KEY, SUPPLIER_HUB_KEY } from "../views/map3d/businessHqPlan";
import { STADIUM_KEY } from "../views/map3d/stadiumPlan";
import { PLAZA_KEY } from "../views/map3d/plazaPlan";
import { CAFE_KEY } from "../views/map3d/cafePlan";
import { AIRPORT_BUILDINGS, airportBuildingKey } from "../views/map3d/airportBuildings";
import { financialBuildingMatches, landmarkMatches } from "../lib/financialSearch";
import { BUILDING_NAMES, buildingAliases, buildingDisplayName, buildingNameIssues, buildingOrganization, currentBuildingName, parseBuildingNames } from "./names";

/** Every building id the map draws itself and can be renamed in catalog/workspace/buildings.yaml. */
const MAP_KEYS = new Set([AGENCY_KEY, CAMPUS_KEY, MALL_KEY, DEALERSHIP_KEY, ...FINANCIAL_BUILDINGS.map((b) => financialKey(b.id)), ...LOOP_STATIONS.map((s) => s.id), GALLERIA_KEY, BOH_KEY, SUPPLIER_HUB_KEY, AIENG_KEY, ISC_KEY, STADIUM_KEY, PLAZA_KEY, CAFE_KEY, ...AIRPORT_BUILDINGS.map((b) => airportBuildingKey(b.id))]);

describe("workspace building names", () => {
  it("loads without problems and only names buildings that exist on the map", () => {
    expect(buildingNameIssues).toEqual([]);
    for (const key of Object.keys(BUILDING_NAMES)) expect(MAP_KEYS.has(key), key).toBe(true);
  });

  it("applies Khaneil's operational names, keeping each original organization as metadata", () => {
    const want: [string, string, string][] = [
      [AGENCY_KEY, "Product & Growth Studio", "Benjaire"],
      [financialKey("residence"), "Data Intelligence Center", "Benjaire"],
      [financialKey("banks"), "Financial Operations Tower", "Benjaire"],
      [financialKey("budget"), "Budget & Forecasting Center", "Benjaire"],
      [financialKey("records"), "Governance & Compliance Center", "Benjaire"],
      [DEALERSHIP_KEY, "Ironwood Hall", "Filler building"],
      [financialKey("investments"), "Investment Operations Center", "Benjaire"],
      [MALL_KEY, "Product Marketplace", "Benjaire"],
      ["service:atlas-station", "Workflow Automation Hub", "Atlas"],
      [financialKey("harbor-residence"), "Client Success Center", "Benjaire"],
      [financialKey("circa"), "Team Residence Towers", "Benjaire"],
      [financialKey("insurance"), "Risk & Insurance Center", "Benjaire"],
      [financialKey("business-finance"), "Business Finance Center", "Benjaire"],
      // Nov 24: the HQ has its own building in the Financial District corner; the Galleria is a filler grouped with it.
      [BOH_KEY, "Business Operations Center", "Benjaire"],
      [SUPPLIER_HUB_KEY, "Vendor & Supplier Hub", "Benjaire"],
      ["service:atlas-galleria", "Atlas Command Center", "Atlas"],
      ["service:skyline-stadium", "Atlas Commons Arena", "Filler building"],
      ["service:stadium-station", "Atlas Commons Station", "Filler building"],
      ["service:airport-building:terminal", "Atlas Airport Terminal", "Filler building"],
      ["service:airport-building:tower", "Atlas Airport Control Tower", "Atlas"],
      ["service:airport-building:cargo", "Atlas Airport Cargo Hangar", "Filler building"],
      ["service:airport-building:operations", "Atlas Airport Operations Office", "Filler building"],
      // Nov 24: buildings that house no module carry a neutral filler name, labelled "Filler building".
      ["service:financial-station", "Business District Rail Station", "Filler building"],
      [CAMPUS_KEY, "Atlas Creative Campus", "Atlas"],
    ];
    for (const [key, name, org] of want) {
      expect(buildingDisplayName(key, "fallback"), key).toBe(name);
      expect(buildingOrganization(key), key).toBe(org);
    }
  });

  it("renames catalog buildings in their manifests, keeping ids, modules and the old name as an alias", () => {
    const want: [string, string, string | undefined, ...string[]][] = [
      ["ai-ops-atlas", "Atlas Command Center", "Atlas", "Atlas HQ", "Atlas Library", "Atlas Galleria"],
      ["benjaire-site", "Business Operations Tower", "Benjaire", "Kestrel Tower", "Benjaire HQ", "Business Operations HQ"],
      ["intelligence-hub", "Agent Operations Center", undefined, "Intelligence Hub"],
      ["commerce-pipeline", "Product & Growth Tower", undefined, "Juniper House", "Commerce Pipeline", "Commerce Operations Center"],
      ["soc-lab", "Security & Infrastructure Center", undefined, "SOC Lab", "Security Operations Center"],
      ["portfolio-site", "Projects & Portfolio Studio", undefined, "Portfolio Site", "Portfolio Web Studio"],
    ];
    for (const [id, name, organization, ...former] of want) {
      const p = catalog.projects.find((p) => p.id === id)!;
      expect([p.name, p.organization, p.formerNames]).toEqual([name, organization, former]);
    }
  });

  it("leaves unconfigured buildings exactly as the map names them", () => {
    expect(buildingDisplayName("service:financial-park", "Financial Park")).toBe("Financial Park");
    expect(buildingDisplayName("service:atlas-commons", "Atlas Commons")).toBe("Atlas Commons");
    expect(buildingOrganization("service:financial-park")).toBeUndefined();
    expect(currentBuildingName("Atlas Marketplace")).toBe("Product Marketplace");
    expect(currentBuildingName("Financial District")).toBe("Financial District");
  });

  it("shows the display name on the map plaque and its title, without touching the plaque's keys", () => {
    const p = buildingPlaque({ id: AGENCY_KEY, select: AGENCY_KEY, name: AGENCY_NAME, x: 0, roof: 1, z: 0, priority: 1, mark: { kind: "unverified", label: "Planned" }, title: `${AGENCY_NAME} · Planned`, selKey: null, hover: null, onSelect: () => {} });
    expect([p.id, p.key, p.title]).toEqual([AGENCY_KEY, AGENCY_KEY, "Product & Growth Studio · Planned"]);
    expect(JSON.stringify(p.node)).toContain("Product & Growth Studio");
    expect(JSON.stringify(p.node)).not.toContain("…");
  });

  it("still finds renamed buildings by their old names and organizations in search", () => {
    expect(financialBuildingMatches("Bayvale").map((b) => b.id)).toContain("banks");
    expect(financialBuildingMatches("Financial Operations").map((b) => b.id)).toContain("banks");
    expect(landmarkMatches("Vantor").map((n) => n.key)).toEqual([DEALERSHIP_KEY]);
    expect(landmarkMatches("Central Station").map((n) => n.key)).toEqual(["service:atlas-station"]);
    expect(buildingAliases(MALL_KEY)).toEqual(["Product & Growth Arcade", "Seaview Arcade", "Atlas Marketplace"]);
  });

  it("reports bad entries instead of throwing, and lets another workspace bring its own names", () => {
    const issues: ManifestIssue[] = [];
    const names = parseBuildingNames("x.yaml", 'schema: atlas/buildings-v1\nbuildings:\n  "service:acme-tower":\n    display_name: Acme Ops\n  "Bad Key":\n    display_name: X\n  "service:empty": {}\n', issues);
    expect(Object.keys(names)).toEqual(["service:acme-tower"]);
    expect(buildingDisplayName("service:acme-tower", "Tower", names)).toBe("Acme Ops");
    expect(issues.map((i) => i.message)).toEqual([expect.stringMatching(/Bad Key/), expect.stringMatching(/display_name: is required/)]);
    expect(parseBuildingNames("y.yaml", "buildings: [", [])).toEqual({});
  });
});

describe("current names win over former names", () => {
  it("keeps Business Operations Center (once Business Operations HQ) and its annex as themselves, though the Galleria once carried those names", () => {
    expect(currentBuildingName("Business Operations Center")).toBe("Business Operations Center");
    // Nov 24 rename: the old name now means the Center itself.
    expect(currentBuildingName("Business Operations HQ")).toBe("Business Operations Center");
    expect(currentBuildingName("Vendor & Supplier Hub")).toBe("Vendor & Supplier Hub");
    // Nov 29: the Galleria was the Atlas Library, then became Atlas Command Center the same day.
    expect(currentBuildingName("Atlas Galleria")).toBe("Atlas Command Center");
    expect(currentBuildingName("Atlas Library")).toBe("Atlas Command Center");
    expect(currentBuildingName("Business Operations Galleria")).toBe("Atlas Command Center");
  });
});
