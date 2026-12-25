import { describe, expect, it } from "vitest";
import { rectHits, rectsNear } from "./rectIndex";

// A small seeded generator, so the check is the same every run.
function rng(seed: number) {
  return () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
}
const rects = (r: () => number, n: number) => Array.from({ length: n }, () => ({ x: r() * 60 - 30, z: r() * 60 - 30, w: r() < 0.3 ? r() * 0.4 : r() * 8, d: r() < 0.3 ? r() * 0.4 : r() * 8 }));

describe("rect index", () => {
  it("answers exactly like scanning every rect, edges included", () => {
    const r = rng(7);
    const all = rects(r, 400);
    const hit = rectHits(all, 0.4);
    const points = [...Array.from({ length: 3000 }, () => [r() * 70 - 35, r() * 70 - 35]), ...all.slice(0, 50).flatMap((q) => [[q.x - 0.4, q.z - 0.4], [q.x + q.w + 0.4, q.z + q.d + 0.4]])];
    for (const [x, z] of points) expect(hit(x, z)).toBe(all.some((q) => x >= q.x - 0.4 && x <= q.x + q.w + 0.4 && z >= q.z - 0.4 && z <= q.z + q.d + 0.4));
  });

  it("finds every overlapping rect, in the original order", () => {
    const r = rng(11);
    const all = rects(r, 300);
    const near = rectsNear(all);
    for (const b of rects(r, 300)) {
      const got = near(b);
      const overlapping = all.filter((c) => Math.min(b.x + b.w, c.x + c.w) - Math.max(b.x, c.x) >= 0 && Math.min(b.z + b.d, c.z + c.d) - Math.max(b.z, c.z) >= 0);
      for (const c of overlapping) expect(got).toContain(c);
      expect(got.map((c) => all.indexOf(c))).toEqual([...got.map((c) => all.indexOf(c))].sort((a, c) => a - c));
    }
  });
});
