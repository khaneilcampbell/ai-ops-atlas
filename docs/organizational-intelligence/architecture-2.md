# Atlas Intelligence Architecture 2.0: Phase 1 assessment and roadmap

Khaneil's brief, 2026-12-10 ("Adaptive Organizational Intelligence System", seven layers), reconciled
with `main` at d554217 and the open draft PRs. This is the repository copy of the Phase 1 report; the
full report (diagram, matrix, risks) is published as an Artifact and as a PDF in the project files.

Rule kept throughout: extend what exists. Nothing here adds a registry, memory store, orchestration
system, API client or source of truth.

## Production evidence (checked 2026-12-10, 05:50 UTC)

| What | Value |
| --- | --- |
| Organizational missions ever | 1 (ATLAS-002, live, $0.24, in REVIEW since Dec 4) |
| Mission deliverables | 2 (1 marked verified by the engine's own checks) |
| Server Executive plans / tasks | 1 / 2 |
| Memory items | 9, all unverified |
| Agent runs / with a goal | 1,434 / 1 |
| Outcome evaluations, run feedback, decisions | 0, 0, 0 |
| Database migrations applied | 1-7, 10, 12, 13, 14 |
| n8n Director Planner (aBSaGBj7FOq8oV5T) | 0 executions ever (off: `ATLAS_DIRECTOR_MODEL_PLANNING`) |
| n8n Mission Reconciliation (KVKqPrbPxAfB0V3u) | 324 runs Dec 4-7, unpublished since Dec 7 17:31 UTC (reason not documented) |
| n8n Organizational Mission Orchestrator (rCZxvlIzXlXCSr1c) | 2 executions (Dec 4) |

## The seven layers today

| Layer | What exists (main) | Status |
| --- | --- | --- |
| 1 Strategic intelligence | Compass goals (`atlas.goals`, 0007), Benjaire objectives, programs (`src/strategy/programs.ts`), NL intent (`src/intelligenceCore/intent.ts`), Director planner (`src/missions/modelPlan.ts`, `server/missions/directorPlanner.ts`) | Goals operational; Director planner implemented, never run. Goal engine on draft #638. Objectives live in four places (`atlas.goals`, `exec_goals`, device `atlas:executive`, #638 `OBJ-###`); #638 already decides `atlas.goals` is the record. |
| 2 Adaptive orchestration | Organizational Missions (`server/missions/`, 0005), server Executive (`server/executive/`, 0002), device execution (`src/execution/`) | Missions operational but thin (3 live adapters, all Business Operations). Three paths dispatch work with separate stores, caps and keys. No strategy selection before this PR. Mission agents are fixed department leads. |
| 3 Agent capability and skills | Catalog contracts v2 (`src/missions/agentContracts.ts`), `AGENT_GRANTS`/`CAPABILITIES`, readiness (`agentReadiness.ts`), Skills registry (`catalog/skills/skills.yaml`, 10 approved + 52 planned, `src/skills/`) | Implemented. Capability matching (`matchCapabilities`) is unused outside tests; only the server Executive selects by capability (`src/executive/control/select.ts`). |
| 4 Memory | `atlas.memory_items` (provenance, sensitivity, verification, suspicious flag), `server/memory/service.ts`, Memory Intelligence Center, decision journal (0010) | Implemented, nearly empty. Device store `atlas:agent-intel` duplicates server retrieval. `memoryForMission` skips the area and document limits `memoryVisibility` applies. No embeddings (not needed at 9 items). |
| 5 Model intelligence | Gateway reserve/report (`server/intelligence/gateway.ts`), `PROVIDER_MODELS`, `routeModel` tiers, `agent_usage` | Implemented, off until Pages secrets. Claude only (Khaneil, Dec 9). No model capability registry, no provider health. Reservation dedupe has no unique index. Six overlapping budget layers. |
| 6 Governed execution | Hash-bound approvals, D1 emergency stop (fails closed), callback tokens, leases, per-attempt idempotency | Operational. Mission Control autonomy ceiling is device-only (`atlas:mission-control-autonomy`, chat path only). Missions send to n8n inside the database transaction; the idempotency key changes per attempt. |
| 7 Verification and learning | Engine deliverable checks, outcome ladder (`src/outcomes/`, 0012), result check, evaluation scores, lessons, improvement gate | Implemented, unexercised (0 evaluations). "Verified" means three different things. Intelligence Explorer shows a completed dry run as verified. Evaluation scores are device-only. |

## Highest-priority gaps

1. No execution-strategy selection and no capability check at plan time (fixed by this PR, advisory).
2. Duplicate execution: send inside the transaction, new key per attempt, the same research through three paths. Fixed on #681 for the missions engine and the server Executive; the device bridge still starts n8n workflows directly.
3. Autonomy ceiling enforced only on the device and only on the chat path.
4. Simulated work can read as verified (Explorer dry runs; engine flag read as independent verification). Fixed on #681: Explorer dry runs show configured; the outcome check counts a mission deliverable as verified only after Khaneil accepts the mission or a different agent's review passes it.
5. Mission memory retrieval skips area and document limits.
6. Self-review: three meeting templates (MEETING-001, -005, -007) have Priya review her own work (found by this PR's check).
7. Learning loop never closed in production (0 evaluations, 0 feedback, 0 decisions, 1 run with a goal).
   Closed on the server (step 8): when a live mission reaches REVIEW, COMPLETED, FAILED or CANCELLED, the
   engine saves an evaluation of every finished step in `atlas.mission_evaluations` (migration 0015, fixed
   rules in `src/intelligenceCore/missionEval.ts`, the same ones the Learning console uses) and each agent's
   own `Lesson:`, `Challenge:` and `Improvement:` report lines as an unverified lesson in memory. Dry runs
   are never evaluated. Nothing changes a prompt, workflow, permission, limit or policy. Until 0015 is
   applied the engine skips evaluations and still saves lessons. Still open: measured improvement
   proposals, and the Learning console still reads self-assessments from a task's review findings.

## Smarter agent picking (step 9)

`src/missions/assign.ts` `assignAgents` runs before `checkMissionPlan`. The usual lead keeps every step it
can do; a working lead is never swapped for a better score. When the lead is paused or unconfigured, or
(live) lacks the tools the work needs, the step goes to another member of the same department who holds
every tool and can take work, best saved track record first (`atlas.mission_evaluations`, average score
then scored steps), then the department's order. A review never goes to the agent whose work it checks,
and work never goes to its reviewer. With no capable backup the step keeps its lead and the existing
checks refuse it. Changes are in `plan.strategy.reassigned` and the approval event. Each assignment check
shows the agent's `trackRecord`, and the engine now passes live success per work kind (`reliability`).

## Passion Product dry run (step 10)

Template `PASSION-001` (`src/missions/templates.ts` `passion001`): Benjaire Commercial Initiative 001 as a
mission. Market, competitor and customer research run in parallel; Khaneil's concept gate (pick the
product, confirm it's copyright-safe, digital first, no paid ads) authorizes unit economics inside the
$50 ceiling, pricing and the launch plan; Yusuf reports. No listing, purchase, ad or message is planned.
`engine.test.ts` runs it end to end as a dry run (nothing sent, $0, no memory, no scores) and shows that
live today only the three research steps could be sent (unit economics, pricing and launch plan have no
adapter). The $50 is the product's spending ceiling; the mission's own model budget is $3.

## Approval card and Learning (step 11, designs 1A and 2A)

- Missions > Waiting for you shows "How it will run" above Approve (`src/missions/howItRuns.ts`): the
  strategy and why, steps given to a backup, which steps are ready, dry run only or won't run, each
  warning and the mission limits. Every line comes from the saved `plan.strategy`; nothing is added.
- Organizational Learning uses the Journey layout (`src/intelligenceCore/learningJourney.ts`): three
  answers, then numbered steps. `GET /api/missions/learning` (`missionLearning` in the engine) reads the
  scores in `atlas.mission_evaluations`, the agents' unverified lessons and memory counts by category.
  Verify and Dismiss use the existing memory review route. The old self-assessment list read review
  findings by mistake and is gone; lessons now come only from the server.

## Execution strategy (this PR)

`src/missions/strategy.ts` `selectStrategy(plan, { mode, reliability })`, called by `checkMissionPlan`
so every checked plan carries `plan.strategy` (no migration: `atlas.missions.plan` is jsonb). It picks
the simplest of six strategies the plan needs: deterministic workflow, single agent, sequential
pipeline, parallel workers, generator and verifier, hierarchical mission. It records the alternatives
and why not, the rationale, cost, model calls against the mission limit, dependencies, policies and
warnings, and checks every assignment (tool grants, verified adapter, capable alternates, reliability
or "no record"). A strategy in a submitted plan is dropped and worked out again. It refuses nothing and
reassigns nothing: the engine's existing checks still decide what runs.

## Roadmap (small draft PRs, stacked)

| # | PR | Depth |
| --- | --- | --- |
| 1 | Strategy selector + assignment check recorded on every plan (this PR) | STANDARD |
| 2 | Truth fixes: Explorer never shows a dry run as verified; meeting templates use an independent reviewer | FAST |
| 3 | Mission memory retrieval applies `memoryVisibility` limits | DEEP (security) |
| 4 | No duplicate runs (done on #681): missions send to n8n only after the claim commits, one fixed key per send (never reused after Retry), an unclear send blocks for Khaneil instead of resending, a stop that comes on mid-send sends nothing; the gateway reserves a call once (unique index). The server Executive now proposes research but never sends it (`MISSION_OWNED_CAPABILITIES`); Engineering routes keep using its dispatch | DEEP |
| 5 | Server-authoritative autonomy ceiling (done on #681): D1 `autonomy_ceiling` beside the stop, `/api/ops/autonomy`, checked by the missions engine on create, every live pass (pauses) and resume; clamped so it only lowers the engine's limits; unreadable = no live work. Still open: the server Executive path | DEEP |
| 6 | Planner uses the strategy: capable alternate when a lead is blocked, refuse self-review, reliability from `mission_tasks` history | STANDARD |
| 7 | Memory type view (strategic, semantic, episodic, procedural, decision, operational) over existing columns; retire `atlas:agent-intel` into server memory | STANDARD |
| 8 | Skill lifecycle states over the #669 registry (available, evaluated), work kind to skill mapping in `skills.yaml` | STANDARD |
| 9 | Server-side mission evaluations and lessons (unverified until Khaneil verifies); measured improvement proposals | STANDARD |
| 10 | Visibility: strategy and assignment check in the plan approval card, Explorer edges (after a mockup pick) | STANDARD + visual |
| 11 | Pilot: Passion Product dry run on synthetic fixtures, then a bounded live run of the three ready steps with Khaneil's OK | DEEP |

Not duplicated: objectives record (#638), consistency and shared stores (#674-#679), commerce scoring
and lifecycle (#680), gateway (#663), skills (#669, #672), contracts (#649), outcomes (#653).
