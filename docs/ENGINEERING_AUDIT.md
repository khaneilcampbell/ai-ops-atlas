# Engineering audit (Phase 1)

Prepared 2026-11-30 against `main` at `81f8ee9` (#556). This is Phase 1 of the architecture and
stabilization work: inspect, measure and plan. **No code was moved or changed in this phase.** The
companion files are [FEATURE_INVENTORY.md](FEATURE_INVENTORY.md) (what exists and where) and
[PERFORMANCE_BASELINE.md](PERFORMANCE_BASELINE.md) (numbers to compare against).

Earlier reviews this builds on, not repeated here: `docs/production-readiness.md` (2026-11-16
security and recovery), `docs/ci-signing-security.md`, the 2026-11-13 refactor (#415: tests in the
typecheck, shared `server/http.ts`).

## 1. Baseline: what passes today

All run in a clean cloud checkout of `81f8ee9` with `npm ci`. These are the gates every later phase
must keep green. A failure after this point is a regression from this baseline.

| Check | Command | Result | Time |
| --- | --- | --- | --- |
| Lint | `npm run lint` | Pass, 0 warnings | 27 s |
| Types (app + tests) | `npm run typecheck` | Pass | 58 s |
| Unit tests | `CI=1 npx vitest run` | Pass: 2,892 tests in 344 files | 82 s |
| Web build | `npm run build` | Pass (one chunk-size warning, one ineffective dynamic import warning) | 32 s |
| Rust tests | `cargo test` in `src-tauri` | Pass: 161 tests | 113 s incl. compile |
| Dependency audit | `npm audit` (prod and dev) | 0 vulnerabilities | n/a |
| Map performance budget | `PERF=1` perf spec, desktop day | Pass: 675 draws, 849k triangles, 77 of 80 shader programs | 157 s |
| CI on `main` | `ci.yml`, last 10 runs | 10 of 10 green | n/a |

**Existing failures, kept separate from regressions:**

- None of the gates above fail.
- `src/views/map3d/scene.test.ts` has a timing limit of 1.5 s outside CI (4 s with `CI=1`). It can fail
  on a slow or busy machine without any code change. Known since 2026-11-13; it is a test design
  issue, not a product bug.
- `cargo test` needs the Linux GTK/WebKit packages that CI installs (`ci.yml` line 55). Without them it
  fails at `gdk-sys` before any Atlas code compiles. Environment, not code.
- Not run here: the macOS app build (needs the macOS CI job) and the full Playwright screenshot suite
  (`npm run visual`, 130 specs; baselines are recorded on CI). The map performance spec was run.

## 2. Size and shape

| Area | Size |
| --- | --- |
| `src/` (non-test TypeScript) | about 107,900 lines in 1,021 files |
| of which `src/views/` | 61,200 lines (57%), mostly the 3D city and interiors |
| `server/` + `functions/` | 10,300 lines |
| `src-tauri/src` (Rust) | 17,150 lines |
| Domain folders directly under `src/` | 52 |
| `docs/` entries | 105, no index |
| Open pull requests | 45 (about 25 touch the map, interiors or Command Center) |

## 3. Findings

Severity is for maintainability and correctness of this single-owner product. Nothing Critical was
found: no exposed secret, no known vulnerable dependency, no failing gate. "Risk" is the chance the fix
itself breaks something or collides with open work.

### High

**H1. Business logic depends on screen code, and that creates an import cycle.**
Domain modules import from `src/views/`: `registry/agentStatus.ts` and `intel/ecosystem.ts` import
`views/office/model.ts`; `buildings/buildingDefinition.ts` imports `views/map3d/models`, `scene`,
`roads`; `catalog/buildings.ts`, `catalog/agentJobs.ts` and `lib/financialSearch.ts` import
`views/map3d/financialPlan`. The result is a five-file runtime cycle:
`lib/activity.ts` → `intel/ecosystem.ts` → `views/office/model.ts` → `registry/telemetry.ts` →
`lib/activity.ts` (with `alerts/alerts.ts` in the loop). Cycles make load order matter, pull UI code
into tests of pure logic, and are how "works in one tab, undefined in another" bugs start.
- Affected: the five files above, plus `views/office/model.ts` exports such as `ACTION_AGENTS`.
- Remedy: move the pure parts of `views/office/model.ts` (agent lists, `span`, telemetry helpers) into
  `src/registry/` and re-export from the old path so nothing else changes. Add a test that fails on
  any new cycle.
- Dependencies: none. Risk: low, about 6 files.

**H2. The city's layout data lives inside the screen folder and is tangled.**
About 50 `*Plan.ts` modules in `views/map3d/` and `views/office/` are pure data (positions, footprints,
routes), but they sit under `views/` and are imported by `catalog/`, `components/`, `realism/`,
`interaction/`, `inventory/` and `buildings/`. Twenty-two files form one runtime import cycle:
`views/mapLayout.ts`, `views/map3d/scene.ts` and 20 layout modules (`compactLand`, `neighborhoodLinks`,
`financialPlan`, `financialArchitecture`, `perimeterRailPlan`, `circaPlan`, `marinaPlan`,
`portfolioSitePlan`, `transitGateway`, ...). The shared helpers they all use (`roads`, `routing`,
`citySpacing`, `airport`) are not in the cycle. Every new building plan that reads the city layout
joins it.
- Affected: the 22 files named in `KNOWN_LAYOUT_CYCLE` in `src/lib/importCycles.test.ts` (#575), plus
  the other `src/views/map3d/*Plan.ts` and `src/views/office/*Plan.ts` data modules.
- Remedy (Phase 2/4): move the pure layout modules to `src/world/layout/` with no rendering imports,
  break the cycle by splitting shared constants (`citySpacing`, road table) from plans that consume
  them, keep old paths as re-exports for one release.
- Dependencies: H1. Risk: **high collision** with the open map and Command Center PRs; do it only in a
  quiet window agreed with Khaneil. Appearance must not change (screenshot suite + map inventory).
- Cycle done (Dec 1): only three edges held it together. Ground heights moved from `scene.ts` to
  `map3d/ground.ts` (re-exported from `scene.ts`, so no other file changes), and `cityScale.ts`'s inline
  `import('./scene')` type became `import type`. The test now allows no cycle at all. The folder move to
  `src/world/layout/` is still open and is now optional tidying, not a fix.

**H3. A few files carry too much.**
| File | Lines | Why it matters |
| --- | --- | --- |
| `server/missions/engine.ts` | 2,484 | Planning, dispatch, persistence and validation in one module |
| `src-tauri/src/intel/jobs.rs` / `review.rs` | 2,076 / 1,913 | Hard to review; secrets-adjacent |
| `src/views/Map.tsx` | 1,860 | Toolbar, panels, lenses, selection and state in one component |
| `src/views/map3d/Map3D.tsx` | 1,685 | Scene assembly plus per-district logic |
| `src/views/map3d/models.tsx` / `scene.ts` | 1,163 / 1,083 | Shared geometry factories mixed with layout |
| `server/executive/engine.ts` | 998 | Same shape as the missions engine |
| `src/components/DetailPanel.tsx` | 865 | Imports 30 modules from `views/` (map plans, office stores, agent tabs) |
- Remedy: split along existing seams, one file per PR, behaviour-neutral, each covered by its existing
  tests. Start with `DetailPanel.tsx` (panel per selection kind) and `server/missions/engine.ts`.
- Risk: medium; Map files collide with open map PRs.

### Medium

**M1. Nine copies of the same local store.**
`executive/store.ts`, `tasks/store.ts`, `business/store.ts`, `operations/store.ts`,
`workflows/runs.ts`, `workflows/drafts.ts`, `execution/ledger.ts`, `product/workspace.ts`,
`interaction/store.ts` each hand-write the same thing: read a `localStorage` key, parse, keep a
listener set, watch the `storage` event, expose `useSyncExternalStore`. They have already drifted:
`business/store.ts` writes with plain `localStorage.setItem`, so when storage is full it throws instead
of freeing the disposable caches like the others (`lib/storage.ts` `writeWithRoom`).
- Remedy (Phase 3/6): one `createPersistentStore({ key, version, parse })` in `lib/storage.ts`; move
  stores onto it one at a time with **the same keys and record shapes**, so saved data and Settings
  backups keep working. Fix the business store's write first (one line, its own PR).
- Risk: low per store; each has tests.

**M2. Each client rewrites its own HTTP handling.**
17 front-end files call `fetch` directly. `answerOf` (read JSON or `{}`) is copied in
`data/client.ts`, `missions/client.ts` and `executive/control/client.ts`. Twelve of the 17 set no
timeout, so a hung request leaves a panel loading forever: `observability/health.ts`,
`business/stripeClient.ts`, `usage/sync.ts`, `usage/agents.ts`, `properties/state.ts`, `lib/token.ts`,
`reports/client.ts`, `inquiries/client.ts`, `live/feed.ts`, `n8n/runs.ts`, `n8n/registryRefresh.ts`,
`security/alerts.ts`.
- Remedy: `src/lib/http.ts` (`getJson`, `postJson`, default timeout, same-origin credentials,
  consistent error text), mirroring `server/http.ts`. Migrate callers gradually.
- Risk: low.

**M3. Four separate ways to call n8n from the server.**
`server/n8nBridge.ts`, `server/executive/n8nAdapter.ts`, `server/missions/n8nAdapter.ts` and
`server/stripeSales.ts` each build the same request (bearer token, `idempotency-key`, timeout, treat
404 as "workflow not published"); `server/n8nStart.ts` and `server/registryRefresh.ts` use other
secrets. Retry, timeout and error wording can drift per caller.
- Remedy (Phase 5): one `server/n8n/dispatch.ts` that all adapters call; keep each caller's own
  secrets and allowlist. No change to n8n itself.
- Risk: medium; the "Intelligent Command Center" thread is changing executive dispatch now, so
  sequence after it.
- Done (Dec 1): `server/n8nWebhook.ts` instead of a `server/n8n/` folder, which would sit beside
  `server/n8n.ts`. The four callers use it with their wording unchanged.

**M4. The first download keeps growing.**
Main chunk `index-*.js` is 1,468 KB (427 KB gzipped), up from about 1.2 MB on 2026-11-20. Total JS
4.88 MB (1.52 MB gzipped) in 97 files. The build also warns that `@tauri-apps/api/core` is imported both
statically and dynamically, so the dynamic imports in `actions/api.ts`, `data/client.ts`,
`execution/bridgeClient.ts` and others don't split anything.
- Remedy (Phase 8): measure what is in `index` (bundle visualizer, no new runtime dependency), lazy-load
  tabs that aren't the map, pick one import style for the Tauri API.
- Risk: low.

**M5. Loose JSON types for GitHub data.**
`type J = Record<string, any>` remains in `github/discover.ts`, `github/fetchRepo.ts`,
`github/pulls.ts`, `manage/data.ts`, `properties/deploys.ts` (lint suppressed per line). A GitHub
field rename would compile and fail silently.
- Remedy: small typed interfaces for the fields actually read. Risk: low.

**M6. Permission logic is spread across five modules with no shared contract.**
`operations/policy.ts`, `executive/control/policy.ts`, `execution/policy.ts`, `server/data/policy.ts`
and `business/access.ts` each enforce rules for their own area. They are not copies of each other
(different jobs), and each is tested, but there is no single place that says which actions need
Khaneil's approval, so a new feature can miss one.
- Remedy (Phase 9): a `SECURITY_MODEL.md` table of consequential actions → enforcing module → test, and
  a test that every write route names its policy. Do not merge the modules.
- Risk: low.

### Low

**L1. Dead files (180 lines).** Nothing imports `src/views/map3d/AtlasHills.tsx`,
`src/views/map3d/useAgentTag.ts` or `src/views/office/lighting.tsx`. Remedy: delete after Khaneil's OK.

**L2. Unused dependency.** `leva` (a developer control-panel library) is a production dependency but is
imported nowhere. Remedy: remove from `package.json`. `postprocessing` is used only by
`realism/stage.tsx` once `lighting.tsx` goes.

**L3. Timing test can fail on slow machines** (see section 1). Remedy: measure relative to a warm-up run
or move it to the perf job.

**L4. Docs have no index.** 105 entries in `docs/`, many per-feature folders of screenshots, and no
architecture overview. `CLAUDE.md` has process rules but no module boundaries, so sessions add new
top-level folders (52 today). Remedy: `docs/ARCHITECTURE.md` + an index; add boundaries to `CLAUDE.md`
after Phase 2 is agreed.

**L5. Request timeouts and errors aren't uniform on the server either.** `server/http.ts` covers replies
but not outbound calls; see M2/M3.

### Checked and fine

- **Security posture**: Tauri capabilities are narrow (open `https:`/`mailto:` links, updater,
  notifications, restart); the app CSP allows only `self` and the IPC origin; one `console.log` in
  non-test code; secrets stay in the Keychain or Pages secrets (see `production-readiness.md`).
  Outstanding manual items from the 2026-11-24 review (for example `ALLOWED_EMAILS`, splitting
  `USAGE_SYNC_TOKEN`, a hook rate limit) were not rechecked here.
- **Database**: five Postgres migrations, each with a `.down.sql`; D1 tables are created
  idempotently by `server/`. No inconsistency found in this pass; schema validation is in Phase 6.
- **Leaks (static check)**: every file that calls `setInterval` also calls `clearInterval`, and every
  file that adds an event listener removes one. 262 `.dispose()` calls exist against 453 Three.js
  geometry/material constructions; whether those are all released needs a runtime check (Phase 4/8:
  the perf job tracks live WebGL contexts and geometry memory).
- **Simulation vs real work**: agent poses and routines (`interaction/`, `routine/`) do not write run
  results; real status comes from GitHub, n8n and D1 reports. Keep it that way (Phase 4 rule).

## 4. Proposed order for the next phases

Each line is one small pull request, reversible by revert, with the baseline in section 1 as its gate.
Items marked **collides** wait until the open map/Command Center PRs land or Khaneil picks a window.

| Step | Phase | Change | Collides? |
| --- | --- | --- | --- |
| 1 | 3 | Business store writes through `writeWithRoom` (M1 bug) | no |
| 2 | 2 | Break the H1 cycle: pure model out of `views/office/model.ts`, plus a no-cycles test | no |
| 3 | 10 | Delete dead files and `leva` (L1, L2) | no |
| 4 | 3 | `lib/http.ts` with timeouts; move the 12 timeout-less callers (M2) | no |
| 5 | 3/6 | `createPersistentStore`; move stores one per PR, same keys (M1) | Command Center PRs touch `interaction/store.ts`; leave it last |
| 6 | 5 | `server/n8n/dispatch.ts` (M3) | after the Intelligent Command Center thread |
| 7 | 10 | `docs/ARCHITECTURE.md`, docs index, boundaries in `CLAUDE.md` (L4) | no |
| 8 | 2/4 | `src/world/layout/` move and cycle split (H2) | **collides** |
| 9 | 4 | Split `Map.tsx`, `Map3D.tsx`, `DetailPanel.tsx` (H3) | **collides** |
| 10 | 8 | Bundle measurement and splitting (M4) | no |

Status 2026-11-30: steps 1 to 5 are open as draft PRs #574,
#575, #577, #579 and #580 (step 5 covers eight of the nine stores). Step 7 is `docs/ARCHITECTURE.md` and the
`CLAUDE.md` Architecture section in #571.

The folder structure in the original request (`app/`, `core/`, `features/`, `world/`, `integrations/`,
`data/`, `shared/`) is a fair target, but moving 1,000 files at once would conflict with all 45 open
PRs and touch every import. The plan above gets the boundaries right first (H1, H2), introduces
`src/world/` where it removes a real cycle, and moves other folders only when a PR is already
changing them.
