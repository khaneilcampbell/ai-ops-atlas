# Atlas Intelligent Command Center: production roadmap

Khaneil's brief (2026-11-30): turn the Atlas Command Center into the organizational control plane.
The city is the interface, the Command Center is the brain, the agents are the workforce, n8n is the
execution layer, the database is organizational memory, and Khaneil keeps final authority.

This page is the persistent record for all nine phases: what exists, what each phase reuses, what it
adds, what was tested, and what is still missing. Update it in the same pull request as each phase.

## Ground rules for every phase

- **Reuse first.** Most of what the brief asks for already exists in Atlas (audit below). A phase extends
  the existing system; it never builds a second one.
- **Verified state only.** Nothing is shown as healthy, done or live unless an owning system recorded it.
  Unknown and unavailable are their own states. Simulation (walking, sitting, NPCs) never sets work state.
- **Khaneil approves anything consequential.** Publishing n8n workflows, deploying, applying migrations,
  spending credits, sending outside messages and changing permissions wait for Khaneil's explicit word.
- **No duplicate storage.** PostgreSQL (`atlas` schema via Hyperdrive) is organizational memory; D1 `LIVE`
  holds the live feed, Library metadata and the emergency stop; R2 `OUTPUTS` holds files.
- **The building stays as it is.** Curved footprint, facade, glass roof, funnel atrium, basement and parking,
  floors, room assignments, Strategy Center, Mission Control, Knowledge Repository, Output Library, cutaways.
- **One draft pull request per phase**, with tests, lint, typecheck, build and before/after screenshots.

## Phase status

| Phase | Status | Pull request | Depends on |
| --- | --- | --- | --- |
| 0. Audit and roadmap | Done (this page) | #572 | none |
| 1. Intelligence Core | Built, in review | #572 | none |
| 2. Executive Intelligence | Built, in review | #578 (stacked on #572) | 1; Executive control plane (#508, merged); missions (#552-#560) |
| 3. Intelligent agent dispatch | Built, in review | #581 (stacked on #578) | 1, 2; Task Center routing; capability grants |
| 4. Organizational memory and knowledge | Built, in review | #582 (stacked on #581) | Migration 0003 (applied); Output Library |
| 5. Smart building interactions | Built, in review | #590 (stacked on #586) | Interaction Engine and the realism stack (on main as 9545d93) |
| 6. Strategy meetings | Built, in review (3D wall: Phase 5) | #583 (stacked on #582) | 2, 3, 4, 5; Strategy Center chairs |
| 7. Scenario planning | Built, in review | #584 (stacked on #583) | 2, 4; missions engine |
| 8. Organizational learning | Built, in review (scheduled review in n8n needs Khaneil) | #585 (stacked on #584) | 4; evaluation and improvement (`src/intelligence/`) |
| 9. City-wide coordination | Built, in review (map lighting: Phase 5) | #586 (stacked on #585) | 1-8 |
| Natural language Mission Control | Vertical slice built, in review; first live run waits for Khaneil ([doc](../natural-language-mission-control.md)) | #587 (stacked on #585) | 2, 3; missions engine; orchestrator Business Operations step |

## Phase 0: architecture audit (2026-11-30, main at 81f8ee9)

### Application

- React 18 + TypeScript + Vite, one app for the Tauri Mac app and the Cloudflare Pages web page
  (`VITE_ATLAS_WEB=1`). 3D is three.js with React Three Fiber and drei; canvases render on demand
  (`frameloop="demand"`, `FramePacer`, `usePowerProfile`) and stop when the page is hidden.
- Server: Cloudflare Pages Functions (`functions/api/*`) calling `server/*`. Access protects `/api/*`;
  `/api/hooks/*` takes bearer keys. Rust side (`src-tauri/`) holds the Mac's secrets and GitHub writes.
- CI (`.github/workflows/`): `ci.yml` (lint, typecheck, tests, Rust), `visual.yml` (Playwright shards, on
  request and nightly), `perf.yml`, `release.yml` (every merge signs a Mac update and redeploys the page),
  CodeQL, design consistency, map inventory.

### What already exists, by brief area

| Brief area | Existing system | Where |
| --- | --- | --- |
| Agent registry, skills, capabilities | Catalog YAML, Agent Registry, capability grants, owning agents | `catalog/*.yaml`, `src/registry/`, `src/intelligence/capabilities.ts` |
| Executive agents | Atlas Executive control plane (server, PostgreSQL, n8n drafts); Agent Operations Lead coordinator; deterministic briefings | `server/executive/`, `src/executive/`, `docs/executive-agent.md` |
| Organizational missions | Yusuf's deterministic planner, dependency graph, approvals, handoffs, dry run and live dispatch through the n8n orchestrator | `server/missions/`, `src/missions/`, migration 0005, `docs/organizational-missions.md` |
| Command Center | Command Center tab (System Health Check mission); the Library building's interior is the Command Center | `src/views/CommandCenter.tsx`, `src/commandCenter/`, `src/views/office/GalleriaInterior.tsx` |
| Mission Control | Mission Control tab, Organizational Missions panel, Mission Control room (realism) | `src/views/MissionControl.tsx`, `src/views/missions/`, `src/realism/missionControlPlan.ts` |
| Task Center | Tasks, lifecycle, routing, approvals, secure n8n start, artifacts (this device's storage) | `src/tasks/`, `src/views/tasks/` |
| Workflow Intelligence | Workflow definitions, simulation, live runs, evidence and evaluation | `src/workflows/`, `src/views/workflows/` |
| Agent Interaction Engine | Interactive objects, actions, state machine, navigation, Task Center bridge (Strategy Center chairs) | `src/interaction/`, `docs/interaction-engine.md` |
| Knowledge Repository | Seeded knowledge, memory categories, deterministic retrieval with access rules; server memory service | `src/intelligence/memory.ts`, `retrieval.ts`, `server/memory/`, migration 0003 |
| Output Library | D1 metadata + R2 files, versions, checksums, storage and approval states | `server/outputs.ts`, `src/library/`, `docs/output-library.md` |
| Database | PostgreSQL `atlas` schema: goals, projects, tasks, decisions, documents, agent runs, approvals, ai notes, idempotency keys (0001); executive (0002); memory (0003); engineering (0004); missions (0005) | `db/migrations/` |
| n8n | Read-only run summaries; secure step bridge (`/api/hooks/*`); mission orchestrator rCZxvlIzXlXCSr1c (published); System Health Check draft | `server/n8n.ts`, `server/n8nBridge.ts`, `docs/n8n-start.md` |
| GitHub | Repository snapshots, CI, security alerts, re-run write action (Mac, audited) | `src/github/`, `src-tauri/src/actions/` |
| Security and approvals | Approval binding hash, emergency stop, sensitive categories, Access, bearer keys, no secrets in the page | `src/executive/control/policy.ts`, `server/opsControl.ts`, `src/tasks/types.ts` |
| Observability | Site health report, production receiver, live agent feed (D1), alerts | `server/health.ts`, `src/observability/`, `src/live/feed.ts`, `src/alerts/` |
| Reporting | Executive briefings, Output Library reports, Opportunity Scout PDFs | `src/executive/briefing.ts`, `server/reports.ts` |
| Evaluation and improvement | Deterministic scoring, human ratings, versioned improvement proposals, decision records, model routing tiers | `src/intelligence/evaluation.ts`, `improvement.ts`, `decisions.ts`, `routing.ts` |

### Gaps the phases close

1. No single place combined these systems' state, and nothing turned their changes into events (Phase 1).
2. Two executive paths (local Phase 8 goals and the server control plane) and no natural-language entry
   point in the Command Center (Phase 2).
3. Routing exists per system (Task Center rules, mission departments, executive selection) but there is no
   shared, explainable dispatch score with workload and history (Phase 3).
4. Memory is split between device storage (`atlas:agent-intel`) and PostgreSQL (0003); the Output Library
   is not linked to memory retrieval (Phase 4).
5. The Interaction Engine covers the Strategy Center chairs; the rest of the Command Center objects are in
   the open realism stack (#567-#569) (Phase 5).
6. No meeting orchestration, scenario engine or periodic organizational review (Phases 6-8).
7. City-wide lighting from real state and a unified incident lifecycle (Phase 9).

## Phase 1: Atlas Intelligence Core

**Goal.** One typed operational state from the systems that own each fact, operational events from real
changes, the atrium showing that state, and a dashboard.

### What was built

| Part | File |
| --- | --- |
| Operational state contract (sources with freshness; agents; tasks; missions; workflows; repositories; services; approvals; incidents; AI usage; outputs) | `src/intelligenceCore/types.ts` |
| Pure state builder from existing loaders, with stale windows and "never healthy unless verified" | `src/intelligenceCore/state.ts` |
| 18 event types, deterministic event ids, correlation ids, de-duplication, bounded persisted log with damaged-storage recovery | `src/intelligenceCore/events.ts` |
| Atrium colour rules (red, orange, gold, blue, green, neutral) | `src/intelligenceCore/atrium.ts` |
| Runtime: runs once per window only while the dashboard or the Command Center interior is open | `src/intelligenceCore/runtime.tsx` |
| Dashboard drawer (phone: bottom sheet) | `src/views/core/IntelligenceCorePanel.tsx`, `src/styles/intelligence-core.css` |
| Atrium ring at the funnel foot (ground floor and All floors views), tap to open | `src/views/office/IntelligenceCoreRing.tsx` |
| "Intelligence Core" chip in the interior header and on the Command Center tab | `src/views/core/IntelligenceCoreChip.tsx` |
| Tests (16) | `src/intelligenceCore/core.test.ts` |
| Screenshot spec (on request: `CORE_SHOTS=1`) | `visual/intelligence-core.visual.ts` |

### Decisions

- **No new authoritative data.** The Core reads the hooks each owning system already provides
  (`useTasks`, `useMissions`, `useN8nRuns`, `fetchHealth`, `useProposals`, `useAlerts`, `useUsageData`,
  `fetchOutputs`, the registry's `agentStatuses`).
- **Event transport.** Events are derived where the data is read, by comparing a small fingerprint of each
  source with the last one, and kept in `atlas:core-events` (300 events). A source that can't be read keeps
  its previous fingerprint, so an outage never looks like work finishing. The first read is a baseline and
  produces no events. Cross-device fan-out (a server event table) is deferred to Phase 9, because today's
  owning systems already persist their own records (PostgreSQL, D1, Task Center) and a second copy would
  duplicate them.
- **`knowledge.updated`** is emitted from Phase 4: device memory added, verified or retired, and outputs
  Khaneil remembers as knowledge.
- **Atrium.** A thin ring and faint pool at the funnel's foot, `MeshBasicMaterial`, shared geometry, no
  animation. It adds no architecture: the funnel, balustrades, floors, dome and exterior are unchanged, so
  the inside/outside consistency rule is unaffected. The canvas redraws only when the tone changes.
- **Agent location** is the agent's catalog building. Interaction Engine positions are simulation and stay
  out of the operational state (they feed Phase 5's physical layer, not work state).

### Freshness rules

| Source | Live | Stale | Unavailable |
| --- | --- | --- | --- |
| Agents | live feed answered within 60 s | feed answered longer ago | never (falls back to cached catalog + saved runs) |
| Task Center | always "cached" (this device's storage) | | |
| Missions | engine answered | | Mac app, local preview, or engine not set up |
| n8n | read within 4 min | older, or the last read failed | not set up, or no route from here |
| Repositories | all synced | some failed their last sync | |
| Services (site health) | report within 15 min | older | not set up or failed |
| Usage | cached (logged records) | part of the read failed | nothing readable |
| Output Library | read | | Library not reachable |

### Testing (2026-11-30)

- `npm run lint`, `npm run typecheck`: pass.
- `npm test`: 2,907 of 2,908 pass. The one failure, `scene.test.ts` "builds hundreds of repositories
  quickly" (a 1,500 ms timing limit), also fails on unchanged main in this container (1,598 ms), so it is
  the machine's speed, not this change.
- `npm run build`: pass.
- Screenshots: see the pull request (desktop 1512 and iPhone 390).

### Limitations

- The Task Center and AI usage are per device, so the Mac app and the web page can show different counts.
- Missions are read only by the hosted web page; in the Mac app the missions section says unavailable.
- Events are per window until Phase 9 adds a shared event table.
- Not yet measured on Khaneil's Mac: the ring adds 3 draw calls in the ground and All floors views.

## Phase 2: Executive Intelligence

**Goal.** Khaneil writes an objective in plain words; Atlas answers from verified data or drafts a plan,
and nothing runs until Khaneil sends it and approves it.

### What was built

| Part | File |
| --- | --- |
| Intent table for the nine example requests (plus "anything else becomes a mission"), grounded answers with a source and freshness on every line, mission plans from Yusuf's existing deterministic planner (`src/missions/planner.ts`), sensitive actions held for Khaneil (`src/missions/governance.ts`), risks, and the request lifecycle with an audit trail | `src/intelligenceCore/executive.ts` |
| Request history on this device (`atlas:executive-intel`, 50), sending a plan to the missions engine as a dry-run mission, and following the mission's own state | `src/intelligenceCore/executiveStore.ts` |
| Executive Intelligence box at the top of the Intelligence Core dashboard | `src/views/core/ExecutiveConsole.tsx` |
| Tests (10) | `src/intelligenceCore/executive.test.ts` |

### Lifecycle

`RECEIVED → PLANNED → (answer) PRESENTED`, or `PLANNED → AWAITING_APPROVAL → DISPATCHED → MONITORING →
CONSOLIDATED → PRESENTED`, with `REFUSED` and `CANCELLED`. The brief's 10 steps map like this:
1 receive, 2 context (Core sources and their freshness), 3 plan, 4 dependencies and risks (the plan's
`dependsOn`, risk items, emergency stop and live-mode notes), 5 permissions (sensitive actions are never
planned), 6 approval (the missions engine files its plan approval in the Task Center), 7 dispatch (the
engine), 8 monitor (the request follows the mission's state from the Core), 9 consolidate (the engine's
report), 10 present. An illegal move throws. Every move records who made it: Khaneil's button or Atlas
reading the engine. A model never does.

### Decisions

- **No second executive.** The existing executive paths stay the authorities: the missions engine runs the
  work, and the server Executive control plane remains for its goal type. This box is the natural-language
  front door to them.
- **No model in Phase 2.** The nine requests are matched by fixed rules, and plans come from the existing
  planner. Claude is needed only when an objective fits no template and no department rule. That goes
  through the existing n8n Executive Dispatch draft (`uNF4qBQDwVb37ygb`), and publishing it needs Khaneil.
- **Approval can't be bypassed.** Sending creates a dry-run mission, which the engine holds in
  `AWAITING_APPROVAL` until Khaneil approves its exact plan (binding hash) in the Task Center.
- **The mission's history is the audit.** The engine's PostgreSQL `mission_events` is authoritative. The
  local request history is a convenience that links the request to its mission.

### Daily briefing (2.4)

"Brief me on Atlas today" gives the briefing on demand from the Core. Sending it on a schedule uses the
existing Atlas · Executive Schedule draft (`J1bzNxcwUTPC9yw9`). **Blocked:** it needs Khaneil to publish
that workflow, and a delivery channel he chooses.

### Testing (2026-11-30)

Lint, typecheck: pass. `src/intelligenceCore`: 26 tests pass. Screenshots at 1512 and 390 are in the PR.

### Limitations

- Sending works only from the hosted web page, where the missions engine is reachable. Elsewhere the plan is
  a preview only, and the card says so.
- Request history is per device. The missions themselves are shared, because they live in PostgreSQL.
- Intent matching is keyword-based. A request that matches nothing becomes a mission objective, and the
  planner validates it.

## Phase 3: Intelligent agent dispatch

Branch `claude/project-thread-l4tr5e-phase3`, stacked on Phase 2.

### What was built

- `src/intelligenceCore/dispatch.ts`: one deterministic, explainable dispatcher. For a piece of work it scores
  every catalog agent and lists each factor with its points and a reason:
  - **Skills**: words the work shares with the agent's declared capabilities and registry tasks (+3 each, up to +12).
  - **Building**: +3 when the agent works in the work's building.
  - **Tools**: when the work names Atlas tools, an agent must hold every grant (`AGENT_GRANTS`) or it is refused.
  - **Availability**: from the Core's agent state. Ready +2, working -1, last run failed -2, paused in the catalog -3,
    unknown 0 ("Not known", never treated as free).
  - **Workload**: -2 per open Task Center task, up to -8.
  - **History**: completed minus twice failed Task Center tasks in 30 days, capped at plus or minus 4. "No history" adds nothing.
- Eligibility refusals with reasons: retired or unavailable, ruled out (failed it), missing tool grants, and a
  duplicate guard (the agent already holds an open task with the same title).
- An agent only leads when its skills, building or tools match. Being idle alone is never a reason. When nobody
  matches, the plan says Khaneil has to assign it or add the capability (human intervention).
- Teams: lead, up to two support agents (at least half the lead's score) and a reviewer who is never the lead,
  picked from agents granted `qa.verify_change` or `executive.verify` or declaring review work. Sequential or
  parallel order.
- Reassignment after failure: a failed task is dispatched again without the agent that failed it.
- `src/views/core/DispatchConsole.tsx`: an Agent Dispatch section in the Intelligence Core. It lists queued
  tasks with no agent and failed tasks, each with the recommendation, the factor list and "Not eligible"
  reasons, plus a "Who should do this?" preview with an optional team.

### Decisions

- Dispatch recommends; Khaneil assigns. "Assign" uses the Task Center's own `editTask`, so the edit and
  assignment are recorded in the task's history, and the agent is checked again when the task starts.
- Ties go to the agent id that sorts first, so the same input always gives the same plan.
- No new metric is invented: history comes only from Task Center outcomes on this device.
- Visual dispatch sync uses what exists: once an assigned task runs, the Core marks the agent as working and the
  Command Center's agents (Interaction Engine) show that real state. No new 3D work in this phase, so the
  realism stack's files are untouched.
- The Task Center's intake router (`ruleRouter`) is unchanged in this phase; switching it to the dispatcher
  would change automated assignment and is left for Khaneil to approve.

### Testing (2026-11-30)

Lint, typecheck: pass. `src/intelligenceCore` and `src/tasks`: 58 tests pass (13 new for dispatch). Screenshots
at 1512 and 390 use two Task Center tasks seeded as labelled screenshot fixtures.

### Limitations

- Task history is per device, like the Task Center itself.
- Skill matching is word-based over the catalog's declared capabilities. An agent whose manifest declares
  nothing can only be picked by building or tools.
- Missions keep their own planner's owners; using the dispatcher for mission steps is a later step.

## Phase 4: Organizational memory and knowledge

Branch `claude/project-thread-l4tr5e-phase4`, stacked on Phase 3.

### What was built

- `src/intelligenceCore/knowledge.ts`: one search across the knowledge Atlas already keeps, without copying it:
  - **Organization memory**: PostgreSQL `memory_items` (migration 0003) through the existing
    `GET /api/data/memory/search`, which applies the access rules on the server.
  - **This device**: the agent-intelligence store (seeded policies plus memory written on this device), scored
    with the same retrieval rules agents use. Retired and disputed records are left out.
  - **Output Library**: D1 metadata through the existing Library search (files stay in R2).
- Ranking is fixed: trusted first (verified memory, approved outputs), then matching words, then newest.
  Instruction-like text (the shared `injectionIn` guard) is shown last with "Not trusted until you verify it".
- Outputs and the memory that cites them are linked both ways, by the output reference `output:<id>`, id, key
  or link.
- "Remember as knowledge": Khaneil keeps an approved output as project knowledge in organization memory.
  It goes through the existing `POST /api/data/memory`, citing the output (`document` / `output:<id>`), with an
  idempotency key per output version. Owner-written project knowledge is verified by the server's own rule.
  Samples, outputs awaiting approval, rejected outputs and instruction-like text are refused.
- `knowledge.updated` events: the Core fingerprints device memory (new, verified, retired; seeded records
  never count) and records an event when Khaneil remembers an output. A log saved before Phase 4 takes its
  first read as the baseline.
- `src/views/core/KnowledgeConsole.tsx`: the Organizational Knowledge section, with each source's state
  (read, unavailable with the reason, searching), trust labels, links and the Remember button.

### Decisions

- No new tables or migration: 0003 already holds organization memory, and its search and write routes
  already enforce access, secrets refusal and verification. The Core only reads them.
- No semantic or vector search: keyword plus metadata is enough for the volume Atlas has, as planned.
- Moving device memory into PostgreSQL wholesale was not done: device memory is written by the device-side
  agent tools and would need a sync design. Remembering outputs covers the main gap (outputs not reaching memory).
- Organization memory search runs on the hosted web page only; the Mac app's site route is read-only overview,
  and the section says so.

### Testing (2026-11-30)

Lint, typecheck: pass. `src/intelligenceCore`: 51 tests pass (13 new for knowledge). The draft for Remember
is checked against the server's own `parseMemoryWrite`. Screenshots at 1512 and 390 show the local preview,
where organization memory and the Library are honestly unavailable and device knowledge answers.

### Limitations

- Organization memory and Remember need the hosted page and migration 0003 (applied).
- Device memory stays per device.
- The Library search covers metadata (title, summary, agent), not file contents beyond what the Library indexes.

## Phase 6: Strategy meetings

Branch `claude/project-thread-l4tr5e-phase6`, stacked on Phase 4 (Phase 5 waits for the Command Center
realism stack, #559 to #570, which it must build on).

### What was built

- `src/missions/meetings.ts`: eight meeting types (executive strategy, business performance, product
  opportunity, engineering planning, infrastructure incident, organizational performance, agent improvement,
  town hall). Each defines its objective, agenda, participants (the lead of each agenda item's work kind),
  facilitator (the mission coordinator), relevant-knowledge words, required outputs, budget, time limit,
  decision authority (Khaneil) and approvals.
- Each meeting is a **mission template** (`MEETING-001` to `MEETING-008`, the format migration 0005 accepts)
  registered in `src/missions/templates.ts`, so it runs through the existing missions engine: plan approval,
  per-task cost caps and leases, reviews, the emergency stop, audit history and Output Library filing.
- Fixed collaboration shape, no free conversation:
  1. Brief (coordinator, local, no model): context and agenda.
  2. Findings: each participant works its own agenda item in parallel, with evidence, attributed to it.
  3. Peer review: reviewers start only after every finding is in, and name the finding they check.
  4. Decision-support report (coordinator, local, no model).
  At most three working rounds; a review can send work back at most `maxRevisions` (2) times.
- `strategyRoom(mission)`: the Strategy Center's state read only from the meeting mission: seats with
  each agent's role and real task status, agenda progress, the findings wall (attributed), pending
  approvals, spend against budget.
- `src/views/core/MeetingsConsole.tsx`: a Strategy Meetings section in the Intelligence Core. Pick a meeting
  and see its full setup; "Call this meeting (dry run)" creates the mission through the existing
  `createMission`; the Strategy Center shows the latest meetings; after a meeting completes Khaneil can
  create a follow-up task, which requires approval before it runs.
- The Core snapshot now carries the missions read, so meeting views don't poll again.

### Decisions

- No approval gate inside a meeting: Khaneil approves the meeting plan before it runs, and every
  recommendation is only a proposal until he creates a follow-up task (which itself needs approval).
- Meetings reuse existing work kinds and deliverables; no new adapter or model path. A town hall is local only
  and costs nothing.
- Called as dry runs from the Core. Live meetings use the engine's existing live switch
  (`ATLAS_MISSIONS_LIVE`) and Khaneil's plan approval, unchanged.
- The 3D Strategy Center (chairs, occupancy, the presentation wall in the room) is Phase 5 work on top of
  the realism stack. `strategyRoom()` is the state it will render, so the 2D and 3D views read the same data.

### Testing (2026-11-30)

Lint, typecheck: pass. `src/missions`: 53 tests pass (14 new). Every meeting plan passes the engine's own
`checkMissionPlan` with the real catalog roster and its budget, and goes through `validateMissionRequest`
and `planMission` like any request. Screenshots at 1512 and 390 show the setup; the local preview cannot
read missions, so the Strategy Center there says so.

### Limitations

- The meeting report is the existing executive mission report; the PDF and spreadsheet formats depend on
  the engine's report filing, unchanged here.
- Follow-up tasks are created one per meeting with Khaneil's click; splitting a report into individual
  recommended actions needs structured report output (Phase 8).

## Phase 7: Scenario planning

Branch `claude/project-thread-l4tr5e-phase7`, stacked on Phase 6.

### What was built

- `src/intelligenceCore/scenarios.ts`: a scenario is an objective, a budget, Khaneil's available hours and
  editable assumptions (minutes per approval, minutes per step review, hours per step he does himself).
  It runs the objective through the real mission planner (`validateMissionRequest`, `planMission`, dry run)
  and compares six strategies over that plan:
  - Low-cost: agents do only steps capped at $0.30 or less; Khaneil does the rest.
  - Balanced: the planner's plan; Khaneil approves it and reviews the report.
  - High-resource: the plan plus every independent review that applies.
  - Manual: Khaneil does every step; no model spend.
  - AI-assisted: agents do every step and Khaneil reviews each one.
  - Automated: agents do every step; Khaneil approves the plan and gates only.
- Every figure carries its basis:
  - Recorded: the per-step cost caps the engine enforces, and the average actual cost of the same work in
    completed tasks of past live missions (dry runs are left out).
  - Assumption: the numbers Khaneil types.
  - Estimate: arithmetic over the two (his hours; an upper bound on duration from plan depth times the
    15-minute task limit).
  With no history the typical cost is "Unknown", never invented. No confidence scores, no forecasts, no model.
- `recommend()`: among strategies that fit both the budget and his hours, the lowest worst-case cost, then
  the fewest extra risks, then the fewest of his hours. Says why, or says nothing fits.
- `scenarioMarkdown()`: the report (assumptions, comparison, recommendation, steps, risks) for export.
- `markdownPdf()` in `src/reports/pdf.ts` reuses the existing dependency-free PDF writer, so "Save as PDF"
  works on the web page and in the Mac app through the existing `save_pdf` command (no Rust change).
- `src/views/core/ScenarioConsole.tsx`: a Scenario Planning section in the Intelligence Core with the
  form, the comparison table (pick a row for its detail), steps with dependencies, outputs, success
  criteria, risks, sensitive actions held for Khaneil, Save as PDF and Copy as Markdown.

### Turning a scenario into work

- A strategy where agents do every step: "Turn into a dry-run mission" (existing `createMission`); nothing
  runs until Khaneil approves its plan in the Task Center.
- A strategy with steps for Khaneil: "Create N tasks for you" in the Task Center, each requiring approval.
- The simulation itself writes nothing and calls nothing.

### Testing (2026-11-30)

Lint, typecheck: pass. `npm test`: 2974 pass, 1 fail (the known `scene.test.ts` timing test, which fails
on main too). 14 new scenario tests (determinism, labels, no-history, history from live missions only,
manual costs $0, low-cost and high-resource rules, assumptions, recommendation, budget and hours fit,
refused objectives, held sensitive actions, Markdown export) and 1 new PDF test. Screenshots at 1512 and 390.

### Limitations

- Durations are upper bounds from the task limit, not a schedule; Atlas has no recorded task durations yet.
- High-resource extra reviews show the cost of asking for them; the planner still decides the reviews of
  a real mission.
- Scenarios are not saved; export the PDF to keep one.

## Phase 8: Organizational learning

Branch `claude/project-thread-l4tr5e-phase8`, stacked on Phase 7. It builds on the agent-intelligence
records Atlas already keeps on the device: evaluations, feedback, improvement proposals, numbered versions
and memory (`src/intelligence/`). There is no new store, no server change and no migration.

### What was built (`src/intelligenceCore/learning.ts`, `src/views/core/LearningConsole.tsx`)

- **Mission evaluations.** Every finished task of a live mission gets an evaluation record. Dry runs
  are simulations and are not scored. The metrics are:
  - completion
  - quality, from the independent review (1 passed first time, 1/(1+revisions) after changes)
  - sources (presence of a deliverable or an https source, never volume)
  - cost against the cap
  - duration
  - failures (retries and errors)
  - compliance (within the cap and no error, which caps the score at 40 when broken)
  - Khaneil's rating, kept beside the score and not mixed in

  Accuracy and tool usage are recorded as not measured, because Atlas has no ground truth and mission
  tasks don't log tool calls. The criteria depend on the kind of work: research is judged on sources,
  engineering and commerce on a passing review, and local steps only on finishing. More findings never
  raise a score.
- **Self-assessment.** Agents hand in "Lesson:", "Worked:", "Challenge:", "Error:", "Improvement:",
  "Result:" and "Evidence:" lines in their findings. "Keep as observation" stores them as unverified
  operational memory in the agent's own building, through the store's normal write checks. Text with a
  secret or instructions is refused. Khaneil's verification turns an observation into a lesson that is
  retrieved like any verified memory.
- **The improvement loop**, shown as seven stages read from the records:
  1. Observe: evaluations.
  2. Analyze: fixed-threshold suggestions, both the existing ones and new mission ones for work sent back by review, missing sources and repeated failures.
  3. Recommend: proposals waiting for review.
  4. Validate: whether each proposal's evidence ids exist in Atlas's records.
  5. Approve.
  6. Improve: applied versions.
  7. Measure.

  Proposals go through the existing `propose`/`reviewProposal` flow, and the protected-target rule still
  refuses permissions, security, approvals and deployment.
- **Controlled change.** `measureVersion()` compares the agent's runs before an applied change with the
  runs after it, up to 20 on each side and stopping at a rollback. A change is "supported" only with
  5 runs on each side, a gain of at least 5 points, no lower completion and no new breach. Otherwise
  the verdict is "worse" (with the suggestion to roll back), "no clear difference" or "not enough runs
  yet". Rollback is the existing versioned `rollback`.
- **Periodic organizational review.** It runs weekly, every two weeks or monthly (a setting on the
  device), shows when it is due, and is prepared on demand. It covers:
  - agent performance
  - workflow reliability (mission work kinds plus n8n failures)
  - bottlenecks (blocked tasks, approvals waiting more than a day, blocked missions, work sent back)
  - costs
  - knowledge gaps (unverified memory, work without sources)
  - business opportunities (opportunity reports filed in the Output Library)
  - recommended improvements

  It can be saved as a PDF.

### Decisions and limits

- Experiments: a change is tested by being applied as a numbered version and measured against its
  baseline; regressions show up as "worse". Running a candidate prompt side by side in a test environment
  needs the n8n workflows to accept a prompt version, which they don't yet. Isolated trial runs use the
  missions engine's dry-run mode, which is not scored.
- The review uses the device's records. Running it on the existing n8n schedule (the executive tick)
  needs a server route that reads the same records, and publishing that schedule needs Khaneil's OK.
  Until then the review is prepared from the Core when it is due.
- Self-assessments only appear when agents write those lines. Asking each n8n agent to write them is a
  prompt change in n8n, which needs Khaneil's OK.

### Testing (2026-11-30)

Lint, typecheck: pass. `npm test`: 2989 pass, 1 fail (the known `scene.test.ts` timing test). There are
15 new tests:
- live-only scoring, task-specific criteria, no reward for volume, revisions, cost breach, human rating kept apart
- self-assessment parsing and memory rules, refusal of instruction text
- measurement verdicts and rollback cut-off
- mission suggestions with evidence ids, loop stages and evidence validation, review and export, cadence

Screenshots at 1512 and 390 use labelled fixture evaluations seeded only in the screenshot spec.

## Phase 9: City-wide coordination

Branch `claude/project-thread-l4tr5e-phase9`, stacked on Phase 8. Read-only. There are no new routes, no
migration and no external action.

### What was built (`src/intelligenceCore/city.ts`, `src/views/core/CityConsole.tsx`)

- **Organizational integration.** The City Operations section lists every enabled building that
  houses a module, read from the module registry (`workspaceBuildings`: catalog projects with a module,
  plus landmarks). It invents no building. For each building it shows:
  - its agents and how many are working
  - the open missions its agents work on
  - the incidents of its module

  Each building's health is one of:
  - critical: a critical incident
  - needs attention: an incident or a failing agent
  - healthy: agents report and nothing is open
  - not verified: nothing was read for it, and it is never shown as healthy

  Not-verified buildings are folded behind a button.
- **Cross-district missions.** `missionRoutes()` follows each open mission across buildings in plan
  order, with the steps done at each stop, the hand-offs where a step depends on another building's
  step, the spend against the budget, and the state. The missions engine already coordinates the example
  mission's sequence (interpret, retrieve memory, dispatch, research, commercial, finance, engineering,
  report, owner review). This is the city view of it.
- **Infrastructure telemetry.** `infrastructureCoverage()` has one row per source the brief names.
  - Read from what the Core holds: service availability, n8n, GitHub CI, the database (with latency),
    AI API usage and sign-in.
  - Deployments come from each host's deploys (the same reads as the Infrastructure Operations Hub),
    and security alerts from the GitHub alert counts (the Security & Infrastructure Center).
  - Business tools come from the n8n node types of each published workflow (`toolsOf()` in
    `server/n8n.ts`): which outside services they use, and their failed runs. Only the node type is
    read; no credential or parameter.
  - Hostinger is not listed: Khaneil stopped using it (the VPS was removed on 2026-10-28).
  - Resource usage says "Not connected". The hosts are managed (Cloudflare Pages, n8n Cloud, GitHub)
    and don't report CPU or memory; Cloudflare request and error counts would need Account Analytics:
    Read on the site's token.
  - Backups is a warning: the Atlas database is on Supabase's Free plan (checked 2026-11-30), which has
    no automatic backups. `BACKUP_LINE` in `city.ts` says so and needs updating if that changes.
  - Nothing unread is green.
- **Incident lifecycle.** This is kept on the device (`atlas:core-incidents`).
  1. Detected and classified from the Core's incidents, with read-only diagnostics and a fixed recommended fix per source.
  2. Assigned: the suggested assignee is an available agent in the module's building, otherwise Khaneil.
  3. Fix approved: this creates a Task Center task that requires approval.
  4. Resolved, either when Atlas's checks stop seeing the incident or when Khaneil marks it resolved.
  5. Reviewed: a post-incident review note.

  Nothing acts on a system.
- **Opening the Core from anywhere.** Searching "intelligence", "core", "scenario", "incident" and
  similar words in the header search offers the Intelligence Core. It also still opens from the Command
  Center building and the Command Center tab.

### Decisions and limits

- City lighting: the map already lights buildings from verified agent runs (`useBuildingActivity`,
  `ActivityGlow`). Lighting buildings for Core incidents would keep the Core running whenever the map is
  open, and it touches the map the realism stack is changing. It is left for Phase 5, where the in-building
  responses are built on that stack.
- The lifecycle lives on the device, like the Task Center. A server incident table (`eng_incidents`) is the
  path to sharing it between the Mac and the web page.
- Remediation is never executed by Atlas. An approved fix is a task, which waits for approval again before
  it runs.

### Testing (2026-11-30)

Lint, typecheck: pass. `npm test`: 2998 pass, 1 fail (the known `scene.test.ts` timing test). There are
9 new tests:
- the directory matches the registry
- unknown is never healthy
- incidents map to their module's building
- mission route stops and hand-offs
- coverage honesty
- the lifecycle from detection to review
- no duplicate incidents

Screenshots at 1512 and 390.

## Phase 5: Smart building

Branch `claude/project-thread-l4tr5e-phase5`, stacked on Phase 9 after main (with the realism stack, 9545d93)
was merged into it.

**Goal.** The Command Center and the city respond to the Core's state: the Strategy Center shows the real
meeting, the rooms say what the Core knows about them, and the map lights buildings with open incidents.

### What was built

- **Strategy Center Meeting tab** (`src/intelligenceCore/smartBuilding.ts` `currentMeeting`, `meetingWall`;
  `src/realism/presentationWall.ts`). The presentation wall gets a Meeting tab drawn from `strategyRoom()` of
  the newest open meeting mission (otherwise the newest finished one): each agenda item with its agent and
  status, the findings handed in with who said them, and spend against budget. It reads the Core's own
  missions read; with no meeting it says "No meeting yet".
- **Rooms that answer to the Core** (`roomResponses`, `src/views/office/useRoomResponses.ts`). Room labels
  in the Command Center add a coloured line: Mission Control shows open incidents (critical in red), the
  Strategy Center the meeting in session or the last one, the agent workstations how many agents are working,
  and the review desks what waits for Khaneil's approval. If the Core isn't running they say so.
- **City lighting for incidents** (`incidentIllumination`, `withIncidents`, `src/views/map3d/incidentLights.ts`).
  A building the city directory marks critical or needing attention glows amber through the map's existing
  activity glow. A building running work keeps its running light. This is behind the Labs switch "Light buildings
  with open incidents", off by default, because it keeps the Core running while the map is open.

### Decisions and limits

- The chairs, desks and the rest of the room objects were already on the Interaction Engine in the realism stack;
  Phase 5 adds responses, not a second object registry.
- Nothing acts on a system. Room lines and lights only read the Core's snapshot.

### Testing (2026-12-01)

Lint, typecheck: pass. `npm test`: 3110 pass, 1 fail (the known `scene.test.ts` timing test). There are 9 new
tests in `smartBuilding.test.ts`. Screenshots at 1512 and 390 (`visual/intelligence-core.visual.ts`, "Phase 5").
