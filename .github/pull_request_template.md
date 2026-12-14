## What changes for Khaneil
<!-- One or two plain sentences: what Khaneil will see or be able to do after this merges. -->

## Changelog line
<!-- Also added as a new file changelog.d/<branch-name>.md (not CHANGELOG.md). The newest five show in the Mac app's Update button. -->
- YYYY-MM-DD · 

## Data consistency (AGDC-001)
<!-- See docs/data-consistency.md. Write "n/a" only for changes that touch no data (docs, styling, tests). -->
- Source of truth: 
- Affected views (tabs, map, records): 
- Sync (how those views pick up the change): 
- Permissions (nothing granted or switched on as a side effect): 
- Create, update and delete tested: 
- Verified (run, record or screenshot from the real app): 

## Risk
<!-- Low, medium or high. High if it touches signing, secrets, CI, the updater, or write actions. -->

## Checks
- [ ] `npm run lint`, `npm run typecheck`, `npm test`
- [ ] `cargo test --manifest-path src-tauri/Cargo.toml` (if Rust changed)
- [ ] `npm run visual` with before/after screenshots, desktop and iPhone width (if anything on screen changed)
- [ ] macOS build on this branch (if `src-tauri/` changed): run CI by hand with "Also build the macOS app"

## Rollback
<!-- One line. Usually: revert this PR; the revert ships as a newer build and Macs update back within about 10 minutes. -->
