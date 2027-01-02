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
- **Mission-wide limits.** `MISSION_LIMITS.maxModelCallsPerMission` (20 since 2026-12-30) counts every dispatched
  attempt, retries included. `maxMissionHours` (72) stops new sends after that. Both are checked in
  the engine before any send.
- **Planning: rules plus one model call** (Khaneil's choice). `src/missions/modelPlan.ts` holds the
  contract, prompt, strict parser and merge. The model may only suggest known department work,
  success criteria and deliverables (`suggestedWork`). The deterministic planner still decides order,
  gates, agents and costs, and Khaneil approves the plan. One light-model call per objective is
  capped at $0.05 and falls back to the rules on any bad answer. It stays **off** until the site sets
  `ATLAS_DIRECTOR_MODEL_PLANNING=true`.
- **Transport.** `server/missions/directorPlanner.ts` posts the objective to the n8n webhook
  `atlas-director-plan` (bridge token, 30 s timeout) only when the switch is on and Khaneil gave no
  template. The n8n workflow "Atlas · Director Planner" (`aBSaGBj7FOq8oV5T`) is saved as an
  **unpublished draft** and has never run: it pins the light model and 600 output tokens, calls the
  Anthropic credential once, and returns the text and usage. Any failure (404 while unpublished,
  timeout, bad answer) falls back to the rules. The mission log records `plan.suggested` or
  `plan.suggestion_skipped`. Work a browser sends as `suggestedWork` is ignored.
- **To switch it on (Khaneil's OK):** publish `aBSaGBj7FOq8oV5T`, then set
  `ATLAS_DIRECTOR_MODEL_PLANNING=true` on the Pages site. To switch off, remove the variable.

- **Usage and classification without a migration.** When a workflow report carries `model_calls`,
  `input_tokens` or `output_tokens`, the engine writes a `task.usage` event. The event also holds the
  reported cost and the task's estimated maximum, so estimated and actual cost can be compared per
  task. A plan now carries `classification` (business or personal), from Khaneil's request or the
  planner's suggestion. It is stored in the existing plan JSON; older plans have none and read as
  business.

- **Scheduled reconciliation (step 2.2).** `/api/hooks/mission-tick` runs the existing `tickAll`
  pass (expired leases become Retry or Failed, decided approvals are picked up, the emergency stop is
  applied) with the orchestrator's key `ATLAS_MISSION_CALLBACK_TOKEN`; it creates no work. The n8n
  draft "Atlas · Mission Reconciliation" (`KVKqPrbPxAfB0V3u`, `ops/n8n/atlas-mission-reconciliation.sdk.js`)
  calls it every 15 minutes and saves every run. It is **unpublished**; publishing it is Khaneil's call.

- **Mission heartbeat (2026-12-15).** `.github/workflows/mission-heartbeat.yml` calls the same route
  every 15 minutes from GitHub, so the pass costs no n8n executions. It holds its own key,
  `ATLAS_MISSION_TICK_TOKEN`, which opens `/api/hooks/mission-tick` and nothing else (it cannot post a
  mission message). Each run says one of: skipped (key not set, nothing sent), idle (no open mission),
  checked (N open missions), or it fails and GitHub emails Khaneil. Setup: one random value of 32 or
  more characters, saved as `ATLAS_MISSION_TICK_TOKEN` in Cloudflare Pages (production) and as a
  repository secret. To stop it: disable the workflow in GitHub Actions, or delete either copy of the
  key. Code and tests: `ops/mission-heartbeat/`.

- **Heartbeat on Cloudflare (2026-12-16).** GitHub fired the 15-minute schedule only once in its
  first 17 hours, so the main timer is now a Cloudflare Worker cron, `atlas-mission-heartbeat`
  (`ops/mission-heartbeat/worker.mjs` + `wrangler.toml`, same slots 7/22/37/52, same key, same
  route, no public URL). The GitHub workflow keeps its schedule as a backup and for by-hand runs; a
  second beat in a slot only re-checks again. Deploy from `ops/mission-heartbeat/`:
  `npx wrangler deploy`, then `npx wrangler secret put ATLAS_MISSION_TICK_TOKEN` with the Pages value.
  A failed beat throws, so Cloudflare marks that cron run as an error (Workers > atlas-mission-heartbeat
  > Logs). To stop it: delete the Worker or its cron trigger.

- **Lifecycle names (step 2.3).** The engine's state machines (`src/missions/lifecycle.ts`) already
  refuse any move not in their tables. `missionLifecycle` and `taskLifecycle` read Khaneil's names
  from those states: Draft, Planned, Assigned, Running, Awaiting Approval, Validating, Completed,
  Failed, Blocked, Cancelled, Retrying and Needs Review. A running mission shows what it waits on
  first (approval, then review, then a retry). The API returns them as `lifecycle`; nothing is stored
  twice. The Missions panel shows them in a later step.

## Autonomy: how the brief's principles map onto what exists

| Brief | Mission Control level (client ceiling) | Mission autonomy (server) |
|---|---|---|
| Observe | 1 Advisory | none: no mission is drafted |
| Recommend | 2 Planning (dry runs only) | 1 Advisory |
| Approved execution | 3 Supervised execution | 2 Supervised |
| Bounded autonomy, organizational orchestration | 4 Delegated autonomy | 3 Controlled |

The server enforces mission autonomy, grants, budgets, limits and approvals. The Mission Control
level is a ceiling kept on the device. Moving it to the server is a later step.

## Not yet

- The Mission Control autonomy level enforced on the server.
- More department adapters, Output Library and XLSX reports, Task Center and Workflow Visualizer
  views, Command Center stations.

## Rollback

Revert the PR and leave (or archive) the unpublished n8n draft. No migration and no new secret are involved. A task the new check
blocked stays blocked with its reason; after the revert, Retry sends it as before.
