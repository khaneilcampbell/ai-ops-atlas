# ATLAS-AUTO-001: Autonomous Executive Operations

Khaneil's brief of 2026-12-18. Goal: approved objectives turn into planned, scheduled, verified
missions without Khaneil assigning every task, while he stays the final authority.

This page is the Phase 1 audit, the gap assessment, and step 1 (scheduled mission starts). Status
words: **proposed** (written down only), **implemented** (code on a branch or `main`), **deployed**
(on the live site), **executed** (has run for real), **verified** (checked independently).

## 1. Audit (main `6bca7f1`, live data checked 2026-12-18)

Most of the lifecycle already exists. Atlas does not need a second executive engine.

| Lifecycle step | What exists | Status |
| --- | --- | --- |
| Vision, objective, milestone | `atlas.goals` (0001, 0007, 0016): code, level (vision, domain, annual, quarterly, initiative), parent, domain, success criteria, baseline, target, unit, progress method, owner agent, sensitivity, approval required, budget, rationale, department, review cadence, risks; `goal_versions`, `goal_dependencies` (cycle-checked), `goal_measurements` | Deployed |
| Live objectives | 17 coded goals. Active: LS-001, LS-003, LS-004 ($1,000 verified revenue, owner Andre), LS-007, LS-010, LSD-001/002/004, LSV-001. **None has a budget or target date.** Benjaire OBJ-01..08 and BJR-001..008 live in code, not as goal rows | Checked live |
| Strategic plan | Mission templates (PASSION-001, CLOUD-001, ...), Director Planner (model planning off until `ATLAS_DIRECTOR_MODEL_PLANNING`), plan stored on `atlas.missions.plan` with problems list | Deployed |
| Mission and task | `atlas.missions` and `mission_tasks` with dependencies, leases, idempotency keys, review steps, approval gates; a mission links to an active objective by `goalCode` and is held to its date and approved budget | Deployed. 3 missions ever; **none linked to an objective**; ATLAS-008 blocked |
| Assignment | `assignAgents`, `agentReadiness`, `assignmentReadiness`, certification (advisory, grants nothing) | Deployed |
| Authorization | Owner approval bound to the plan (`bindingHash`), autonomy levels 1-3, owner ceiling (`server/opsControl.ts`), capability grants only in `src/intelligence/capabilities.ts`, emergency stop (fails closed) | Deployed |
| Execution | n8n Organizational Mission Orchestrator (`rCZxvlIzXlXCSr1c`), Oracle runtime queue (0023 **not applied**, VM not created yet) | Orchestrator executed (3521 on Dec 18) |
| Verification and outcome | Independent reviews, fact check, `deliverable_reviews`, `outcome_measurements`, `goal_alignment_proposals` (0022) | Deployed |
| Reconciliation | Mission heartbeat: Cloudflare Worker every 15 minutes calls `/api/hooks/mission-tick` (no model, no n8n run) | Executed |
| **Schedule** | **Nothing.** A mission starts only when Khaneil presses Start | Gap, step 1 below |

n8n executive workflows (checked through the n8n API):

- **Atlas · Executive Schedule** (`J1bzNxcwUTPC9yw9`): unpublished. Last run 3341 on Dec 13. Khaneil
  switched it off on Dec 14 to cut n8n executions (it ran every 30 minutes and found no goals). The
  catalog still says "published"; PR #703 corrects that. Not a gap: it reconciled device-only
  Executive goals, and the heartbeat Worker now covers missions with no n8n executions.
- **Atlas · Executive Dispatch** (`uNF4qBQDwVb37ygb`): published, no runs saved. Nothing has asked it
  to run, because no Executive goal (Mission Control > Executive goals, stored on the device in
  `localStorage`) has been delegated.
- **Atlas · Mission Reconciliation**: off since Dec 7; replaced by the heartbeat Worker.
- **Atlas · Decision Action**: not checked in this pass.

## 2. Gap assessment

Ranked by what blocks "an approved objective turns into verified progress".

1. **No scheduling.** Approved work waits for Khaneil to press Start. Fixed by step 1 (this PR).
2. **No objective is ready for live missions.** Active objectives have no budget (so live missions
   for them are refused) and no target date. That is Khaneil's call, not code.
3. **Two goal systems.** Executive goals (device store, Executive Dispatch) and objectives plus
   organizational missions (Postgres). Only the second has approvals, verification and the
   heartbeat. Recommendation: new work uses missions; retire Executive goals in a later PR, with
   Khaneil's OK.
4. **No resource reservations beyond budget.** An objective's budget is held by its live missions'
   budgets, and Gemini has its own atomic D1 quota. Agent workload, runtime capacity and owner review
   time aren't reserved. Step 1 adds only a running-missions cap (2) and one start per beat.
5. **Objective fields missing:** next review date, evidence requirements, risk tolerance, and the
   states blocked, at risk and cancelled (today: proposed, active, paused, achieved, dropped, plus
   `archived_at`). Small migration later; nothing needs them yet.
6. **No prioritization score.** Hard conditions decide today. The 100-point rubric stays a proposal
   until there are enough missions to calibrate it against.
7. **Executive cadence and reviews** (daily cycle, weekly review): Compass reports and Nina's weekly
   report exist. Extend them only once scheduled missions have real runs to report on.

## 3. Step 1: scheduled mission starts (implemented, not deployed)

Khaneil approves a mission as before, then may say when it should start. The existing heartbeat
starts it in that window after checking again everything that could have changed.

- **Storage:** migration `0024_mission_schedules.sql` adds `start_at`, `start_by` and `scheduled_by`
  to `atlas.missions`. No new table, queue or scheduler. Before 0024 is applied the heartbeat skips
  schedules and the schedule route answers 503.
- **Who:** only the owner route `POST /api/missions/<id>/schedule` `{ startAt, startBy? }` and
  `POST /api/missions/<id>/unschedule`. Not on the Mac app's fixed route list and not on any hook key.
- **Times:** instants only, with `Z` or an offset (a bare local time is refused). Stored in UTC; the
  screen shows New York time. At least 1 minute and at most 30 days ahead; the window (`startBy`)
  defaults to 6 hours and is at most 7 days.
- **Admission check** (`src/missions/schedule.ts` `decideScheduledStart`), run under a row lock at
  each beat. Hard conditions only, first match wins:
  - Closed mission, missed window, past deadline, objective no longer active, objective date passed,
    already running: the schedule **lapses**. It is cleared, an event says why, and the mission waits
    for Khaneil. Atlas never starts late.
  - Waiting for approval, paused, emergency stop on or unreadable, ceiling, live switch or adapter
    refusal, 2 missions already running, another start this beat: the start is **deferred** to the
    next beat. One event per reason per schedule, not one every 15 minutes.
  - Otherwise the mission moves APPROVED to RUNNING on the new event `schedule.started` (actor
    `mission-schedule`), the schedule is cleared in the same transaction, and the normal `advance`
    dispatches its first tasks.
- **No duplicates:** the start, the state move and clearing the schedule are one transaction on a
  locked row, so repeated, retried or overlapping beats start a mission once (tested).
- **Order when several are due:** priority, then the earlier start, then the code.
- **Cost:** $0. No model call, no n8n execution, no new dependency. The Worker already beats every
  15 minutes.

### Approval matrix (brief section 17, mapped to what exists)

| Class | Examples | In Atlas today |
| --- | --- | --- |
| A, autonomous internal intelligence | Read-only checks, drafts, retrieval | Dry runs, Level 1 recommendations, heartbeat reconciliation |
| B, bounded coordination | Start approved work on schedule, dispatch eligible tasks | **Step 1**: a scheduled start of a mission Khaneil approved, after the admission check. Live tasks still need the live switch, the adapter and the ceiling |
| C, owner approval | New objectives, budgets, publishing, spending, new grants | Mission approval card, objective activation, budgets, `capabilities.ts` grants, Khaneil's clicks |
| D, prohibited | Self-granted permissions, disabling controls | Grants only in code by PR; agents can't approve their own requests; the stop fails closed |

### Emergency stop and rollback

- Stop: Mission Control emergency stop (`/api/ops/control`). Due missions defer and running ones
  pause. To cancel one schedule: `POST /api/missions/<id>/unschedule`.
- Rollback: revert the PR. With 0024 applied, `0024_mission_schedules.down.sql` drops the columns;
  mission history stays in `mission_events`.

## 4. Pilot: Operation Executive Independence (proposed)

Use the work already under way instead of a new product. Commercial pilot: NS-001 (night-scene
digital product, being listed on Etsy in the "Get Benjaire its first real sale" thread) under
**LS-004** (first $1,000 of verified revenue, owner Andre). Needs from Khaneil before it runs live:

1. Apply migration 0024 after this PR merges.
2. LS-004: a target date and an approved budget (live missions under an objective with no budget are
   refused). Suggested: $3.
3. Which mission: a dry run first (free), scheduled for a set time, then one live run within budget.

The controlled conflict (two due missions, one slot) is covered by an automated test: the higher
priority starts, the other defers one beat, nothing starts twice. A live repeat needs two approved
missions and Khaneil's OK.

## 5. Next steps (each one small PR)

1. Schedule button and "Starts at" on the mission card in Mission Control (mockups first).
2. Link the NS-001 pilot to LS-004 and run it (needs the decisions above).
3. Objective fields: next review date, evidence requirements, more states.
4. Retire device-only Executive goals into objectives and missions (needs Khaneil's OK).
5. Recurring obligations: a mission template plus a recurrence rule on the same columns.
