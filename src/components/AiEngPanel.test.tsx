import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { catalog } from "../catalog";
import { AtlasContext } from "../state";
import { DetailPanel } from "./DetailPanel";
import { AIENG_ID, AIENG_KEY } from "../views/map3d/aiEngineeringPlan";
import { buildingRepositories } from "../modules/buildingRepos";
import { housedIn } from "../modules/workspace";

vi.mock("../intel/state", () => ({ useIntel: () => ({ telemetry: null }) }));
const noop = () => {};
const render = (repos: Record<string, unknown>) => renderToStaticMarkup(<AtlasContext.Provider value={{ selection: { kind: "service", id: AIENG_ID }, catalog, repos, uncataloged: [], settings: { refreshMinutes: 30 }, setView: noop, select: noop, setFilters: noop, clearFilters: noop } as never}><DetailPanel /></AtlasContext.Provider>);
const snap = (conclusion: string) => ({ kind: "ok", stale: false, data: { fullName: "x", pushedAt: "2026-11-25T10:00:00Z", commits: [], runs: [{ id: 1, name: "CI", status: "completed", conclusion, createdAt: "2026-11-25T10:00:00Z", htmlUrl: "", event: "push", headBranch: "main", path: ".github/workflows/ci.yml" }], workflowRuns: { "ci.yml": [{ id: 1, name: "CI", status: "completed", conclusion, createdAt: "2026-11-25T10:00:00Z", htmlUrl: "", event: "push", headBranch: "main", path: ".github/workflows/ci.yml" }] }, fetchedAt: "2026-11-25T10:00:00Z" } });

it("AI Engineering Center's panel lists every repository the whole building answers for, each with its CI status (Khaneil, Nov 25)", () => {
  const list = buildingRepositories(AIENG_KEY, catalog);
  expect(list.length).toBeGreaterThan(0);
  // Its own project's repositories and those of the buildings grouped into it.
  expect(housedIn(AIENG_KEY).length).toBeGreaterThan(0);
  const before = render({});
  for (const r of list) { expect(before).toContain(r.name); expect(before).toContain(`Inspect repository ${r.name}`); }
  expect(before.match(/Not verified yet/g)!.length).toBeGreaterThanOrEqual(list.length);
  expect(before).toContain(`${list.length} connected`);
  expect(before).not.toContain("Not connected");
  // With CI loaded, each row shows its own status: the first failing, the rest passing.
  const repos = Object.fromEntries(list.map((r, i) => [r.name, snap(i === 0 ? "failure" : "success")]));
  const html = render(repos);
  expect(html).toContain("1 failing CI");
  for (const r of list) expect(html).toContain(r.name);
  // The modules of the buildings grouped into it show too (Knowledge Repository, Model Intelligence Lab).
  for (const m of ["Knowledge Repository", "Model Intelligence Lab"]) expect(html).toContain(m);
});
