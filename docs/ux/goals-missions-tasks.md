# Goals, missions and tasks: one operating lifecycle (ATLAS-UX-003)

Khaneil's brief ATLAS-UX-003, December 24, 2026. This page is the reference for how an objective
turns into work and back into a result. It names one source of truth per thing and reuses what Atlas
already has: no new store, table, worker or workflow. Goal wording stays in the database only
(`docs`, tests and code use codes like LS-004; see `src/strategy/seeds.ts`).

## 1. The lifecycle

```
Objective ──► Mission ──► Tasks (steps) ──► Assigned agents ──► Execution ──► Deliverables ──► Evaluation ──► Objective progress
atlas.goals   atlas.missions  atlas.mission_tasks  plan + catalog      mission engine    mission deliverables   receipt + reviews   goal_measurements
```

| Stage | Responsibility | Source of truth | Status words | Tied to its parent by |
|---|---|---|---|---|
| Objective | What Khaneil wants and how success is measured | Postgres `atlas.goals` (drafts in `src/strategy/seeds.ts`, Benjaire drafts BJR-001..008 in `src/business/objectives.ts`, stored as `atlas.goals` rows when activated) | proposed, active, paused, achieved, dropped (or archived) | `parent_id` (vision → domain → annual) |
| Mission | One planned piece of work toward an objective | `atlas.missions` (`server/missions/engine.ts`) | `MISSION_STATE_LABEL` in `src/missions/types.ts` | `goal_id`, or a "No goal, because ..." first constraint |
| Task (mission step) | One step an agent or Khaneil does | `atlas.mission_tasks` | mission task states | `mission_id`, `depends_on` |
| Assigned agent | Who does a step | the plan (`src/missions/planner.ts`) over `catalog/*.yaml`; grants only in `src/intelligence/capabilities.ts` | from the catalog | the step's agent id |
| Execution | The run itself | `atlas.mission_events`, `atlas.agent_runs`, n8n executions | run states | `mission_id`, correlation id |
| Deliverable | What the run produced | mission deliverables and the Output Library | review verdicts (`deliverable_reviews`) | mission and step |
| Evaluation | Did it work, with evidence | `src/missions/receipt.ts` `missionReceipt`, derived on read, never stored | successful, unverified, partial, failed, cancelled, blocked, in progress | the mission |
| Objective progress | Movement toward the success criteria | `atlas.goal_measurements` (verified or computed numbers only) | measured, verified, not measured | `goal_code` |

Open work that is not a mission step stays where it is today:

| Kind | Source | What it is |
|---|---|---|
| Database task | `atlas.tasks` | A to-do filed by an agent, an automation or the server (follow-ups, hand-overs, CI escalations, remediation). No worker reads this table by design: `queued` is its default and means "open", not "waiting for a machine". `src/tasks/triage.ts` sorts each one into a lane with an owner. |
| Device task | `atlas:tasks` on the Mac (Task Center) | Khaneil's own tasks on that device. |
| Executive task | `atlas.exec_tasks` | Steps of an executive goal; mirrored to `atlas.tasks` by `server/executive/engine.ts`. |

## 2. The one link rule (UX-003A, built)

**Every mission names its goal, or says why it serves none.**

- The link is `atlas.missions.goal_id`, set by the engine from `goalCode` (`objectiveGoal`). The engine
  refuses a goal that isn't active, past its date, or over its approved live budget.
- A standalone mission carries `No goal, because <reason>` as its first constraint (`goalLink.ts`).
- `src/strategy/goalLink.ts` is the one place that reads the link: `missionLink` (goal, standalone,
  unlinked), `missionsForGoal`, `linkSummary`. Business objectives (`missionsFor`) and Today read it.
- `NewMission` in `src/missions/client.ts` requires `goalCode` or `noGoalReason`, so a screen can't
  file an unexplained mission without a type error. Places with no goal picker send a fixed reason
  from `STANDALONE_REASON` (Run button, Scenario console, Meetings console).
- Today's "no goal" list asks to link only unlinked missions. Standing program missions and one-off
  runs said why already, so they aren't listed as things to fix.
- The engine now enforces it (UX-003, Dec 24): `createMission` refuses a mission with neither a goal
  nor a reason (`goalLinkProblem` in `src/strategy/goalLink.ts`), and files nothing. Mission Control
  conversations ask with the shared "Goal it serves" picker (`components/GoalPicker.tsx`, design A,
  Dec 24; Send stays off until a goal or a reason is picked, `pickedGoalLink`). Executive requests
  (`executiveStore.ts`) have no screen that sends them today and send `STANDALONE_REASON.executive`. A Mac build older than this change that posts without
  either gets the refusal message instead of an unlinked mission.

## 3. Operational truth (UX-003C, proposed)

Dashboards use one set of words. Each maps from existing states; nothing new is stored.

| Word | From |
|---|---|
| Proposed | mission DRAFT or PLANNING; goal `proposed` |
| Ready | mission APPROVED, not started |
| Awaiting approval | mission AWAITING_APPROVAL, or a step waiting for approval |
| Running | mission RUNNING |
| Blocked | mission BLOCKED or PAUSED, or a step blocked |
| Completed | mission COMPLETED, receipt not successful (unverified, partial) |
| Verified successful | receipt outcome `successful` (accepted, every step and check passed, live) |
| Cancelled | mission CANCELLED |
| Unknown or unavailable | the source wasn't read (shown as `–`, never 0) |

A completed workflow or mission is never shown as a business result without a receipt and, for an
objective, a verified measurement.

## 4. Backlog

| Step | What | Needs |
|---|---|---|
| UX-003A | One link rule (this change) | built |
| UX-003A UI | Compass › Objectives goal card (design A, picked Dec 24): three answers (Work on it, Proven, Progress), the goal's missions with the truth words, and "Plan a mission for this goal", which opens the existing New mission form with the goal picked (`requestGoalMission`). Logic in `src/strategy/goalCard.ts`, screen `views/strategy/GoalMissions.tsx`, check `visual/goal-card.web.ts` | built |
| UX-003 rule | Engine refuses a mission with no goal and no reason | built |
| UX-003B | One task list (owned by the UX-004 navigation work, agreed Dec 24): mission steps, database tasks (with triage lane and owner) and device tasks, each with its parent goal and mission, source, owner, whether an agent may run it, blockers and evidence | mockup pick; no worker, no auto-run |
| UX-003C | Truth words with a reason on mission rows (design A, Dec 24): Missions list and the Mission Control live card use `components/MissionTruth.tsx` (`missionLine` + receipts via `missions/useReceipts.ts`). The Production line's running card and Meetings still use the five status words | built for mission lists |
| UX-003D | Consolidated planning: Compass as the one goal list, Business reads Benjaire goals from it, Ask palette gains the goal picker | Khaneil's approval (navigation, renames, the Business > Goals device data) |

Not planned without Khaneil's word: backfilling goals onto old missions, closing stale database
tasks, a task worker, or any change to autonomy, approvals or grants.
