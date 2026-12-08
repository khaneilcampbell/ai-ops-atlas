import { DOMAINS, type Domain, type IntelGraph } from "./types";

// Positions for the optional 3D Explorer view, from the same graph as 2D: Atlas at the origin, the
// eight domains on a ring around it, and each domain's parts on a small sphere around its anchor.
// Deterministic (sorted by id, golden-angle spiral), so the scene never shuffles between visits.

export type Vec3 = [number, number, number];

export const RING_3D = 14;

export function domainAnchors3d(): Record<Domain, Vec3> {
  const out = {} as Record<Domain, Vec3>;
  DOMAINS.forEach((d, i) => {
    const a = (i * 2 * Math.PI) / DOMAINS.length;
    out[d] = [round(RING_3D * Math.sin(a)), 0, round(-RING_3D * Math.cos(a))];
  });
  return out;
}

const round = (v: number) => Math.round(v * 1000) / 1000;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

export function layout3d(graph: IntelGraph): Map<string, Vec3> {
  const anchors = domainAnchors3d();
  const out = new Map<string, Vec3>();
  for (const d of DOMAINS) {
    const parts = graph.nodes.filter((n) => n.domain === d && n.kind !== "control-plane").sort((a, b) => a.id.localeCompare(b.id));
    const r = 2.2 + 0.28 * Math.sqrt(parts.length);
    parts.forEach((n, i) => {
      const y = parts.length === 1 ? 0 : 1 - (2 * (i + 0.5)) / parts.length;
      const rad = Math.sqrt(1 - y * y);
      const t = i * GOLDEN;
      const [ax, ay, az] = anchors[d];
      out.set(n.id, [round(ax + r * rad * Math.cos(t)), round(ay + r * y), round(az + r * rad * Math.sin(t))]);
    });
  }
  for (const n of graph.nodes) if (n.kind === "control-plane") out.set(n.id, [0, 0, 0]);
  return out;
}
