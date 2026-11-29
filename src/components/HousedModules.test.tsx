import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { catalog } from "../catalog";
import { AtlasContext } from "../state";
import { DetailPanel, HousedBuildings } from "./DetailPanel";
import { housedIn, WORKSPACE } from "../modules/workspace";
import { GALLERIA_ID } from "../views/map3d/galleriaPlan";

vi.mock("../intel/state", () => ({ useIntel: () => ({ telemetry: null }) }));
// The Command Center's task list reads browser storage; this test is about its modules.
vi.mock("./BuildingTasks", () => ({ BuildingTasks: () => null }));
const noop = () => {};
const ctx = (id: string) => ({ selection: { kind: "service", id }, catalog, repos: {}, uncataloged: [], settings: { refreshMinutes: 30 }, setView: noop, select: noop, setFilters: noop, clearFilters: noop }) as never;
const render = (id: string) => renderToStaticMarkup(<AtlasContext.Provider value={ctx(id)}><DetailPanel /></AtlasContext.Provider>);
const BOC = "service:business-operations-hq";
const count = (html: string, label: string) => html.split(`aria-label="${label}"`).length - 1;

it("Business Operations Center shows the finance module its grouped towers share once, not once per tower", () => {
  // Three of the towers grouped into it (banks, investments, business finance) all carry the finance module.
  expect(housedIn(BOC).filter(key => WORKSPACE.landmarks.find(l => l.id === key.slice(8))?.moduleType === "finance-analytics-tower").length).toBeGreaterThan(1);
  const html = renderToStaticMarkup(<AtlasContext.Provider value={ctx("business-operations-hq")}><HousedBuildings host={BOC} /></AtlasContext.Provider>);
  expect(count(html, "Spend against caps")).toBe(1);
});

it("the Library building opens Atlas Command Center, which shows the knowledge module once, with its document inventory", () => {
  // Nov 29 (Khaneil): the Library building is Atlas Command Center; its Knowledge Repository and Output Library stay there.
  const html = render(GALLERIA_ID);
  expect(html).toContain("Atlas Command Center");
  expect(html).toContain("Atlas module · from the Library floors");
  expect(count(html, "Document inventory")).toBe(1);
  // It is the Command Center's own building, not a filler grouped with it.
  expect(html.match(/>Atlas Command Center →</g) ?? []).toHaveLength(0);
});
