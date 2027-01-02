# Continuous improvement baseline (ATLAS-EVOLVE-001)

Atlas improves itself only against evidence. Before any improvement is proposed, tried or kept, this
baseline says where Atlas stands today, so a later change can be compared with it. It is read only:
it stores, grants, schedules and calls nothing.

- Logic: `src/evolve/baseline.ts` `evolveBaseline` (pure). It reuses the workforce scorecard's
  definitions (`src/accountability/workforceScorecard.ts`: verified mission, trouble and recovery,
  Khaneil's moves) instead of copying them.
- Read: `server/evolve/baseline.ts`, 8 batched `SELECT`s per read, no polling.
- Route: `GET /api/missions/evolve/baseline` (owner only, behind Access); Mac app
  `missions/evolve/baseline` (`src-tauri/src/live.rs` `app_read_path`).

## Rules

- Dry runs never count as execution or as outcomes.
- Execution (work finished) and outcome (work verified, objectives reached) are separate fields.
- A metric with no evidence is `null` ("not measured"), never 0. Every metric carries its `sample`
  and `source`.
- Activity (events, runs, messages) is never counted as productivity.
- An objective counts as reached only when a measurement Khaneil verified meets its numeric target.

## The eleven metrics

| # | Metric | Read from |
| --- | --- | --- |
| 1 | Objectives reached, goals with a target, live missions linked to a goal | `goals`, `goal_measurements`, `missions.goal_id` |
| 2 | Live missions: execution rate apart from verified rate | `missions`, latest deliverables |
| 3 | Deliverables verified, independent reviews passed | `mission_deliverables`, `deliverable_reviews` |
| 4 | Recovery: troubled live tasks that still completed | `mission_tasks`, `mission_events` |
| 5 | Completion hours (median, mean), created to completed | `missions` |
| 6 | Live cost per verified mission and per verified deliverable | `mission_tasks.cost_usd` |
| 7 | Academy competency: latest independently graded attempt | `academy_assessments` |
| 8 | Knowledge reuse: memories used, lessons verified and retrieved | `memory_items` |
| 9 | Khaneil's hands-on moves per live mission | `mission_events` |
| 10 | Improvements validated against this baseline | none yet: `null` until the improvement registry (EV-8) |
| 11 | Governance violations | none yet: Atlas keeps no violation record, so `null` |

## Dec 31 starting point (counts only)

Checked by hand against production on 2026-12-31: 12 live missions, 0 linked to a goal; 7 completed,
2 verified; 4 goals with a numeric target, 0 measured; 3 of 18 latest live deliverables verified;
0 of 4 independent reviews passed; median 12 hours to complete; $2.55 live spend; about 7.8 hands-on
moves by Khaneil per live mission.
