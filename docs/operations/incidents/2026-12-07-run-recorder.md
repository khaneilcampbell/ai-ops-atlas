# Incident: run recording refused from Dec 7 to Dec 10

Status: root cause confirmed, fix on the Operation Atlas "Restore & Prove" pull request. Backfill and
the n8n change wait on the merge and Khaneil's OK.

## What happened

From the deploy of #649 (merged Dec 7, 04:07 UTC), every call the n8n workflow
"Data Intelligence · Agent Self-Reports" (`SBtrX3tY3OKT8qzn`) made to `POST /api/hooks/data/runs/mirror`
that carried a run for a goal-linked contract play was answered with HTTP 400
"A value has the wrong format." The workflow still finished green.

| Day (UTC) | Rows added to `atlas.agent_runs` |
|---|---|
| Dec 6 | 353 |
| Dec 7 | 21 |
| Dec 8, 9, 10 | 1 each (the Task Writer, which records its own runs) |

Meanwhile n8n ran about 146 executions a day with no failures. Every Atlas view that counts runs
(Agents, Operational Intelligence, agent reports, the learning loop) showed a frozen picture, and no
alarm fired.

## Root cause (reproduced, not assumed)

#649 (mission contracts, merged Dec 7 04:07 UTC) added run-to-goal attribution. Its goal lookup,
`goalsByCode` in `server/data/runRecorder.ts`, bound a JS array to `code = ANY($1::text[])`.

The site's postgres.js client runs with `fetch_types: false` (`server/data/db.ts`). Without the type
catalog, postgres.js can't encode an array parameter and sent `["LS-003"]` as the text `LS-003`.
Postgres refused it as `22P02 malformed array literal: "LS-003"`. The API maps 22P02 to
400 "A value has the wrong format." Any batch with no goal-linked play skipped the lookup and still
worked, which is why a few rows kept arriving.

How it was confirmed (Dec 10):

1. Pulled the exact batch Atlas refused from n8n execution 2886 (8 runs for Sofia's automations).
2. Ran it through `recordAgentRuns` against PostgreSQL 16 with the production client settings
   (`withDb`). Result: `22P02 malformed array literal: "LS-003"` on the goal lookup query.
3. Checked that the rest of the statement parses on production data with a read-only query
   (`jsonb_to_recordset` of the same rows): fine.
4. The new real-Postgres test fails on the old code with production's exact message and passes on
   the fix.

Why tests missed it: the unit tests use PGlite, which accepts JS arrays.

## Fix

- `goalsByCode` passes the codes as JSON text (`$1::jsonb` with `jsonb_array_elements_text`), the
  convention the rest of the server already uses for lists.
- `server/data/runRecorder.pg.test.ts`: the mirror route end to end on real PostgreSQL through the
  site's own client: the refused batch, re-sending it (no duplicates), running to finished, handoff
  tasks once. CI's frontend job now has a throwaway `postgres:17` service for these tests.
- `server/sqlParams.test.ts`: fails if any server SQL binds `$n::type[]` again.
- Self-Reports gets a last node, "Stop If Atlas Refused" (`ops/self-reports/n8n/stop-on-refusal.n8n`).
  It fails the execution after the run log row is saved, so the error workflow emails ops and the
  Task desk files a task. Live since Dec 10 (n8n version 0f2bfd81), with Khaneil's OK.

## Backfill

After the fix is deployed, one hand run of Self-Reports re-sends the runs it reads for every agent.
The mirror is keyed by source + external run id + catalog id, so runs already recorded are left
unchanged and nothing is counted twice (covered by the real-Postgres test). n8n still keeps the
executions back to Dec 6. The 30-minute workflows (Nina's reliability monitor, the Executive Schedule)
roll off first, so the backfill should run as soon as the fix is live. Check after: rows per day for
Dec 7 to Dec 10 against n8n's execution counts per workflow.

Done Dec 10, 22:28 UTC: hand run 2915 sent 11 batches and Atlas refused none. 930 runs were new,
the rest already recorded or updated. Recorded runs per day became Dec 7: 262, Dec 8: 240, Dec 9: 244,
Dec 10: 205 (before: about 1 a day). `idempotency_key` is unique, so no run was recorded twice.

## Follow-ups

- Run more of the data API tests on real PostgreSQL, not only the run mirror. `data.test.ts`,
  `executive.test.ts` and `memory.test.ts` have an external mode (`ATLAS_TEST_DATABASE_URL`) that CI
  never ran: on an empty PostgreSQL 16 database on Dec 10, 62 of their tests failed. Some may be test
  setup that drifted, some may be more driver gaps like this one. Worth its own pull request.
- Done (#688): the production health report has a "Run ledger" check (`server/runLedger.ts`). It
  compares the n8n runs of workflows Self-Reports records that started 26 to 50 hours ago with
  `atlas.agent_runs`, and is degraded when more than 2% are missing. Mission Control > Production
  health shows it, and the daily System Health Check files it as a finding. On Dec 8 it would have
  shown 239 of 240 runs missing.
