---
paths:
  - "src/views/map3d/**"
  - "src/views/office/**"
  - "assets/**"
  - "visual/perf.visual.ts"
---
# 3D city and interiors

- Performance budget (fails the "Map performance budget" check): see `BUDGET` in
  `visual/perf.visual.ts` (draws, triangles, programs, GPU geometry, one live canvas). Measure with
  `npm run measure:perf` before and after adding geometry; prefer instancing and shared materials.
- Outside and inside change together (CLAUDE.md). Business Operations Center shape lives in
  `assets/business-operations-hq/build_business_operations_hq.py`, mirrored in
  `src/views/office/businessHqInteriorPlan.ts` `SHAPE`; finishes in `src/views/map3d/bohFinish.ts`.
  The consistency tests must fail on drift; never loosen them.
- New map objects go in `src/inventory/mapInventory.ts`; building names come from
  `catalog/workspace/buildings.yaml` display names; nameplates use `plaques.tsx`; sizes `cityScale.ts`.
- Adding an agent never resizes a district or moves buildings; it gets a desk inside its building.
- Blender sources (`*.blend`, `build_*.py`) are binary or generated: edit the script, not the file,
  and don't open `.blend` or `.glb` files.
- Check the result in the running app: the map, then Enter building.
