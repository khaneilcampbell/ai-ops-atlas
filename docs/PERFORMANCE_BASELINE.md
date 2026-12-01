# Performance baseline

Measured 2026-11-30 on `main` at `81f8ee9` (#556) in a Linux cloud container. Later optimization work
(Phase 8) compares against these numbers using the **same commands and conditions**. Nothing here was
measured on Khaneil's Mac; Mac frame rate and battery use need `npm run measure:power` there.

## Map frame cost

Command: `PERF=1 PERF_ONLY="desktop day" npx playwright test -c visual/local-chromium.config.ts perf`
(headless Chromium with SwiftShader software WebGL, desktop size, daytime, 38 measured frames). The
counts are what the GPU is asked to do and do not depend on the machine; CPU time does.

| Measure | Value | Budget (`visual/perf.visual.ts`) | Use of budget |
| --- | --- | --- | --- |
| Draw calls per frame | 675 (+91 offscreen) | 800 | 84% |
| Triangles per frame | 849,306 | 1,200,000 | 71% |
| Shader programs | 77 | 80 | **96%** |
| Geometry memory | 5 MB | 8 MB | 63% |
| WebGL contexts alive | 1 | 1 | ok |
| Textures / buffers | 68 / 1,437 | n/a | n/a |
| JS heap | 50.6 MB | n/a | n/a |
| CPU per frame | 502 ms | n/a | software rendering only, not comparable to a Mac GPU |

Shader programs are the tightest limit: three more distinct materials and the budget check fails. New
buildings should reuse shared materials (`views/map3d/materials.ts`) rather than add new ones.

## Web bundle

Command: `npm run build` (Vite 8). Sizes from the build output.

| Measure | Value |
| --- | --- |
| JavaScript files | 97 |
| Total JavaScript | 4.88 MB (1.52 MB gzipped) |
| CSS | 264 KB |
| `index-*.js` (loaded first) | 1,468 KB (427 KB gzipped); about 1.2 MB on 2026-11-20 |
| `events-*.esm.js` (3D runtime) | 883 KB (235 KB gzipped) |
| `state-*.js` | 414 KB (97 KB gzipped) |
| `stage-*.js` (realism stage) | 393 KB (183 KB gzipped) |
| `Map3D-*.js` | 362 KB (121 KB gzipped) |
| `scene-*.js` | 221 KB (85 KB gzipped) |
| `dist/` total | 9.4 MB |

## Check times (same container)

| Command | Time |
| --- | --- |
| `npm run lint` | 27 s |
| `npm run typecheck` | 58 s |
| `CI=1 npx vitest run` (2,892 tests) | 82 s; 31% of it is module import, Vitest suggests `isolate: false` would save about 6.5 s |
| `npm run build` | 32 s |
| `cargo test` (161 tests, cold compile) | 113 s |

## Not yet measured

App startup time, React render counts per tab, building enter/exit time, API response times and
workflow overhead. Each needs a repeatable script first (Phase 8); no numbers are claimed for them.
