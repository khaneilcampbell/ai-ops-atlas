---
name: atlas-ci
description: Diagnose and fix a failing GitHub Actions check on Atlas with the least log reading. Use when a PR check or a main build is red, or someone asks why CI failed.
---
# Fix a failing check

1. Find the failure without downloading whole logs:
   `npm run ci:diagnose` (current branch), `npm run ci:diagnose -- --pr <n>` or `-- <run-id>`.
   It prints the failed jobs and steps, a short error excerpt, and whether it looks like infra.
   For a long or confusing log, hand it to the `ci-diagnostics` subagent and keep its summary.
2. Classify:
   - **Infra** (timeout, cancelled, runner lost, network, GitHub outage): re-run once, after the
     cause has cleared. A second identical failure is not infra; investigate.
   - **Code or test**: find the responsible file from the excerpt (test name, file:line, compiler
     error). Check whether main is also red before blaming the PR (`npm run ci:diagnose -- <main run id>`).
   - **Stale screenshots** (Visual checks only, not required): intended changes need a baseline
     refresh, not a code change (`docs/visual-testing.md`).
3. Make the smallest safe fix. Never skip, delete or loosen a test, budget or lint rule.
4. Reproduce and verify locally with the same command CI ran (`npm run check:changed`, or the one
   failing test file), then push. Pushing re-runs the checks; don't also re-run by hand.
5. Don't re-run a failing check repeatedly without a cause. Required checks and how the change-aware
   pipeline decides what runs: `docs/development/ci.md`.
