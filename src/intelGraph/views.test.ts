import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { LANE_BOX, ROWS, VIEW_H, VIEW_SPECS, VIEW_W, buildIntelGraph, indexGraph, laneLayout, viewCounts, viewsWith, type ViewId } from ".";

const graph = buildIntelGraph({ catalog, now: new Date("2026-12-08T08:00:00Z") });
const ix = indexGraph(graph);
const ids = Object.keys(VIEW_SPECS) as ViewId[];

describe("focused Explorer views", () => {
  it("puts each node in at most one column and draws only the view's own relationships", () => {
    for (const v of ids) {
      const lay = laneLayout(VIEW_SPECS[v], ix, null);
      const drawn = lay.columns.flatMap((c) => c.rows.map((r) => r.node.id));
      expect(new Set(drawn).size, v).toBe(drawn.length);
      for (const e of lay.edges) {
        expect(VIEW_SPECS[v].edges, `${v} ${e.id}`).toContain(e.kind);
        expect(lay.at.has(e.from) && lay.at.has(e.to)).toBe(true);
      }
      expect(lay.edges.length, v).toBeGreaterThan(0);
    }
  });

  it("keeps every drawn row inside the view and within the row limit", () => {
    for (const v of ids) {
      for (const c of laneLayout(VIEW_SPECS[v], ix, null).columns) {
        expect(c.rows.length).toBeLessThanOrEqual(ROWS);
        expect(c.rows.length + c.hidden).toBe(c.total);
        for (const { at } of c.rows) {
          expect(at.x - LANE_BOX.w / 2).toBeGreaterThanOrEqual(0);
          expect(at.x + LANE_BOX.w / 2).toBeLessThanOrEqual(VIEW_W);
          expect(at.y + LANE_BOX.h / 2).toBeLessThanOrEqual(VIEW_H);
        }
      }
    }
  });

  it("brings a picked node's neighbours to the top of each column, even ones hidden before", () => {
    const spec = VIEW_SPECS.missions;
    const before = laneLayout(spec, ix, null);
    const hiddenAgent = graph.nodes.find((n) => n.kind === "agent" && !before.at.has(n.id) && graph.edges.some((e) => e.kind === "contributes-to" && e.from === n.id));
    const target = hiddenAgent ?? graph.nodes.find((n) => n.kind === "agent")!;
    const after = laneLayout(spec, ix, target.id);
    expect(after.at.has(target.id)).toBe(true);
    const goals = graph.edges.filter((e) => e.from === target.id && e.kind === "contributes-to").map((e) => e.to);
    for (const g of goals.slice(0, ROWS)) expect(after.at.has(g), g).toBe(true);
  });

  it("counts each column from the graph, and tells which views a node is in", () => {
    const counts = viewCounts(VIEW_SPECS.agents, graph);
    expect(counts.map((c) => c.label)).toEqual(VIEW_SPECS.agents.columns.map((c) => c.label));
    expect(counts[1].total + counts[2].total).toBe(graph.nodes.filter((n) => n.kind === "agent").length);
    const agent = graph.nodes.find((n) => n.kind === "agent")!;
    expect(viewsWith(agent)).toEqual(["agents", "memory", "flows", "missions"]);
  });
});

describe("3D layout", () => {
  it("places every node, Atlas at the origin, deterministically, with no two parts on one spot", async () => {
    const { layout3d } = await import(".");
    const a = layout3d(graph);
    expect(a.size).toBe(graph.nodes.length);
    expect(a.get("control-plane:atlas")).toEqual([0, 0, 0]);
    expect([...layout3d(graph)]).toEqual([...a]);
    const keys = new Set([...a.values()].map((p) => p.join(",")));
    expect(keys.size).toBe(a.size);
  });
});

describe("3D arcs", () => {
  it("starts and ends on the two parts and lifts above the straight line", async () => {
    const { arcSegments } = await import(".");
    const s = arcSegments([0, 0, 0], [10, 0, 0], 0.6, 10);
    expect(s).toHaveLength(10 * 6);
    expect(s.slice(0, 3)).toEqual([0, 0, 0]);
    expect(s.slice(-3).map((v) => Math.round(v * 1000) / 1000)).toEqual([10, 0, 0]);
    expect(Math.max(...s.filter((_, i) => i % 3 === 1))).toBeGreaterThan(1);
  });
});
