type Rect = { x: number; z: number; w: number; d: number };

/**
 * `rects.some(r => inRect(r, x, z, pad))` for many points, answered from a coarse grid instead of a
 * scan of every rect (scene.ts calls it for thousands of trees against thousands of paving strips).
 * Same answer, edges included: a rect is filed under every cell its padded box touches. The rects
 * must not change while the index is used.
 */
export function rectHits(rects: readonly Rect[], pad: number, cell = 2): (x: number, z: number) => boolean {
  const grid = new Map<string, Rect[]>();
  for (const r of rects) {
    const x0 = Math.floor((r.x - pad) / cell), x1 = Math.floor((r.x + r.w + pad) / cell);
    const z0 = Math.floor((r.z - pad) / cell), z1 = Math.floor((r.z + r.d + pad) / cell);
    for (let i = x0; i <= x1; i++)
      for (let k = z0; k <= z1; k++) {
        const key = `${i},${k}`;
        const list = grid.get(key);
        if (list) list.push(r);
        else grid.set(key, [r]);
      }
  }
  return (x, z) =>
    (grid.get(`${Math.floor(x / cell)},${Math.floor(z / cell)}`) ?? []).some(
      (r) => x >= r.x - pad && x <= r.x + r.w + pad && z >= r.z - pad && z <= r.z + r.d + pad,
    );
}

/**
 * The rects whose boxes may overlap `box`, in their original order (a superset: the caller still checks
 * the overlap). Order is kept because callers cut shapes rect by rect and the pieces depend on it.
 */
export function rectsNear<T extends Rect>(rects: readonly T[], cell = 2): (box: Rect) => T[] {
  const grid = new Map<string, number[]>();
  rects.forEach((r, n) => {
    for (let i = Math.floor(r.x / cell); i <= Math.floor((r.x + r.w) / cell); i++)
      for (let k = Math.floor(r.z / cell); k <= Math.floor((r.z + r.d) / cell); k++) {
        const key = `${i},${k}`;
        const list = grid.get(key);
        if (list) list.push(n);
        else grid.set(key, [n]);
      }
  });
  return (b) => {
    const seen = new Set<number>();
    for (let i = Math.floor(b.x / cell); i <= Math.floor((b.x + b.w) / cell); i++)
      for (let k = Math.floor(b.z / cell); k <= Math.floor((b.z + b.d) / cell); k++) for (const n of grid.get(`${i},${k}`) ?? []) seen.add(n);
    return [...seen].sort((a, c) => a - c).map((n) => rects[n]);
  };
}
