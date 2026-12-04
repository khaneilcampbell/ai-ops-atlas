# Executive Intelligence Director

Khaneil's brief of 2026-12-04: turn natural language objectives into governed, multi-department
missions coordinated from the Atlas Command Center. The Director is `atlas-executive` in
`catalog/ai-ops-atlas.yaml`, renamed. It is built on the Organizational Missions engine
(`server/missions/`, migration 0005), not on a new store. The Phase 1 audit (Claude Doc, linked
in the PR) lists what exists and what is missing.

## Phase 2 (this change)

- **One adapter list.** `src/missions/adapters.ts` says which work really runs in n8n. Each entry is
  pinned to the published orchestrator version it was checked against. The browser warns from it,
  and the engine refuses to send a live task without a verified adapter. That task is blocked as
  "Unavailable … Nothing was spent" instead of failing after approval. Update the list in the same PR
  as each department step Khaneil publishes.
- **Mission-wide limits.** `MISSION_LIMITS.maxModelCallsPerMission` (12) counts every dispatched
  attempt, retries included. `maxMissionHours` (72) stops new sends after that. Both are checked in
  the engine before any send.
- **Planning: rules plus one model call** (Khaneil's choice). `src/missions/modelPlan.ts` holds the
  contract, prompt, strict parser and merge. The model may only suggest known department work,
  success criteria and deliverables (`suggestedWork`). The deterministic planner still decides order,
  gates, agents and costs, and Khaneil approves the plan. One light-model call per objective is
  capped at $0.05 and falls back to the rules on any bad answer. It stays **off** until the site sets
  `ATLAS_DIRECTOR_MODEL_PLANNING=true`. The n8n transport for the call is a later step and needs
  Khaneil's OK to publish.

## Not yet

- Additive migration for mission classification and per-task tokens.
- One autonomy mapping across the five scales.
- More department adapters, Output Library and XLSX reports, Task Center and Workflow Visualizer
  views, Command Center stations.

## Rollback

Revert the PR. No migration, no n8n change and no new secret are involved. A task the new check
blocked stays blocked with its reason; after the revert, Retry sends it as before.
