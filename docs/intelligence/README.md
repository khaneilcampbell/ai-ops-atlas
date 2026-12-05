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
| 1b | Persist objectives in `atlas.goals` (after #629/#630); objective list in the existing Strategic objectives tab | Planned |
| 1c | Objective input from the header search and building panels (same engine) | Planned |
| 2 | Executive briefings from objectives + missions, filed in the Output Library; bounded loops reuse mission limits | Planned |
| 3 | Organizational memory categories and provenance on 0003; knowledge relationships table; retrieval budget | Planned |
| 4 | Team selection across department members; versioned skills registry from work kinds | Planned |
| 5 | Execution events (`objective.*`, `task.*`) on the missions event table; n8n inventory before any new workflow | Planned |
| 6 | Decision workspace with weighted matrices; Scenario Lab reuse (`src/intelligenceCore/scenarios.ts`) | Planned |
| 7 | Evaluation datasets and model routing on the Model Intelligence Lab | Planned |
| 8 | Improvement proposals and Opportunity Radar | Planned |
| 9 | Executive dashboard inside existing tabs (no new navigation) | Planned |
| 10 | City digital twin hooks on existing buildings (verified activity only) | Planned |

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
