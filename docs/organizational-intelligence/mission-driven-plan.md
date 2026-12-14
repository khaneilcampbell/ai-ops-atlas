# Mission-driven organizational intelligence: plan and status

Khaneil's 22-section brief (2026-12-11). Phase 1 audit (read-only, main 9f443fb) delivered as a PDF
in the project files; this page keeps the plan and the status of each piece in the repo.

Status words: proposed, implemented (on main), configured (set up in production), executed (ran in
production), verified (checked by Khaneil or an independent check).

## Phase 1: Strategic foundation
| Step | What | Status |
|---|---|---|
| 1 | Organizational charter: `catalog/organization/charter.yaml` + validator ([charter.md](charter.md)) | implemented (PR #692) |
| 2 | Migration 0016: goal registry fields (rationale, responsible department, review cadence, risks), `atlas.goal_versions` history, `atlas.programs` + `program_goals` (PRG-001..003 seeded from `src/strategy/programs.ts`), `missions.program_id` (nullable), `atlas.charter_versions` (private wording). Owner-only routes `GET strategy/foundation`, `POST strategy/charter`, `POST strategy/<code>/registry` (`server/data/foundation.ts`) | implemented (PR #692); applied to production 2026-12-11 on Khaneil's OK (PRG-002 links only the goals in the database: BJR goals live on the device) |
| 3 | Work kinds on contract plays (strategic, standing, maintenance, incident); only strategic plays credit goals. Every play in `catalog/*.yaml` has a required `kind`; `PLAY_INDEX` and `HANDOFF_INDEX` give a goal only to strategic plays, so CI, health pings, Executive ticks and reminders keep their play reference but stop counting as goal work. Runs already recorded keep their old goal_id (cleanup is a data change, Khaneil's call) | implemented (PR #692) |
| 4 | Canonical links. One team map: Khaneil picked "Teams decide" (2026-12-11), so mission departments take their leads and members from the teams in `src/catalog/essentialRoles.ts` (Sofia leads Business Operations work, Leila Product & Growth research, Priya sits with Connor in Reliability & Security); buildings and desks are unchanged. `reportsTo()` derives who reports to whom (member to team lead, lead to Yusuf, Yusuf to Khaneil) and the Explorer draws it. Missions link to the goal they serve in the Explorer. Outcome checks joined to missions moved to the decision/action/outcome thread (0017). The live n8n orchestrator must route research by work, not department, before live research runs again | implemented (PR #692); n8n orchestrator republished 2026-12-14 on Khaneil's OK (version b4f3b9ff, accepts both routings) |

## Later phases
2 context protocol, 3 Yusuf's mission planning, 4 collaborative execution, 5 outcome intelligence,
6 organizational learning, 7 pilot programs (Program 002 is built by the Business Operations thread,
PR #691), 8 proactive intelligence. Each starts only after the one before is checked.

Split with the thread "Build decision, action and outcome cycle" (Dec 11): decision proposals, action
ledger, independent verification, mission outcome states and the outcome-to-mission join belong to
that thread (its migration follows 0016). This plan keeps the charter, goal registry, programs, play
kinds, department map, context protocol, mission planning, capability matching and deliverable passing.

## Key audit findings
- No charter (fixed by step 1). Programs existed only as a code constant.
- No mission has a goal; 1 mission ever (ATLAS-002).
- Goal credit counts routine runs: CI, health checks and pings are attributed to goals through
  contract plays (fixed by step 3).
- Agents receive no organizational context before execution (Phase 2).
- Two department maps disagree: `src/missions/departments.ts` and `src/catalog/essentialRoles.ts`
  (fixed by step 4).
- Later mission steps don't receive earlier deliverables (Phase 4).
