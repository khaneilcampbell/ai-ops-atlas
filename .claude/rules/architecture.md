---
paths:
  - "src/**"
  - "server/**"
  - "functions/**"
---
# Atlas architecture (read before changing app code)

One React app (Vite, TypeScript, three.js via @react-three/fiber) ships two ways: the Tauri Mac app
(`src-tauri/`, Rust) and a private Cloudflare Pages site (`functions/` routes call `server/`). The
code map is in README.md "Where things live". Module boundaries: `docs/ARCHITECTURE.md`; feature
list: `docs/FEATURE_INVENTORY.md` (both from PR #571; read the section you need, not the whole file).

- `catalog/*.yaml` (agents, projects) and `catalog/workspace/*.yaml` (buildings, finance, workspace)
  are bundled with `import.meta.glob`; `src/catalog/`, `src/modules/` and `src/registry/` parse them.
- `server/` is shared server logic with its own tests; `functions/` stays thin.
- Mac-only features talk to Rust through Tauri commands; the web build gets the same data from
  `/api/*`. Check both paths when changing a data source.
- `src/lib/timezone.ts` formats every time (default New York). Don't format dates by hand.

Large files: read line ranges, not the whole file. `server/missions/engine.ts` (~2,500 lines),
`src/views/Map.tsx` (~1,900), `src/views/map3d/Map3D.tsx` (~1,700), `src-tauri/src/intel/jobs.rs`
(~2,100), `src-tauri/src/intel/review.rs` (~1,900). Find the function with Grep first.
