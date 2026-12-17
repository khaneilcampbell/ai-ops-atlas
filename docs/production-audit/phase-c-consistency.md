# Phase C: architecture and data consistency

Production audit, 2026-12-07. Evidence levels as in `phase-a-baseline.md`.
Main at `b30501d` (#652 merged 04:50 UTC).

## Answers

1. **Atlas still decides "is this agent working?" in seven places.** Draft PR #643 already replaces
   them with one evidence-based layer (`src/operations/`). It is CI-green and waits only on the
   release thread. This audit adds no eighth path and recommends merging #643 next. (Verified: #643
   audit, `docs/operations/operational-integrity-audit.md` on its branch.)
2. **The production database is one migration ahead of `main`, on purpose.** Migration 12 (outcome
   evaluations) was applied with Khaneil's OK on Dec 7 01:32 UTC and lives on draft PR #653. Atlas's
   database card reports it as "ahead", not as an error. (Verified: `atlas.schema_migrations` read
   04:30 UTC; `server/data/health.ts` `ahead`.)
3. **The catalog matches n8n.** Every switched-on n8n workflow is linked from a catalog entry. The
   only mismatches are ones Khaneil chose or that are labelled honestly. (Verified: n8n read 04:20 UTC,
   `matrix.csv`.)

## 1. Status layer

| Where status is worked out today | Replaced by #643 |
|---|---|
| Agents tab "Verified running" (any success ever) | `src/operations/verification.ts` with cadence |
| Team role health (mixed agents and automations) | `canonical.ts` teams, agents and automations apart |
| Command Center needs-you list | `attention.ts` |
| Work reports source status | `SourceStatus`, shared vocabulary |
| Mission Control, Task Center, map card, Business Ops, Ask Atlas | read `operationalSnapshot` (follow-up PRs) |

Risk while #643 waits: the same agent can read "running" on one tab and "no recent runs" on another.
P2, fix = merge #643, then move the remaining five screens onto it one PR at a time.

## 2. Migrations

| Number | Where | Production |
|---|---|---|
| 1 to 7, 10 | `main` | applied |
| 8, 9 | never used (gap is harmless; nothing expects them) | n/a |
| 11 | proposed by Social Intelligence (#642 merged without it) | not applied |
| 12 | draft PR #653 | **applied** (Khaneil OK, Dec 7) |
| 13 | draft PR #653 (business counts) | not applied |
| 14 | this PR (#654), pins `atlas.refuse_change()` search path (renumbered from 13 on Dec 8) | not applied, needs OK |

Guards: `server/data/health.test.ts` now also fails if two migrations share a number or one has no
down file. Merge order note: #653 and #654 both add a number to `MIGRATION_VERSIONS`; whichever merges
second takes a one-line merge (12, 13 and 14 all stay).

## 3. Catalog against n8n

| Entry | Catalog | n8n | Verdict |
|---|---|---|---|
| atlas-engineer, atlas-qa | paused | dispatch workflows on | Khaneil's call, Dec 6 ("yes stay on"); link labels say so |
| documentation-lead | active | docs drift check is a draft | Link says "draft"; it works through its 2 owned automations (100 runs in 7 days) |
| benjaire-product-lab | active | 2 of 3 linked on | The off one is the monthly brief draft; labelled |
| Product Lab steps (competitors, customers, scoring, brief) | active, no contract | run as steps of Product Lab | Phase D: fold into Product Lab as steps |

Nothing to change in the catalog from this phase.

## 4. Stores

Postgres (Hyperdrive `atlas-db`) is the source of truth for runs, missions, memory and goals; D1
`atlas-live` holds the live feed, Output Library index and registry sheet copy. Whether any record is written to both
was not checked table by table (Not verified). Device stores (`localStorage`) are unchanged.

## Remaining risks

- P2: seven status paths until #643 merges.
- P2: migration 12 in production but not on `main` until #653 merges.
- P3: migration 14 not applied (advisor warning stays until it is).

## Regression check

`server/data/` 10 files pass; lint and typecheck clean. No app code changed in this phase.
