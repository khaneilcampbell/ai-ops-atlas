import { DOMAINS, type Domain, type GraphEdge, type GraphNode, type IntelGraph, type Truth } from "./types";

// Deterministic 2D layout for the Architecture view. Overview: Atlas in the middle and the eight
// domains on an ellipse around it. Opening a domain moves it to the middle with its parts on two
// rings around it. Plain geometry, no library and no randomness, so the same graph always draws
// the same way.

export const VIEW_W = 1000;
export const VIEW_H = 720;
export const CENTER = { x: VIEW_W / 2, y: VIEW_H / 2 };
export const ORBIT = { rx: 350, ry: 262 };
export const DOMAIN_BOX = { w: 214, h: 70 };
export const CHILD_BOX = { w: 184, h: 34 };
/** Parts drawn per opened domain; the rest are reached from the directory. */
export const MAX_CHILDREN = 18;

export interface Point {
  x: number;
  y: number;
}

/** The eight domains, clockwise from the top. */
export function domainPositions(): Record<Domain, Point> {
  const out = {} as Record<Domain, Point>;
  DOMAINS.forEach((d, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / DOMAINS.length;
    out[d] = { x: Math.round(CENTER.x + ORBIT.rx * Math.cos(a)), y: Math.round(CENTER.y + ORBIT.ry * Math.sin(a)) };
  });
  return out;
}

/** The parts to draw for an expanded domain, most connected first (ties by label). */
export function domainChildren(graph: IntelGraph, domain: Domain, degree: ReadonlyMap<string, number>): { shown: GraphNode[]; hidden: number } {
  const all = graph.nodes.filter((n) => n.domain === domain && n.kind !== "control-plane");
  all.sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0) || a.label.localeCompare(b.label));
  return { shown: all.slice(0, MAX_CHILDREN), hidden: Math.max(0, all.length - MAX_CHILDREN) };
}

/**
 * Positions for an opened domain's parts, which sits in the middle: two bowed columns, left and
 * right, filled top to bottom (half each). Rows never overlap. Clamped inside the view.
 */
export function childPositions(count: number): Point[] {
  const right = Math.ceil(count / 2);
  const out: Point[] = [];
  const column = (n: number, side: 1 | -1) => {
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0 : (i / (n - 1)) * 2 - 1;
      const y = CENTER.y + t * Math.min(300, (n - 1) * 38);
      const x = CENTER.x + side * (250 + 70 * (1 - t * t));
      out.push({
        x: Math.round(clamp(x, CHILD_BOX.w / 2 + 4, VIEW_W - CHILD_BOX.w / 2 - 4)),
        y: Math.round(clamp(y, CHILD_BOX.h / 2 + 4, VIEW_H - CHILD_BOX.h / 2 - 4)),
      });
    }
  };
  column(right, 1);
  column(count - right, -1);
  return out;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** One line between two domains, standing for every edge that crosses between them. */
export interface DomainLink {
  a: Domain;
  b: Domain;
  count: number;
  /** True when at least one of those edges is proven by a record. */
  verified: boolean;
}

export function domainLinks(graph: IntelGraph): DomainLink[] {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const map = new Map<string, DomainLink>();
  for (const e of graph.edges) {
    const f = byId.get(e.from);
    const t = byId.get(e.to);
    if (!f || !t || f.domain === t.domain || f.kind === "control-plane" || t.kind === "control-plane") continue;
    const [a, b] = DOMAINS.indexOf(f.domain) < DOMAINS.indexOf(t.domain) ? [f.domain, t.domain] : [t.domain, f.domain];
    const key = `${a}|${b}`;
    const cur = map.get(key) ?? { a, b, count: 0, verified: false };
    cur.count++;
    cur.verified ||= e.truth === "verified";
    map.set(key, cur);
  }
  return [...map.values()].sort((x, y) => DOMAINS.indexOf(x.a) - DOMAINS.indexOf(y.a) || DOMAINS.indexOf(x.b) - DOMAINS.indexOf(y.b));
}

/** Truth counts per domain, for the dot and the line under each domain card. */
export function domainTruth(graph: IntelGraph): Record<Domain, Partial<Record<Truth, number>> & { total: number }> {
  const out = Object.fromEntries(DOMAINS.map((d) => [d, { total: 0 }])) as Record<Domain, Partial<Record<Truth, number>> & { total: number }>;
  for (const n of graph.nodes) {
    if (n.kind === "control-plane") continue;
    const d = out[n.domain];
    d.total++;
    d[n.truth] = (d[n.truth] ?? 0) + 1;
  }
  return out;
}

/** The worst state among a set, for a single status dot: failures first, unknowns before configured. */
const WORST: Truth[] = ["failed", "awaiting-approval", "executing", "unknown", "configured", "proposed", "verified"];
export function worstTruth(counts: Partial<Record<Truth, number>>): Truth {
  return WORST.find((t) => (counts[t] ?? 0) > 0) ?? "unknown";
}

export function degreeOf(edges: readonly GraphEdge[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const e of edges) {
    m.set(e.from, (m.get(e.from) ?? 0) + 1);
    m.set(e.to, (m.get(e.to) ?? 0) + 1);
  }
  return m;
}
