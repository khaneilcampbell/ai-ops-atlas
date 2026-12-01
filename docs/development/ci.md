# CI and local checks

How Atlas decides what to check, how long it takes, and how to work with it. The rules for
contributors stay in `CLAUDE.md`; this page explains the machinery.

## Tiers

| Tier | When | What | Typical time |
|---|---|---|---|
| 1. Pull request (required) | Every pull request | `CI`: lint, types, all unit tests, both bundles, Rust when it changed, dependency audit, security policy. `CodeQL`: JS/TS always, Rust and Actions when they changed | About 4 minutes (was about 9.5, waiting on the Rust scan) |
| 2. Pull request (on request) | Changes the map can see; `visual` label | `Map performance` budget on map-affecting changes; `Visual checks` (12 screenshot shards) only with the `visual` label | 7 minutes; screenshots 20-35 |
| 3. Main and nightly | Every merge to `main`, nightly, weekly | Everything, unconditionally: all CI jobs, all CodeQL languages, the macOS build, signing and publish; visual checks nightly at 02:37 New York; CodeQL weekly | About 11 minutes plus macOS |

A faster pull request never skips tier 3: the macOS build that ships needs every CI job to pass on
the merged commit, and every check there runs in full.

## How a pull request decides what to run

`scripts/ci-scope.mjs` diffs GitHub's merge commit against the base (`HEAD^1`, so checkout uses
`fetch-depth: 2`) and prints `full`, `docs_only`, `web`, `rust` and `workflows`.

| Change | What runs |
|---|---|
| Only added or edited docs (`*.md`, docs images, `changelog.d/`) outside code folders | Frontend job checks the changelog files only; Rust skipped |
| App code, catalog, server, ops, scripts, assets | Full frontend job (lint, types, every test, both bundles) |
| `src-tauri/`, any `.rs` or `Cargo.*`, `ops/security/glib-regression/`, `src/manage/agents.json` (compiled into the app) | Rust job and the Rust CodeQL scan |
| `.github/` | Actions CodeQL scan |
| `package.json`, lockfile, `tsconfig*`, Vite/Vitest/ESLint config, `ci.yml`, `codeql.yml`, the scope script | Everything (`full`) |
| Deleted or renamed docs, more than 300 files, any git error, anything not a pull request | Everything (`full`) |

Required checks are never filtered at the workflow level. Each required job always starts and
reports; only its steps are skipped, with a note in the job summary. So no required check is left
pending and branch protection is unchanged.

## Local commands

| Command | Use |
|---|---|
| `npm run check:fast` | While working: lint, types, tests affected by your changes (Vitest `--changed`, follows imports) |
| `npm run check:changed` | Before pushing: what CI will run for your changes, same scope script |
| `npm run check:full` | Everything the required jobs run, plus Rust if `cargo` is installed |
| `npm run test:affected` | Only the tests that import what changed since `origin/main` |
| `npm run ci:scope` | Print the scope CI would pick for your branch |
| `npm run ci:diagnose [-- <run-id> \| -- --pr <n>]` | Failed jobs, failed steps and only the error lines of the latest failed run |
| `npm run ci:metrics [-- --days 7]` | Per-workflow run counts and median/p90 wall time, for before/after comparisons |
| `npm run build:web` / `npm run build:desktop` | Web bundle / Tauri Mac app |

`test:affected` can miss tests that read files from disk (catalog, assets, changelog); `npm test`
and CI run them all.

## Baseline (Nov 23-30, 2026, before this change)

From `npm run ci:metrics` and job timings of sampled runs. GitHub's API returns the newest 1,000 runs,
which covered about three days of a 2,487-run week.

| Measure | Value |
|---|---|
| Runs started in the week | 2,487 |
| Required checks on a pull request, wall time | CI 4.2 min median; CodeQL 9.4 min median (Rust analysis 7.6 min) |
| Slowest job | Visual checks shard, 18-34 min, 12 shards per run (about 4.5 runner-hours per run) |
| Visual checks on pull requests | 113 runs, 72 cancelled by a newer push, 22 failed, 16 passed |
| Map performance | 7.0 min median on 123 PR runs (25 s of that was fetching full history) |
| Frontend job | 3.8 min: install 0.5, lint 0.3, types 0.7, tests 1.7, two builds 0.8 |
| Rust job | 3.0 min, ran on every PR; 35 of the last 40 merged PRs changed no Rust |
| Cancelled runs | about 1 in 3 PR runs of CI, CodeQL and perf (superseded pushes; already cancelled early) |

Expected after this change, to be measured with `npm run ci:metrics` a week after merge:
required checks about 4 minutes on most PRs (the Rust scan only runs when Rust changes); about
3 runner-minutes saved per PR on the Rust job; the screenshot shards only on labelled PRs and
nightly, which was most of the week's runner time.

## Not changed, on purpose

- **Require branches to be up to date** is still on in the "Protect default branch" ruleset. Every
  merge to main makes open PRs re-sync and re-run. Turning it off is Khaneil's call (branch protection).
- Typecheck still runs in full. `tsc -b` with cached build info saves little at this size and a
  stale cache would hide errors.
- Full test suite stays in the required check (1.7 min). Affected-only tests are a local tool.

## Rollback

Revert the pull request that introduced this. Workflows return to running every step on every pull
request; nothing else depends on the scripts.
