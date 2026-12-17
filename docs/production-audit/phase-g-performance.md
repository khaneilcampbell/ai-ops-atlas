# Phase G: performance and regression

Production audit, 2026-12-07.

## Answer

**The app's main download is back down by a third: 2,974 KB to 2,001 KB (gzip 868 KB to 602 KB).**
The 3D engine had slipped into it through four small values that building logic read from 3D files.
It now loads with the 3D map in its own file, which browsers cache apart from the app shell.

## Cause

`src/buildings/buildingDefinition.ts`, `src/views/Map.tsx` and `src/components/DetailPanel.tsx`
are on the first-load path. They imported plain numbers from files that also import `three`:

| Value | Was in (imports three) | Now in (three-free, re-exported from the old file) |
|---|---|---|
| `FIGURE_SCALE`, `RIG` | `agentFigures.ts` | `agentRig.ts` |
| `FLOOR_BASE`, `towerTop` | `models.tsx` | `towerMetrics.ts` |
| `stadiumGate`, `STADIUM`, `stadiumPlaza` and other plan points | `stadiumGeometry.ts` | `stadiumShape.ts` |
| `toolBrand` | `toolBrand.ts` (sign texture inside) | `toolBrand.ts`; the texture moved to `toolSign.ts` |

No value changed. Stadium outside and inside still read one source (`stadiumShape.ts`), so the
"outside and inside change together" rule holds.

## Guard

`src/lib/firstLoad.test.ts` walks the static imports from `src/main.tsx` and fails, naming the path,
if any file on it imports `three` or `@react-three/*`. Checked: it fails on the code before this fix
(named `Map.tsx -> toolBrand.ts` and `DetailPanel.tsx -> perimeterRailPlan.ts -> stadiumGeometry.ts`).

## Limits, stated plainly

- The map is Atlas's landing view, so desktop still fetches the 3D file right after the shell. The
  gain there is a smaller shell that parses sooner and caches apart; every other tab and the phone
  layout no longer wait on the engine. Real load times on Khaneil's Mac were not measured (Not verified).
- The remaining 2 MB is app code (views 1.2 MB). Further splitting is a separate, larger change.

## Regression check

- Map, office and buildings tests: 167 files, 1,257 tests pass (the known `buildScene` timing test
  passed when re-run alone, as `.claude/rules/testing.md` says).
- Typecheck and lint clean. Import cycles test passes.
- Built app loads; the 3D map renders with every building and label (`phase-g-map-after.png` in
  project files). Console errors were only GitHub's rate limit on the cloud machine.
