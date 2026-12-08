# Atlas Intelligence 2.0

Khaneil's brief (2026-12-05): evolve Atlas from an operations command center into a goal-driven
operating system. Intent → Understanding → Research → Strategy → Planning → Team Formation →
Approval → Execution → Verification → Outcome Measurement → Learning.

- [Phase 0 assessment](assessment.md): what exists, what's missing, conflicts, risks, order.
- [Objective lifecycle](objective-lifecycle.md): states, events, guards.

## Roadmap

Status words: **Implemented** (code on a branch with tests), **Tested**, **Configured** (live
settings done), **Simulated** (dry run only), **Planned**.

| Phase | Increment | Status |
|---|---|---|
| 0 | Architecture assessment | Implemented (this folder) |
| 1 | Goal Engine slice: words → objective record → plan → team match → approval-ready dry-run mission, in Mission Control's plan card | Implemented, tested, simulated (dry run) |
| Gaps | Every work-kind lead holds its work's tools (7 leads were missing grants); a sensitive action Khaneil rules out ("no publishing") isn't held | Implemented, tested |
| 1b | Save objective: a proposed `OBJ-###` goal in `atlas.goals` (POST strategy/objectives, web, Khaneil only); confirm, pause, drop | Implemented, tested on PGlite; live once #638 merges (no migration) |
| 1c | Plan an objective from the header search and building panels (opens Mission Control with the words) | Implemented, tested |
| 2 | Executive briefing: saved objectives and missions in the Compass daily, weekly and monthly reports (page and scheduled site report) | Implemented, tested; the n8n schedule stays a draft until Khaneil publishes it |
| 3 | Memory rules for an objective: verified facts vs labelled leads, provenance line, retrieval budget, personal domains closed (`memory.ts`) | Implemented (logic), tested; relationship table proposed only ([memory.md](memory.md)) |
| 4 | Work kind versions; team ranking across a department (`workKinds.ts`). Agent skills are the separate skill registry (#669) | Implemented (logic), tested |
| 5 | Execution events `objective.*` and `task.*` in `mission_events`' shape (`events.ts`) | Implemented (logic), tested; not written to the database yet |
| 6 | Weighted decision matrix that files Khaneil's choice in the Compass decision journal (`decisions.ts`) | Implemented (logic), tested; no screen yet |
| 7 | Evaluation set with a pass-all gate; model routing per plan step, tier 0 while AI spend is paused (`evaluation.ts`) | Implemented, tested; simulated (no model calls until Jan 1) |
| 8 | Improvement proposals ("Atlas suggests" in the plan card), suggestions only (`improvements.ts`) | Implemented, tested |
| 9 | Saved objectives in the Compass Overview and Objectives tab (no new navigation) | Implemented, tested |
| 10 | City hooks: a building's panel shows live mission work n8n accepted, verified only (`city.ts`) | Implemented, tested; no 3D change |

Standing limits: dry runs until Khaneil OKs live; no n8n workflow published without his OK; no
migration applied without his OK; no new tabs; agents get desks, buildings don't move.

## Phase 1 code

- `src/objectives/lifecycle.ts`: the 13 states and `moveObjective`.
- `src/objectives/goalEngine.ts`: `buildObjective`, `matchTeam`, `milestonesOf`, `alignmentOf`,
  `objectiveProblems`.
- `src/intelligenceCore/conversation.ts`: drafts now carry `objectiveRecord`.
- `src/objectives/journey.ts` + `src/views/core/ObjectivePanel.tsx`: the objective inside the plan card, in the "A · Journey" design Khaneil picked on 2026-12-05 (three answers, numbered steps, done means, quick questions; the old graph and checks fold under Details).
- Tests: `src/objectives/objectives.test.ts` (lifecycle, decomposition, matching, five end-to-end
  scenarios: Benjaire product research, business revenue, technical feasibility, career gap,
  competitor research). Screens: `visual/goal-engine.web.ts`.

## Phases 1b to 10 code (2026-12-06, Khaneil: "finish phases and fix gaps")

- `src/objectives/persist.ts` + `server/data/strategy.ts` `saveObjective`, `confirmObjective`: saved objectives.
- `src/objectives/entry.ts`: header search and building panel entry points.
- `src/strategy/reports.ts` "Mission Control" fact; `server/data/strategyReports.ts` reads missions by state.
- `src/objectives/memory.ts`, `workKinds.ts`, `events.ts`, `decisions.ts`, `evaluation.ts`, `improvements.ts`, `city.ts`.
- Not done, on purpose: no migration (the memory relationship table is a proposal), no n8n workflow,
  no model calls, no 3D change. The event rows aren't written yet: the missions engine writes them
  once an objective is linked to a mission (after #630 adds goal linking).
