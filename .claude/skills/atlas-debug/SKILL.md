---
name: atlas-debug
description: Track down a bug in Atlas (wrong data, broken view, 3D glitch, failing test) by narrowing to one module before reading code. Use when something in the app behaves wrongly.
---
# Debug a problem

1. **Pin the symptom**: which view, Mac app or web or both, desktop or phone, since when (check
   `git log --oneline -15` and `changelog.d/` for recent changes in that area).
2. **Find the module** before reading code: Grep for the visible text or label, then follow imports
   one level. Data issues: catalog yaml -> `src/catalog` or `src/modules` parser -> view. Live data:
   `server/` and `functions/api/` (web) or `src-tauri/src` commands (Mac).
3. **Reproduce with a test** where possible (a failing Vitest case next to the module). For 3D or
   layout problems take a screenshot (`npm run visual:shots`) instead of reasoning about geometry.
4. **Fix the cause, not the symptom**, keep the fix in that module, then run that test file and
   `npm run check:changed`.
5. Known flakes: the `buildScene` timing test on a busy machine; visual shards near 35 minutes.

Keep notes short; if the investigation spans many files, run it in an Explore subagent and keep
only its conclusion.
