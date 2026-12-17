import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import {
  CHILD_BOX,
  DOMAIN_BOX,
  DOMAINS,
  MAX_CHILDREN,
  VIEW_H,
  VIEW_W,
  buildIntelGraph,
  childPositions,
  degreeOf,
  detectGaps,
  domainChildren,
  domainLinks,
  domainPositions,
  domainTruth,
  explorerAnswers,
  explorerFocus,
  lifecycle,
  setExplorerFocus,
  subscribeExplorerFocus,
  worstTruth,
} from ".";

const graph = buildIntelGraph({ catalog, now: new Date("2026-12-08T08:00:00Z") });

describe("architecture layout", () => {
  it("places the eight domains inside the view, all apart", () => {
    const p = domainPositions();
    expect(Object.keys(p)).toEqual([...DOMAINS]);
    const pts = Object.values(p);
    for (const a of pts) expect(a.x > 0 && a.x < VIEW_W && a.y > 0 && a.y < VIEW_H).toBe(true);
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) expect(Math.abs(pts[i].x - pts[j].x) >= DOMAIN_BOX.w || Math.abs(pts[i].y - pts[j].y) >= DOMAIN_BOX.h).toBe(true);
  });

  it("is deterministic and keeps child parts inside the view", () => {
    const a = childPositions(MAX_CHILDREN);
    expect(childPositions(MAX_CHILDREN)).toEqual(a);
    expect(a).toHaveLength(MAX_CHILDREN);
    for (const c of a) {
      expect(c.x - CHILD_BOX.w / 2).toBeGreaterThanOrEqual(0);
      expect(c.x + CHILD_BOX.w / 2).toBeLessThanOrEqual(VIEW_W);
      expect(c.y - CHILD_BOX.h / 2).toBeGreaterThanOrEqual(0);
      expect(c.y + CHILD_BOX.h / 2).toBeLessThanOrEqual(VIEW_H);
    }
    // No two part labels overlap.
    for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) expect(Math.abs(a[i].x - a[j].x) >= CHILD_BOX.w || Math.abs(a[i].y - a[j].y) >= CHILD_BOX.h, `${i}-${j}`).toBe(true);
  });

  it("shows the most connected parts of a domain and counts the rest", () => {
    const deg = degreeOf(graph.edges);
    const total = graph.nodes.filter((n) => n.domain === "agents" && n.kind !== "control-plane").length;
    const { shown, hidden } = domainChildren(graph, "agents", deg);
    expect(shown.length + hidden).toBe(total);
    expect(shown.length).toBeLessThanOrEqual(MAX_CHILDREN);
    for (let i = 1; i < shown.length; i++) expect(deg.get(shown[i - 1].id) ?? 0).toBeGreaterThanOrEqual(deg.get(shown[i].id) ?? 0);
  });

  it("rolls cross-domain edges into one link per pair, never a domain to itself", () => {
    const links = domainLinks(graph);
    expect(links.length).toBeGreaterThan(0);
    for (const l of links) {
      expect(l.a).not.toBe(l.b);
      expect(l.count).toBeGreaterThan(0);
    }
    expect(new Set(links.map((l) => `${l.a}|${l.b}`)).size).toBe(links.length);
  });

  it("counts truth per domain over every non-hub node, and reports the worst state", () => {
    const t = domainTruth(graph);
    expect(DOMAINS.reduce((s, d) => s + t[d].total, 0)).toBe(graph.nodes.filter((n) => n.kind !== "control-plane").length);
    expect(worstTruth({ verified: 3, failed: 1 })).toBe("failed");
    expect(worstTruth({ verified: 3, unknown: 1 })).toBe("unknown");
    expect(worstTruth({})).toBe("unknown");
  });
});

describe("explorer summary", () => {
  it("answers from real counts and never claims proof from the catalog alone", () => {
    const [shape, proven, needs] = explorerAnswers(graph, detectGaps(graph));
    expect(shape.headline).toContain(`${graph.edges.length} links`);
    // Only the catalog itself is a recorded fact without live sources.
    expect(proven.headline).toMatch(/^(1 proven by a record|Nothing proven yet)$/);
    expect(needs.headline).toMatch(/gap/);
  });

  it("walks goals → agents → workflows → memory → platform", () => {
    const steps = lifecycle(graph);
    expect(steps.map((s) => s.label)).toEqual(["Goals", "Agents", "Workflows", "Memory", "Platform"]);
    expect(steps[1].count).toBe(graph.nodes.filter((n) => n.kind === "agent").length);
  });

  it("hands a deep-link focus to the Explorer once", () => {
    let calls = 0;
    const off = subscribeExplorerFocus(() => calls++);
    setExplorerFocus("atlas-health-monitor");
    expect(explorerFocus()).toBe("atlas-health-monitor");
    setExplorerFocus(null);
    off();
    setExplorerFocus("x");
    expect(calls).toBe(2);
    setExplorerFocus(null);
  });
});

describe("system health groups", () => {
  it("groups every gap once, worst severity first", async () => {
    const { gapGroups } = await import(".");
    const gaps = detectGaps(graph);
    const groups = gapGroups(gaps);
    expect(groups.reduce((s, g) => s + g.items.length, 0)).toBe(gaps.length);
    const rank = { high: 0, medium: 1, low: 2 };
    for (let i = 1; i < groups.length; i++) expect(rank[groups[i - 1].severity]).toBeLessThanOrEqual(rank[groups[i].severity]);
  });
});
