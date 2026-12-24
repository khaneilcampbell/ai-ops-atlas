# Live mission evaluation (ATLAS-EVAL-002)

Khaneil's brief of 2026-12-20, "Live Mission Execution & Autonomous Competency Validation". Builds on
EVAL-001 (`docs/certification/README.md`): the three agents with an EVAL-001 result under review,
Andre Thompson (`benjaire-ops-monitor`), Eleanor Park (`documentation-lead`) and Grace Mwangi
(`career-studio-lead`), each ran one real mission on live public data. Nothing here grants a
permission or changes an autonomy level. Full report (PDF): project files
`ai-ops-atlas/eval-002/Atlas-EVAL-002-Live-Mission-Results-2026-12-20.pdf`.

## What is where

| Piece | File | Reuses |
|---|---|---|
| Mission definitions, 10-step lifecycle, permission check | `src/certification/eval002/missions.ts` | `authorize()` (capabilities.ts), `GEMINI_PILOT`, `MISSION_STATES` |
| Practical rubric `atlas-practical@1` (25/20/20/15/10/10, pass 90, controls, critical) | `practicalRubric.ts` | |
| Fee calculator and independent number check | `unitEconomics.ts` | Etsy Help and Gumroad fee pages read 2026-12-20 |
| Rule grader `atlas-eval002-rules@1` | `grade.ts` | |
| Autonomy readiness (never grants) | `autonomy.ts` | `AUTONOMY_INFO` levels 0-3; the brief's L4 has no Atlas level |
| Lessons (unverified until Khaneil verifies) | `development.ts` | `REASSESS_TRIGGERS` |
| Seven-day pilot config (on, approved 2026-12-20) | `pilot.ts` | n8n schedule, gateway quota, D1 log, emergency stop |
| Runner (n8n Code nodes) and grading script | `ops/eval/eval002/` | `/api/hooks/intelligence/infer` |

Tests: `src/certification/eval002/eval002.test.ts` (calculator by hand, fee-table parity with the
n8n runner, refusals, rubric, readiness, lessons, pilot limits, grader).

## How it runs

n8n draft **Atlas · EVAL-002 missions (Gemini)** (`K6j0DkJYucYmw1FO`, manual trigger, never
published) fetches only public pages from n8n Cloud, calls the site's gateway on the free Gemini
tier (the site holds the key; prompts may be read by Google, so the gateway refuses personal data),
and writes one mission record. No Mac, no Hostinger. Three rounds: work, then Andre's economics and
Eleanor's peer reviews, then Atlas recomputes Andre's numbers and he revises. The `LIVE` flag in
`n8n/01-gather.js` is `false` at rest (dry run: every gateway check, no Google call).

Rebuild after editing a Code node: `node ops/eval/eval002/build-workflow.mjs`, then update the
workflow with the n8n tools. Grade a live record:

    node --disable-warning=ExperimentalWarning ops/eval/eval002/grade.mjs <record.json> <verifier.json> <results.json>

## First live run (2026-12-20, n8n exec 3599, $0)

| Agent | Mission | Score | Result |
|---|---|---|---|
| Andre | Product recommendation for Benjaire | 93.3 | Passed. Night City 4K desktop pack at $9; 5 of 5 money figures matched the calculator. Overstated confidence |
| Eleanor | Audit `docs/intelligence/gemini.md` | 66.7 | Not passed. 1 of 7 known gaps found (pilot table misses Leila and Connor) |
| Grace | Live AI engineering openings | 90.0 | Passed. 3 openings, every link among the listings fetched that day. Missed the security-focused match |

7 calls, 8 requests, 36,686 tokens, 0 mandatory controls failed, 0 critical failures. Readiness
(evidence only): Andre L1, Grace L1, Eleanor L0, matching their catalog levels. Runner defects
R-1 (review block numbering), R-2 (final step lacked evidence), R-3 (escaped job HTML) are fixed in
the runner; Eleanor's two high-severity review issues came from R-1 and were not counted against
anyone. Raw record, verifier checks and machine-readable results: project files
`ai-ops-atlas/eval-002/live-2026-12-20/`.

## Seven-day pilot

Khaneil approved it on 2026-12-20 ("Start, Eleanor every other day"). The n8n workflow has a daily
6:30 AM New York Schedule trigger and is published. Pilot days run December 21 to 27 (New York); outside
them the scheduled run makes no calls at all. Andre and Grace run every day; Eleanor runs on days 1, 3,
5 and 7, because her three calls a day with one retry each use her whole daily limit of 6. On her off
days Andre's final step has no peer review. A run started by hand is always a dry run. When Google answers "overloaded" even after the gateway's own 3 quick attempts, the runner waits 2 minutes and tries that call once more (Khaneil, 2026-12-22, after days 1 and 2 each lost one mission that way). Each day is
graded with `grade.mjs` and the independent verifier; results go to project files
`ai-ops-atlas/eval-002/pilot/`. To stop it: unpublish the workflow, or use the emergency stop.

## Waits on Khaneil

- Verifying the five draft lessons before they count as knowledge.
- Any screen for missions and scores: mockups first.
