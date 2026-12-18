# Organizational missions (Phases 1 and 2)

Atlas can now take one objective from Khaneil and run it as a mission across its departments:
Yusuf Demir (Agent Operations) plans it, Khaneil approves the exact plan, each department lead
gets a task in a dependency graph, results hand off between departments, two approval gates stop
for Khaneil, reviews can send work back, and a consolidated report waits for Khaneil to accept.

Phase 1 runs missions as **dry runs only**. Every step goes through the real state machine,
approvals, message validation, handoffs and retries, but each task's "work" is a simulated report
labelled as a dry run: no n8n workflow is called, no model runs, nothing is spent, published or
sent, and nothing becomes verified work or organizational knowledge.

Phase 2 adds the live path (see "Live dispatch" below). It is built and tested but switched off:
live missions are refused until Khaneil sets `ATLAS_MISSIONS_LIVE`, and even then each task runs
only if its agent holds the tool grants and its department has a published adapter.

## Architecture

```
Khaneil ──POST /api/missions/missions──▶ createMission
                                          │ validate (planner.ts) → Yusuf's plan (planner.ts / templates.ts)
                                          │ checkMissionPlan (graph.ts): departments, registry, deps, budget, gates
                                          ▼
                              atlas.missions  AWAITING_APPROVAL ──▶ atlas.approvals (Task Center)
Khaneil approves in the Task Center ─────────────────────────────────┘
advance() (any request, "tick", or Khaneil's buttons)
  APPROVED → RUNNING → nextActions(graph): release / skip / open gate / dispatch
     authorizeMissionTask (governance.ts) → conditional claim → attempt keys + one-time nonce
     dry run: simulated acknowledgment + report → receiveIn (same checks as an outside message)
     completion verified against the task's deliverables → mission_deliverables (versioned)
     task_handoff rows to every later task in another department
     review "changes requested" → reopen the reviewed work, reset everything after it (max 2)
  → REVIEW (report consolidated) → Khaneil accepts → COMPLETED
```

Everything is a row in PostgreSQL, so a restart loses nothing; every step is safe to repeat.

### Mission states

`DRAFT → PLANNING → AWAITING_APPROVAL → APPROVED → RUNNING → REVIEW → COMPLETED`, plus `BLOCKED`,
`FAILED`, `PAUSED`, `CANCELLED`. Each transition names the event that causes it
(`src/missions/lifecycle.ts`) and is written to the append-only `atlas.mission_events`. A model
can't move a mission: there is no model in the engine, and the only events that move a mission
are Khaneil's actions, approvals decided in `atlas.approvals`, validated protocol messages for
the attempt Atlas sent, time limits and the emergency stop.

Waiting at an approval gate keeps the mission `RUNNING` with `progress.awaitingApproval` > 0.
`BLOCKED` means nothing can move without Khaneil (a task failed three times, a review still wants
changes after two revisions, a risk was escalated, or a task was refused).

### Departments (`src/missions/departments.ts`)

Since 2026-12-11 (Khaneil: "Teams decide") a department's leads and members come from its team in
`src/catalog/essentialRoles.ts`, the same teams as the Agents tab. The building is only where the
department shows on the map; no desk moved.

| Department             | Team                   | Lead(s) in the Agent Registry                                                                         |
| ---------------------- | ---------------------- | ----------------------------------------------------------------------------------------------------- |
| Agent Operations       | Atlas Command Center   | Yusuf Demir, `agent-operations-lead` (coordinator)                                                    |
| Engineering & Release  | Engineering & Release  | Daniel Okafor `atlas-release-manager`                                                                 |
| Business Operations    | Business Operations    | Sofia Mendes `commerce-operations-manager`, Claire Dubois, Andre Thompson, Mateo Rossi                |
| AI Engineering         | Personal & Career      | Elijah Brooks `development-hub-lead`                                                                  |
| Product & Growth       | Product & Growth       | Leila Haddad `benjaire-product-lab` (market and competitor research)                                  |
| Reliability & Security | Reliability & Security | Connor Walsh `soc-detection-lead`, Priya Raman `atlas-health-monitor` (health and reliability review) |
| Personal & Career      | Personal & Career      | Grace Mwangi `career-studio-lead`, Nina Petrova `site-builder`                                        |
| Financial Intelligence | Financial Intelligence | Marcus Reid `trade-desk` (read-only)                                                                  |

No agents, buildings or districts were added. A test checks every lead is a registered agent
working in its department's project. Each work kind lists its autonomy level, the Atlas
capabilities it may use (existing ids from `src/intelligence/capabilities.ts`) and the evidence
it must return.

### ATLAS-001 Benjaire AI Product Launch (`src/missions/templates.ts`)

16 steps, all six departments, $5 budget (estimated $4.40 when live, $0 as a dry run):
plan → market research, competitor analysis, customer requirements (parallel) → **concept
approval (Khaneil)** → feasibility → architecture → prototype (level 3, named by the gate) →
quality, reliability and security reviews (parallel) → release readiness → **release approval
(Khaneil)** → pricing → commercial launch plan → executive report. Deliverables: market research
PDF, competitor analysis XLSX, requirements, feasibility, architecture, prototype evidence, the
four reviews, pricing, launch plan, launch material drafts and the executive report.

The template is reusable: any objective can name `template: "ATLAS-001"`. Objectives without a
template are composed deterministically from the work kinds their words match.

### Governance (`src/missions/governance.ts`)

- Autonomy levels: 1 Advisory, 2 Supervised (default), 3 Controlled. Work above the mission's level
  files its own approval, bound to that exact task, agent, cost and mode.
- The ten sensitive actions (production deploys, publishing, money, purchases, customer messages,
  merges, new agents, permission changes, destructive database work, credentials) are never
  planned as tasks: the planner lists them as decisions held for Khaneil after the mission.
- Khaneil's approval counts only if `atlas.approvals` says approved, by someone other than the
  requester, before expiry (72 h), with the stored hash still matching the exact plan, budget,
  autonomy and mode (the Executive's `bindingHash`/`checkApproval`). Change the plan and the
  approval stops counting.
- Limits: 16 steps, depth 14, $2 per task, $10 per mission, 3 open missions, 3 attempts, 2
  revisions, 3 questions per task, delegation depth 2, 15-minute task leases.
- Live work also needs the agent's own Atlas tool grants (`AGENT_GRANTS`); a mission can narrow
  them, never widen them.
- Emergency stop: the existing ops stop (`server/opsControl.ts`). Running missions pause; resuming
  is refused while it is on; an unreadable stop counts as on.
- Untrusted text (agent reports) is screened for instruction-like text and sensitive actions;
  suspicious results are stored but never become knowledge or verified deliverables.

### Communication protocol (`src/missions/protocol.ts`)

Schema version `1.0`, 11 message types (task assignment, acknowledgment, information request,
research findings, task handoff, approval request, risk escalation, completion report, failure
notification, revision request, organizational recommendation). Assignment, handoff and approval
request are engine-only. A report must come from the assigned agent, carry the mission's
correlation id and the current attempt's keys and one-time nonce; a repeated message id is a
no-op. Every message is stored in `atlas.department_handoffs` (append-only).

### Knowledge

Reuses `atlas.memory_items` (migration 0003) instead of a new store; 0005 only adds `mission_id`.
Live reports with evidence propose `operational`, `unverified` items with provenance
(`mission:<id>/task:<key>/attempt:<n>`); only Khaneil verifies. Dry runs never write knowledge.

### What was reused

| Need             | Reused                                                             |
| ---------------- | ------------------------------------------------------------------ |
| Approvals        | `atlas.approvals` and the Task Center decision route               |
| Approval binding | `bindingHash`, `checkApproval` (`src/executive/control/policy.ts`) |
| Agent registry   | `rosterFromFiles` / `loadRoster` (catalog on main)                 |
| Tool permissions | `CAPABILITIES`, `AGENT_GRANTS`                                     |
| Emergency stop   | `stopRefusal` (`server/opsControl.ts`)                             |
| Knowledge        | `atlas.memory_items` with provenance and verification              |
| Database, tests  | `server/data/db.ts`, PGlite with the real migrations               |

The Executive control plane (PR #508) is untouched: it runs single goals; missions coordinate
departments above it. Live missions dispatch through the same n8n bridge key.

## Live dispatch (Phase 2)

```
engine dispatch (claimed attempt, one-time nonce, idempotency key, lease)
  → server/missions/n8nAdapter.ts  POST {N8N_BASE_URL}/webhook/atlas-mission-orchestrator
      Bearer N8N_BRIDGE_TOKEN, idempotency-key header, 15 s timeout
      2xx accepted · 4xx refused (404 = orchestrator not published) → failed attempt · else unclear
  → n8n "Atlas | Organizational Mission Orchestrator" (rCZxvlIzXlXCSr1c, published; the
      Business Operations step below is in its draft until Khaneil publishes it)
      checks the envelope (400 if bad), answers 202, routes by department
      Business Operations → one Claude call (below) → completion_report or failure_notification
      every other department → failure_notification: "nothing ran"
  → POST /api/hooks/mission-message   Bearer ATLAS_MISSION_CALLBACK_TOKEN (its own key)
      → receiveMessage(role agent): right mission, task, attempt, assigned agent, correlation id,
        idempotency key and one-time nonce, or 403. Repeats are no-ops.
```

What stops a live task, all in code:

| Check                          | Where                                            |
| ------------------------------ | ------------------------------------------------ |
| `ATLAS_MISSIONS_LIVE` = "true" | `createMission`, again at every dispatch         |
| Both keys set (32+ characters) | `missionKeysConfigured`, the hook route          |
| Agent holds the work's grants  | `authorizeMissionTask` (no grants: task blocked) |
| Only granted tools are sent    | `allowedTools` in the envelope                   |
| Plan, gates, sensitive actions | Khaneil's approvals, unchanged from Phase 1      |
| Emergency stop                 | `stopRefusal`, fails closed                      |
| Report is genuine              | nonce hash, attempt keys, assigned agent         |

A refusal from n8n counts as a failed attempt and is retried with fresh keys up to the attempt
limit; an unclear answer keeps the task waiting for its report until the lease runs out. Live
results need evidence Atlas can check (URLs, n8n executions, files, commits), never only a task
reference. The orchestrator posts as the assigned agent, so Atlas still checks the sender.

### Business Operations, the first live department (2026-11-30)

Khaneil chose Business Operations first. Grants (`src/intelligence/capabilities.ts`):

| Lead                                     | Added                                                     | Work it can run live                  |
| ---------------------------------------- | --------------------------------------------------------- | ------------------------------------- |
| Leila Haddad (benjaire-product-lab)      | `research.web_search`, `model.light`                      | Market research, competitor analysis  |
| Claire Dubois (benjaire-inquiry-manager) | memory, models, `handoff.report`, `decision.record` (new) | Customer requirements (no web access) |

None of these changes anything outside Atlas: contacting customers, publishing, buying and
deploying stay approval-only sensitive actions.

The orchestrator's Business Operations step makes one `claude-sonnet-5-5` call per task, sized to
the task's cost cap (`WORK_COST`): up to 5 web searches within 60% of the cap (each search counts
as about $0.035, since its results add about 12k input tokens) and output tokens within a quarter
of it. Test run 1203 (market research, $0.12 test cap, 3 searches) cost about $0.14 under the
first sizing, which is why searches now count their input tokens. Web search is offered only when Atlas sent `research.web_search` in
`allowed_tools`. The report keeps only sources the run's own search returned, lists what is still
unknown, and states the model, tokens, searches and estimated cost (`cost_usd`, added to the
mission's spend). With web search and no checkable source, it reports a failure instead.
Customer feedback analysis is not built: Atlas has no customer feedback source connected, and
the step will not invent feedback. Other departments still report every task as not run.

## Files

- `db/migrations/0005_missions.sql` (+ `.down.sql`): `missions`, `mission_tasks`,
  `mission_dependencies`, `department_handoffs`, `mission_deliverables`, `mission_events`,
  `memory_items.mission_id`, the `department_performance` view (live missions only), append-only
  triggers.
- `src/missions/`: types, departments, lifecycle, graph, governance, protocol, planner,
  templates, knowledge, readiness, tests.
- `server/missions/engine.ts`, `api.ts`, `engine.test.ts`; `functions/api/missions/[[path]].ts`.

No n8n workflow was created, changed, published or unpublished. No UI changed.

## Operational readiness (checked 2026-11-29 against the catalog on main and n8n, read only)

Levels are cumulative and need evidence: agent configured → workflow configured → published →
executable → verified (a successful run in 14 days) → operationally ready (also holds the tool
grants its mission work needs).

| Lead                                       | Level               | Evidence and what stops it                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------ | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Yusuf Demir (agent-operations-lead)        | Workflow verified   | Automations he owns succeed on schedule (Top 10 Agent Ideas Nov 29, Agent Factory Nov 23). His own Atlas · Task desk (aYk4xDGoE4HgAi2G) is unpublished; the Executive workflows are published but save no executions, so they can't be verified. Mission planning runs inside Atlas, so he needs no adapter to coordinate dry runs |
| Daniel Okafor (atlas-release-manager)      | Agent configured    | No n8n workflow linked in the catalog; review work has no mission adapter                                                                                                                                                                                                                                                          |
| Priya Raman (atlas-health-monitor)         | Workflow verified   | Agent Self-Reports (SBtrX3tY3OKT8qzn) succeeds every 30 minutes; System Health Check (dNjG5zzqCdRsxTbM) succeeded Nov 29 but the catalog calls it a paused draft (drift)                                                                                                                                                           |
| Leila Haddad (benjaire-product-lab)        | Workflow executable | Only Commerce · Product Lab hand-off (ABtXhTwIRF9FkNGv, published form, catalog link says draft: drift) is linked, with no recent run. Benjaire · Product Discovery (Zkzfy1DfHeExIJ97) has successful manual runs Nov 29 but is unpublished and not linked to her in the catalog                                                   |
| Claire Dubois (benjaire-inquiry-manager)   | Workflow verified   | Flow reminders (Nov 27) and digest (Nov 23) succeed; Flow intake has no recent run; no mission tool grants                                                                                                                                                                                                                         |
| Elijah Brooks (development-hub-lead)       | Agent configured    | No n8n workflow linked; no tool grants; engineering repair is switched off (`ATLAS_ENGINEERING_ENABLED`)                                                                                                                                                                                                                           |
| Sofia Mendes (commerce-operations-manager) | Workflow verified   | Commerce loop (Nov 26) and sales sync (Nov 23) succeed; no mission tool grants; Trade Desk and Market Research stay paused (Market Research is "not built yet")                                                                                                                                                                    |
| Connor Walsh (soc-detection-lead)          | Workflow verified   | Security Sheet (ArdLbnah1KgzAh7B) succeeds daily, but the catalog calls it a paused draft (drift)                                                                                                                                                                                                                                  |

Runs checked: n8n successful executions from Nov 23 to Nov 29. **No department lead except Yusuf (as coordinator) is ready for live missions**, for three reasons that apply to all of them:
no department has a mission adapter workflow yet (Phase 2), most leads hold no Atlas tool grants
for the work kinds they lead (granting is Khaneil's decision), and live dispatch is switched off.
Dry runs need none of this.

### Catalog drift found

n8n has these published while the catalog (or the workflow's own description) calls them drafts
or paused: Atlas · Executive Dispatch, Atlas · Executive Schedule, Atlas · Engineering Dispatch,
Atlas · GitHub PR Delivery, Atlas · System Health Check, Connor Walsh · Security Sheet,
Commerce · Product Lab hand-off. The Executive engine still refuses work because `atlas-executive`
is paused in the catalog.

Khaneil's decision (2026-11-29): the three that already run (System Health Check, Security
Sheet, Product Lab hand-off) are now `active`/published in the catalog in this pull request. The
four Executive and Engineering workflows stay published in n8n and paused in the catalog, so the
Executive engine still refuses work (Khaneil: "leave them").

## Manual steps for Khaneil

1. Merge the pull request (dry runs only; nothing runs until a mission is created and approved).
2. Apply `db/migrations/0005_missions.sql` to the Atlas database (`node scripts/db-migrate.mjs`,
   same as 0001-0004). Until then `/api/missions` answers 503 with that instruction.
3. Decide the catalog drift above.
4. Phase 2, only when Khaneil wants live missions:
   - make a random key of at least 32 characters and set it as the Pages secret
     `ATLAS_MISSION_CALLBACK_TOKEN`; in n8n create a Bearer credential "Atlas mission callback"
     with the same key and pick it on the orchestrator's "Report back to Atlas" step;
   - approve tool grants per lead (`AGENT_GRANTS`), one pull request each (Business Operations:
     done in the pull request that added the step above);
   - publish the orchestrator after reviewing each new department step (Business Operations is
     in the draft now);
   - set the Pages variable `ATLAS_MISSIONS_LIVE` to `true`. Remove it to switch live missions off.

## Phase 3: Missions in Mission Control (2026-11-30)

Mission Control > Organizational Missions (`src/views/missions/OrganizationalMissions.tsx`) is the
screen for all of this, on the hosted web page and, since 2026-12-15, the Mac app. The Mac app has
no Access session: it reaches the same owner routes at `/api/hooks/app/missions/*` with its website
sync key, and asks for Touch ID before creating, starting, pausing, resuming, stopping, accepting,
closing or retrying (not for "advance" or "Check now", which decide nothing). Approvals go to
`/api/hooks/app/approvals/<id>/decision` the same way. Only that fixed list is open to the key
(`appMissionRoute` in `server/missions/api.ts`, `app_action_path` in `src-tauri/src/live.rs`);
decision proposals and their actions stay on the web page. The web page reads `/api/missions/overview` every minute and after each click, and one mission's
`/api/missions/<id>` when it is opened.

- **Plan a mission:** objective, optional title, budget and mode. Live is offered only when
  `ATLAS_MISSIONS_LIVE` is on, the orchestrator keys are set and the emergency stop is off. The
  one-click starters (`STARTERS` in `src/missions/client.ts`) plan to Business Operations work only;
  a test plans each one with the real planner, because wording decides the departments ("AI",
  "build" or "marketing" pull in Engineering or Growth).
- **Waiting for you:** the mission approval, each gate and each task approval, with Approve and
  Reject. A decision goes through the same Task Center route (`/api/data/approvals/<id>/decision`)
  and is then followed by `advance`, so the engine, not the browser, moves the mission.
- **Execution graph:** steps in dependency columns, with agent (registry persona), department,
  state, attempts, revisions, cost cap and why a step is blocked. Failed or blocked steps get Retry.
- **Deliverables:** the latest version of each, its summary and evidence links, marked simulated,
  checked by Atlas or not verified. **Handoffs** between departments and the **history** sit below.
- **Buttons** follow the engine's own rules (`missionButtons`): Start after approval, Pause or
  Resume, Accept report in review, Close as partial when blocked, Cancel.
- A live mission that includes work with no published department step says so before it runs
  (`LIVE_WORK`; update it with each department step Khaneil publishes).

The overview now also returns `live`, `orchestrator` and `emergencyStop`, and a mission's detail
returns `deliverables`. Screenshots: `npx playwright test -c visual/organizational-missions.config.ts`
(the real engine on PGlite; output in `visual/out/organizational-missions/`).

## Missions for a strategic objective (2026-12-04)

A mission request may carry `goalCode` (for example `BJR-003`). `createMission` then links the mission
to that code's active `atlas.goals` row (`atlas.missions.goal_id`, which 0005 already had) and returns
it as `goalId`. It refuses an objective that isn't stored, isn't active or whose target date has passed,
and a deadline after that date. Without a deadline the mission is due at 23:59 New York on the target
date. It defaults to Level 1. A live mission can't ask for more than the objective's approved budget
less what its other live missions hold; this is on top of the mission's own budget and limits. Used by
Business > Strategic objectives (`docs/benjaire-objectives.md`, Phase 3).

## Next phases

- **Phase 2**: live dispatch, the callback route with its own key, the orchestrator, and the
  Business Operations step. Still to do: one step per remaining department, each after Khaneil
  approves that lead's grants.
- **Phase 3**: done (above).
- **Phase 4**: living city states from mission activity (live missions only, no layout changes).
- **Phase 5**: meetings between departments; **Phase 6**: department performance from the view.

## Rollback

Revert the pull request. If 0005 was applied, `node scripts/db-migrate.mjs --down` with
`0005_missions.down.sql` removes the mission tables (take `pg_dump -n atlas` first).
