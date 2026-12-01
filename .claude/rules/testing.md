---
paths:
  - "**/*.test.ts"
  - "**/*.test.tsx"
  - "**/*.test.mjs"
  - "visual/**"
  - "vitest.config.ts"
---
# Testing

- Commands and what CI runs for each kind of change: `docs/development/ci.md`.
  While working: `npm run check:fast`. Before pushing: `npm run check:changed`.
  `npm run test:affected` only follows imports; tests that read files from disk (catalog, assets,
  changelog) run in `npm test` and in CI.
- After a failure, re-run only the failing file (`npx vitest run path/to/file.test.ts`), then the
  whole suite once at the end.
- Never skip, delete or loosen a test, lint rule, type check, visual baseline or the map
  performance budget to get green.
- Visual tests use display names from `catalog/workspace/buildings.yaml`, not old names.
- The `buildScene` timing test can fail on a busy machine; re-run it alone before investigating.
