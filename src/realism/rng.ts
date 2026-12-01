/** A small seeded generator, so a texture looks the same on every load and in screenshot checks.
 * Its own file so materials.ts and ccMaterials.ts can both use it without importing each other. */
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
