import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { catalog } from "../catalog";
import { AtlasContext } from "../state";
import { DetailPanel, HousedBuildings } from "./DetailPanel";
import { housedIn, WORKSPACE } from "../modules/workspace";
import { GALLERIA_ID } from "../views/map3d/galleriaPlan";

vi.mock("../intel/state", () => ({ useIntel: () => ({ telemetry: null }) }));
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

it("Atlas Library's panel shows the knowledge module it houses (workspace.yaml), with its document inventory", () => {
  expect(count(render(GALLERIA_ID), "Document inventory")).toBe(1);
});
