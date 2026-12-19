# Atlas Studio (ATLAS-STUDIO-001)

Atlas Studio lets Khaneil change how Atlas is organized and presented from inside the app, with no
code change, no AI request and no rebuild. It is configuration on top of the existing sources of truth,
never a second copy of them. This file is the architecture discovery report, the source-of-truth
matrix and the plan. It is kept current as each milestone lands.

## 1. Discovery (main at `3bfc6d1`, 2026-12-19)

What already exists and is reused:

| Need | Existing piece | How Studio uses it |
| --- | --- | --- |
| Navigation registry | `src/lib/sections.ts` `SECTIONS`, `SIDEBAR_SECTIONS`; view ids in `state.tsx` | Stays the source of which pages exist, their view ids and default order. Studio only layers order, label, icon and hidden on the sidebar. |
| Device persistence | `lib/storage.ts` `localStorageBackend`, versioned device stores | Studio's file is one more device store, `atlas:studio`. |
| Backup and restore | `lib/backup.ts` (every `atlas:` key except caches) | Covers `atlas:studio` with no change. |
| Cross-window refresh | `localStorageBackend.watch` (storage events), `entities/changes.ts` BroadcastChannel | Studio store reloads when another window saves. |
| Feature flags | `lib/flags.ts` (Settings > Labs, `?labs=`) | The Studio editor ships behind a flag. |
| Schema validation | Ajv (dev), hand validators in domain modules | Navigation config uses a strict hand validator (no new dependency). |
| GitHub write path | Rust `src-tauri/src/actions/agent_config.rs` `propose` (allow-listed file, branch, PR, Touch ID, `audit.jsonl`), `actions/store.rs` (atomic tmp + rename) | Phase 7 adds a Studio change kind to this client. No second GitHub writer. |
| Audit | Rust `actions/store.rs` `audit.jsonl` | Phase 7 publishing records there; device-only edits are kept as Studio revisions. |
| Shared records | Postgres schema `atlas`, D1 `LIVE`, `/api/*` behind Access | Phase 6 candidate for workspace scope; web stays read-only. |
| City layout | `src/views/mapLayout.ts` (positions computed in code), `views/map3d/*Plan.ts`, roads, rail, walkers | Positions are code, and roads, rail, walkers and interiors derive from them. See §5. |
| Drag and drop | none in the app; drei `TransformControls`/`PivotControls` available in `@react-three/drei` 9 | Sidebar uses native pointer events + keyboard moves (no new dependency). City editor would use drei. |

Missing today: a presentation config layer, undo/redo, revision history, conflict detection, a Studio
screen, a write path for layout files, and any shared (cross-device) preference sync.

Security constraints that stay: Mac secrets only in the Keychain; the web view never sees a token; the
web build is read-only for shared changes; GitHub writes only through the Rust allow-list with Touch ID;
no new Tauri filesystem capability.

## 2. Source of truth per configuration domain

| Domain | Scope | Source of truth | Studio's role |
| --- | --- | --- | --- |
| Which sections and pages exist, view ids, default order | repository | `src/lib/sections.ts` | read only |
| Sidebar order, labels, icons, hidden (Milestone A) | device | `atlas:studio` revisions | owner edits; repository defaults always underneath |
| Building names, modules, desks | repository | `catalog/workspace/buildings.yaml`, `workspace.yaml` | Phase 7 proposes a reviewed patch; never written from the app directly |
| Building positions | repository | code in `views/mapLayout.ts` and plans | not editable yet (§5) |
| Dashboards, custom pages, appearance | device, later workspace | not built | Milestones C and E |
| Permissions, capabilities, agent authority | repository | `src/intelligence/capabilities.ts`, catalog | never changed by Studio |

A config file can never grant anything: it holds labels, order, icons and visibility of pages the
repository already defines, and the validator refuses unknown keys.

## 3. The Studio file (`atlas:studio`, version 1)

- `revisions`: newest first, at most 30. Each has `revision`, `at`, `source` (studio, undo, redo,
  restore, reset, import), `actor` (owner), `scope` (device), `summary`, `nav`, `integrity` (FNV-1a of
  the config, to catch a damaged file).
- Saves are validated first and name the revision they started from. If another window saved in
  between, the save is refused as a conflict, never last-write-wins.
- A damaged newest revision falls back to the last one that checks out, and Atlas reports it. A file it
  can't read leaves the defaults on screen and the file untouched.
- Restore and reset write a new revision; history is never rewritten.
- Undo and redo (`src/studio/history.ts`) fold a continuous gesture into one step.

Code: `src/studio/navigation.ts` (schema, validation, typed edits, diff), `history.ts`, `store.ts`.

## 4. Milestones

| Milestone | Scope | Status |
| --- | --- | --- |
| A Foundation | discovery, config contract, validation, revisions, conflict check, recovery, sidebar reads the config | built (#772) |
| B Workspace editor | Settings > Atlas Studio (layout B, picked 2026-12-19): reorder by drag, arrows or Option+↑/↓, rename, icon, hide/restore, undo/redo (⌘Z, ⌘⇧Z), history with compare and restore, conflict card | built (#773) |
| C Visual editors | dashboard layouts; city editing (see §5) | not started |
| D Sync | workspace scope in Postgres via the Mac (sync key), conflicts, GitHub publishing through `agent_config.rs` | needs approval: new write route and a new Rust change kind (high risk) |
| E Low-code pages | declarative pages from existing components, read-only bindings | not started |
| F Certification | security, regression, performance, macOS build | per milestone |

## 5. Known blockers and risks

- **City editing.** Building positions are computed in code (`mapLayout.ts`), and roads, rail, walkers,
  district rims and interiors are derived from them. Moving a building safely first needs the positions
  pulled into data with the derived systems reading it, plus a placement validator. That is a large
  refactor of the map and touches the draw-call budget, so it is its own approved step.
- **Shared sync and publishing** widen the security boundary (a write route, a Rust change kind). Each
  needs Khaneil's go-ahead before it is built.
- **Earlier decision.** In-app file editing was removed at Khaneil's request on 2026-10-29 (#104). Studio
  is different: device presentation settings plus reviewed pull requests, never direct file writes.

## 6. Recovery switch

Opening Atlas with `?studio=off` in the address shows the repository's default sidebar for that visit, whatever is
saved (`src/studio/store.ts` `STUDIO_RECOVERY`). Nothing is deleted; the Studio page says recovery mode is on and can
still fix the saved layout. On the Mac app, Settings is always visible anyway, so this is the second safety net.

## 7. Rollback

Revert the pull request. With Studio code gone, the sidebar is the repository default again; the
`atlas:studio` key is left on the device and ignored. To drop one device's changes without a release:
Settings > Data > restore a backup, or clear `atlas:studio`.
