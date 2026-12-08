# Outcome intelligence, Phase 1

Khaneil's brief "Atlas — Organizational Intelligence & Outcome-Driven Operations" (2026-12-06), Phase 1:
make Atlas tell agent activity apart from real results, starting with one mission end to end.

Goals → Missions → Collaboration → Execution → **Evidence → Outcomes** → Learning → Improved decisions.
This phase builds the two bold steps. The rest stay where they are until their phase.

## What was checked first (2026-12-06/07, production)

| Area | Finding | Status |
|---|---|---|
| Goals | `atlas.goals` is the one goal registry (Compass + Benjaire objectives). LS-001 is confirmed but has no measure in production yet; the seed (count, 3 a week) lands with #649 | partial |
| Outcome evidence | `goal_measurements` with owner/agent/system origin and `owner_verified_at` exists. 0 rows | implemented, unused |
| Run attribution | 1,323 runs in `agent_runs`, 1 with a goal. Last week Grace's, Elijah's, Nina's and Jordan's automations ran 131 times, none stamped with LS-001, none with a reported cost | partial (#649 stamps new runs) |
| Missions and deliverables | `missions`, `mission_tasks`, `mission_deliverables` (with `verified`), `department_handoffs` exist. 1 mission, 2 deliverables (1 verified) | implemented, barely used |
| Run feedback | `run_feedback` table exists. 0 rows | configured, unverified |
| Lessons | 4 lesson rows, all the same unverified failure note: no dedupe | partial |
| Execution states | Evidence-based run states (`src/operations`, draft #643) | open PR |
| Objective lifecycle, eval cases | `src/objectives` (draft #638) | open PR |
| Outcome levels, verdict, confidence, next action | Nothing | **missing: built here** |

Runs are recorded under the automation's id (for example `career-execution` for Grace), not the agent's,
so the check counts a mission's work through the contract plays index (`src/missions/playIndex.data.ts`).

## Decisions

1. **No new goal list, agent or dashboard.** A mission (`src/outcomes/missions.ts`) points at a goal that
   already exists in Compass and at agents that already exist. Priya (atlas-health-monitor) already had a
   planned "outcome verification" play; it is now configured.
2. **Six steps, each with its own proof** (`src/outcomes/ladder.ts`): workflow ran, task completed,
   deliverable produced, deliverable verified, real-world outcome achieved, strategic goal advanced.
   A lower step never stands in for a higher one.
3. **Only verified numbers make an outcome**: entered or confirmed by Khaneil, or computed by Atlas from its
   own records. An agent's own number stays unverified. A week with no verified number is "unverified",
   never zero and never done. An open week can be "achieved" early but never "short".
4. **Fixed rules, no model.** Same evidence, same answer. The database refuses an "achieved" row without a
   verified figure at the target, so a bug in code can't fake one.
5. **Feedback, not control.** Each check gives Yusuf (agent-operations-lead) a signal (keep, reprioritize,
   unblock, needs Khaneil) with the reason, and the Executive the same signal without the evidence detail.
   Neither changes anything on its own; Khaneil keeps every approval.
6. **Append-only history.** A later check with new evidence adds a row; the latest wins; nothing is edited.

## How it fits

```
Compass goal (LS-001, count, 3 a week)          Khaneil records applications sent (verified)
        │                                                    │
        ▼                                                    ▼
Mission "ascend-applications" ──► gatherEvidence (counts only) ──► evaluateOutcome (fixed rules)
  Grace accountable                  agent_runs (+ automations)          six steps, verdict,
  Elijah, Nina, Jordan support       tasks, mission_tasks (live)         confidence, resources,
  Priya verifies                     mission_deliverables (not dry run)  next action, feedback
                                     goal_measurements                          │
                                                                                ▼
                         atlas.outcome_evaluations (append-only) ◄── POST outcomes/evaluate
                                     │                                (Khaneil, or Priya's key from
                                     ▼                                 the weekly n8n check)
                         GET outcomes ──► Yusuf / Executive signal, Output Library weekly note
```

## Data model (migration 0012)

`atlas.outcome_evaluations`: mission key, goal id and code, window start and end, highest proven step,
outcome (`achieved`, `short`, `unverified`), baseline, target, actual, confidence (`high`, `medium`,
`low`, `none`), the six steps with reasons, evidence (counts and measurement figures, no record text),
resources (runs, failed, goal-stamped, runs with a cost, cost, tokens, cost per outcome, activity without
outcome), next action, feedback, evaluator, rules version, idempotency key, correlation id. Append-only
(update and delete refused). Undo: `0012_outcome_evaluations.down.sql`.

Confidence: **high** = verified and every figure has a link or came from Atlas itself; **medium** = verified
by Khaneil without a link, or a week still open; **low** = only agent activity or an unverified number;
**none** = nothing at all.

## Contracts

| Route | Who | What |
|---|---|---|
| `POST /api/data/outcomes/evaluate`, `POST /api/hooks/data/outcomes/evaluate` | Khaneil; the `outcome-evaluator` key (Idempotency-Key required) | `{ mission?, at?, correlationId? }`: check the week holding `at` (no future dates), store one row per distinct evidence, answer it |
| `GET /api/data/outcomes`, `GET /api/hooks/data/outcomes` | Khaneil; keys with `outcomes` | Each mission's latest check per week, last eight weeks |

Agent keys only ever see missions on standard goals; personal and health goals stay Khaneil's. The
task-writer key and every other key get 403. Weeks run Monday 00:00 New York (05:00 UTC; an hour off
during daylight time, which only moves Sunday-night entries).

## n8n

| Workflow | State | Model | Runs |
|---|---|---|---|
| Priya · Weekly outcome check `esFhtfYXI8NZRjTb` | Unpublished draft | none | Pinned test 2256 (2026-12-07) |
| Compass · Evidence chain (Elijah prototype, Grace case-study pick, Nina page, Priya check) `WILfWJPKiKylx0U2` | Unpublished draft | Haiku, 3 calls, $0.06 cap | Pinned test 2310 (2026-12-07), all checks pass |
| Atlas · Business data counts `Bkdibku0CxRJZMwZ` (daily 6:30am once published) | Unpublished draft | none | Test runs 2312/2313 (2026-12-07), POST pinned |
| Leila · Validate a customer problem `fLSNv8UT4wgZGlNz` | Unpublished draft | Haiku, 1 call, $0.02 cap | Pinned test 2305 (2026-12-07), all 7 checks pass |

Mondays 9:05am New York it checks last week, then saves a short note to the Output Library. Source:
`ops/feeds/outcome-check.workflow.js` (build: `node ops/feeds/build-sdk.mjs outcome-check`).

## The Compass test (last week, Nov 30 to Dec 7)

From production counts: Grace's team ran **131 times**, none stamped with LS-001, none with a reported cost,
no tasks or deliverables for LS-001, and no applications count recorded. The check says:

- Workflow ran: **yes**. Task, deliverable, verified deliverable: **no**.
- Outcome and goal: **unverified**, confidence **low**, "activity without a verified outcome".
- Next: set LS-001's measure in Compass (count, 3 a week), then record each week's applications sent.
- Yusuf and the Executive: **needs Khaneil**. Don't count agent activity as progress.

That is the honest answer, and the point of this phase.

## Tests

- `src/outcomes/outcomes.test.ts`: runs never make an outcome; unknown stays unverified; agent numbers
  ignored until verified; sums and the target; open weeks never short; cost per outcome unknown when a run
  reported no cost; feedback signals; the Executive gets no figures; determinism; windows; the mission
  points at real goals, agents and programmes, and its verifier isn't one of its own agents.
- `server/data/outcomes.test.ts` (PGlite, real migrations): 503 before 0012; keys refused; runs counted as
  activity only; Khaneil's verified count makes the week achieved; same evidence writes one row; rows can't
  be changed or deleted; the database refuses a forged "achieved"; bad input refused; history read back.

## Turning it on (Khaneil, after the pull request merges)

Each key can be its own Cloudflare Pages secret named `ATLAS_KEY_<AGENT ID>` (dashes become underscores, e.g.
`ATLAS_KEY_BUSINESS_COUNTS`), so adding one never means retyping `ATLAS_DATA_KEYS`, which Cloudflare can't show
back. A pair in `ATLAS_DATA_KEYS` still works the same.

1. Apply migration 0012 (`scripts/db-migrate.mjs`).
2. Update LS-001 in production to count, 3 a week (the #649 seed).
3. Add an `outcome-evaluator:<new key>` pair to the site's `ATLAS_DATA_KEYS`, and the same key to a new n8n
   bearer credential "Atlas outcome checks key" on the "Check last week" node.
4. Publish the n8n workflow when you're happy with the test note.
5. Agents reading each other (same pattern, one key each): `nina:<key>` (if not set yet) with the n8n credential
   "Atlas data (Nina)" on Nina's "Read Grace opportunity" node, and `sofia:<key>` with "Atlas data (Sofia)" on
   "Read Andre memo" in Commerce · Design product. Both are read-only Library grants in `server/data/policy.ts`
   (`NINA_READS`, `SOFIA_READS`); without a key the read is a stated gap and the run goes on unchanged.
6. The finished handoffs: `compass-mission:<key>` with an n8n credential "Atlas data (Compass)" on "Read Elijah
   project" and "Read Grace opportunity" in the evidence chain, and `leila:<key>` with "Atlas data (Leila)" on
   the two Library reads in Leila's problem validation (`LEILA_READS`). Without a key the chain stops at its first
   step with the reason, and nothing calls Claude. Publish each only with your OK; both stay run-by-hand.
7. Business data counts: apply migration 0013 (`business_counts`), add `business-counts:<key>` to
   `ATLAS_DATA_KEYS` and the same key to an n8n Bearer credential "Atlas data (business counts)" on "Send counts
   to Atlas". Then publish it: every day it sends the four tables' counts (numbers only) and
   `GET /api/data/business-counts` shows the latest, 30 days of totals and any table not counted for two days.

## Gaps and risks

- **Only one mission.** Commerce (Genesis) and engineering (Frontier) missions are Phase 5.
- **Runs without a goal** count as the mission agents' activity, which can include work for another goal
  (Nina's site checks serve LS-007 too). They never count toward the outcome, only toward "spent".
- **Most runs report no cost**, so cost per outcome stays unknown until agents report it.
- **Yusuf reads the signal; nothing acts on it yet.** Mission prioritisation that uses it is a later phase.
- **No screen yet.** Showing outcomes in Compass and the Command Center is Phase 7, with design options
  for Khaneil to pick first.
- **Budget watch copy** (`ops/feeds/budget-caps.json`) gains the new automation; the published budget
  watch keeps its older copy until it is rebuilt. No spend is affected (the check makes no model calls).

## Spend

$0 a month: no model calls, one n8n run a week, one small database row a week. The $40 all-agent cap is
unchanged.

## Next phase

Phase 2, the four handoffs (Leila's validation, Grace's case study pick, Elijah's prototype, Nina's
publish) as durable contracts with schemas, correlation ids, idempotency, retries and approvals, each
handoff's deliverable feeding this check's "deliverable verified" step.
