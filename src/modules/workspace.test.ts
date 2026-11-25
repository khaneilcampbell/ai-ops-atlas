import { describe, expect, it } from "vitest";
import { AIENG_ANNEX_KEY, AIENG_HALL_KEY, AIENG_KEY } from "../views/map3d/aiEngineeringPlan";
import type { ManifestIssue } from "../catalog/types";
import { AGENCY_KEY } from "../views/map3d/marketingAgencyPlan";
import { MALL_KEY } from "../views/map3d/mallPlan";
import { GALLERIA_KEY } from "../views/map3d/galleriaPlan";
import { DEALERSHIP_KEY } from "../views/map3d/dealershipPlan";
import { BOH_KEY, SUPPLIER_HUB_KEY } from "../views/map3d/businessHqPlan";
import { FINANCIAL_BUILDINGS, financialKey } from "../views/map3d/financialPlan";
import { LOOP_STATIONS } from "../views/map3d/perimeterRailPlan";
import { AIRPORT_BUILDINGS, airportBuildingKey } from "../views/map3d/airportBuildings";
import { catalog } from "../catalog";
import { LANDMARK_MODULES, WORKSPACE, WORKSPACE_SCHEMA, parseWorkspace, workspaceIssues } from "./workspace";

/** Every landmark id the map draws itself and that workspace.yaml may give a module. */
const MAP_KEYS = new Set([AGENCY_KEY, MALL_KEY, GALLERIA_KEY, BOH_KEY, SUPPLIER_HUB_KEY, AIENG_KEY, AIENG_ANNEX_KEY, AIENG_HALL_KEY, DEALERSHIP_KEY, ...FINANCIAL_BUILDINGS.map((b) => financialKey(b.id)), ...LOOP_STATIONS.map((s) => s.id), ...AIRPORT_BUILDINGS.map((b) => airportBuildingKey(b.id))]);

const parse = (text: string) => {
  const issues: ManifestIssue[] = [];
  const ws = parseWorkspace("test.yaml", text, issues);
  return { ws, issues: issues.map((i) => i.message) };
};

describe("workspace file", () => {
  it("loads this install's workspace from catalog/workspace/workspace.yaml without problems", () => {
    expect(workspaceIssues).toEqual([]);
    expect(WORKSPACE).toMatchObject({ id: "benjaire", name: "Benjaire", entitlements: "all" });
    expect(WORKSPACE.landmarks).toBe(LANDMARK_MODULES);
    expect(LANDMARK_MODULES.length).toBeGreaterThanOrEqual(12);
    for (const l of LANDMARK_MODULES) expect(MAP_KEYS.has(`service:${l.id}`), l.id).toBe(true);
    expect(new Set(LANDMARK_MODULES.map((l) => l.id)).size).toBe(LANDMARK_MODULES.length);
    // A landmark's data project must be a real catalog project.
    for (const l of LANDMARK_MODULES.filter((x) => x.project)) expect(catalog.projects.some((p) => p.id === l.project), l.id).toBe(true);
    expect(LANDMARK_MODULES.find((l) => l.id === "benjaire-marketing")?.project).toBe("benjaire-site");
  });

  it("links a landmark to a catalog project's data, and reports a bad project id", () => {
    const ok = parse(`schema: ${WORKSPACE_SCHEMA}\nworkspace: { id: a, name: A }\nlandmarks:\n  "service:financial:banks": { map_name: Bayvale Bank, module: finance-analytics-tower, project: acme-site }\n`);
    expect(ok.issues).toEqual([]);
    expect(ok.ws.landmarks[0]).toMatchObject({ project: "acme-site" });
    const bad = parse(`schema: ${WORKSPACE_SCHEMA}\nworkspace: { id: a, name: A }\nlandmarks:\n  "service:financial:banks": { map_name: Bayvale Bank, module: finance-analytics-tower, project: Bad Id }\n`);
    expect(bad.issues).toEqual(['landmarks.service:financial:banks.project: use a catalog project id such as "benjaire-site"']);
    const withAgents = parse(`schema: ${WORKSPACE_SCHEMA}\nworkspace: { id: a, name: A }\nlandmarks:\n  "service:financial:banks": { map_name: Bayvale Bank, module: finance-analytics-tower, project: acme-site, agents: [acme-watch] }\n`);
    expect(withAgents.ws.landmarks[0]).toMatchObject({ project: "acme-site", agents: ["acme-watch"] });
    const noProject = parse(`schema: ${WORKSPACE_SCHEMA}\nworkspace: { id: a, name: A }\nlandmarks:\n  "service:financial:banks": { map_name: Bayvale Bank, module: finance-analytics-tower, agents: [acme-watch] }\n`);
    expect(noProject.issues).toEqual(["landmarks.service:financial:banks.agents: list the catalog agent ids of its project that operate it, and set project"]);
    expect(bad.ws.landmarks).toEqual([]);
  });

  it("sets up another workspace from a file alone, with its own entitlements", () => {
    const { ws, issues } = parse(`schema: ${WORKSPACE_SCHEMA}\nworkspace:\n  id: acme\n  name: Acme\n  entitlements: [business-operations-hq, finance-analytics-tower]\nlandmarks:\n  "service:financial:banks":\n    map_name: Bayvale Bank\n    module: finance-analytics-tower\n`);
    expect(issues).toEqual([]);
    expect(ws).toEqual({ id: "acme", name: "Acme", entitlements: ["business-operations-hq", "finance-analytics-tower"], landmarks: [{ id: "financial:banks", name: "Bayvale Bank", moduleType: "finance-analytics-tower" }] });
  });

  it("reports each problem and keeps the good landmarks, never throwing", () => {
    const { ws, issues } = parse(`schema: atlas/other\nworkspace:\n  id: Bad Id\n  entitlements: [not-a-module]\nlandmarks:\n  "project:atlas":\n    map_name: X\n    module: atlas-command-center\n  "service:financial:banks":\n    module: nope\n  "service:atlas-marketplace":\n    module: commerce-product-marketplace\n  "service:bmw-dealership":\n    map_name: Vantor Motors\n    module: infrastructure-control-tower\n`);
    expect(issues).toEqual([
      `schema: must be "${WORKSPACE_SCHEMA}"`,
      "workspace.id: is required (lower-case letters, digits and dashes)",
      "workspace.name: is required",
      'workspace.entitlements: "not-a-module" is not a module type',
      'landmarks.project:atlas: use a landmark id such as "service:atlas-marketplace"',
      "landmarks.service:financial:banks.map_name: is required (the map's own name for the building)",
      "landmarks.service:atlas-marketplace.map_name: is required (the map's own name for the building)",
    ]);
    expect(ws.entitlements).toEqual([]);
    expect(ws.landmarks).toEqual([{ id: "bmw-dealership", name: "Vantor Motors", moduleType: "infrastructure-control-tower" }]);
    expect(parse("- [").issues[0]).toMatch(/invalid YAML/);
    expect(parse("- [").ws.landmarks).toEqual([]);
  });

  it("treats a bad module id on a landmark as a problem, not a planned module", () => {
    const { ws, issues } = parse(`schema: ${WORKSPACE_SCHEMA}\nworkspace: { id: a, name: A }\nlandmarks:\n  "service:financial:banks": { map_name: Bayvale Bank, module: finance-tower }\n`);
    expect(issues).toEqual(['landmarks.service:financial:banks.module: "finance-tower" is not a module type']);
    expect(ws.landmarks).toEqual([]);
  });
});
