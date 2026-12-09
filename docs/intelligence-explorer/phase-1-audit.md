# Intelligence Explorer: Phase 1 audit and graph foundation

Khaneil's brief (2026-12-08): turn INTEL into the place that explains how Atlas works as one
organization, with six views (Architecture, Agent Network, Memory & Knowledge, Execution Flows,
Mission Intelligence, System Health), a 2D default and an optional 3D mode, all on one graph, and
nothing shown as working without a record. This file is the Phase 1 audit, the graph schema, and
the plan for the phases after it. The mockup's numbers are illustrative and are not used anywhere.

## 1. What exists today (main at b30501d, 2026-12-08)

| Area | Where it lives | What the Explorer takes from it |
| --- | --- | --- |
| INTEL section | `src/lib/sections.ts` tabs: Overview (`guide`), Intelligence (`intel`), Engineering Review, Repositories, Activity, API | Kept as they are. The Explorer is added inside INTEL; nothing is removed. |
| Automations → Flows | `src/views/agents/Flows.tsx`, `src/automations/flows.ts` (owning agent's automations joined by recorded handoffs, lifecycle board) | Untouched. Phase 2 adds "Open in INTEL" from a flow (deep link by catalog id, `nodeForCatalogId`). |
| Agents, automations, owners, n8n links | `catalog/*.yaml` → `src/catalog/`, `registry/` (`isAiAgent`, `ownership`, `n8nWorkflowIds`) | Agent, automation, n8n workflow, GitHub Action and repository nodes; `maintains` edges from `owned_by`. |
| Mission contracts (12 parts, #649) | `registry.contract` in the catalog, checked by `src/missions/agentContracts.ts` | Goals served and owned, plays, handoffs (`hands_to`), verifiers, approval categories. |
| Departments | `src/missions/departments.ts` (8 departments, leads) | Department nodes, `orchestrates` and `reports-to`. |
| Skills | `src/intelligence/capabilities.ts` (`CAPABILITIES`, `AGENT_GRANTS`) | Skill nodes, `executes` edges, and declared memory access (`memory.retrieve`, `memory.write_working`, `memory.propose_operational`). |
| Memory | Postgres `atlas.memory_items` (0003, `server/memory/service.ts`), Memory Intelligence Center (#652, owner only), device memory (`src/intelligence/memory.ts`), Intelligence Library (D1 + R2) | Memory store nodes; counts only, never contents. |
| Run records and data health | `server/data/runRecorder.ts`, `GET /api/data/health` (#626, owner only, counts only) | Run history truth, per-agent run coverage, Supabase/Hyperdrive reachability. |
| n8n | `src/n8n/runs.ts` (`/api/n8n` or the Mac shell, read-only key, polled every 2 min while used) | Workflow truth from the latest run; "switched on in n8n, not in Atlas" detection. |
| Agent live status | `registry/telemetry.ts` `operationalState` (GitHub, n8n, D1 reports) | Passed in as `operational`; decides an agent's truth when present. |
| Hosting | `src/infra/hosts.ts` | Infrastructure nodes (websites, Atlas web, Atlas Mac). |
| Goals and objectives | Benjaire `BJR-001..008` (`src/business/objectives.ts`, public), Compass goals in `atlas.goals` (wording private, #655) | Objective nodes. Compass goals appear by code only ("Compass goal LS-001"). |
| Missions, tasks, approvals | `server/missions/engine.ts`, Task Center, `/api/missions/*` | Approval gate nodes now; mission/task/result nodes in Phase 4. |
| Evidence-based status (#643, draft) | `src/operations` snapshot | Not on main yet. When it merges, its per-agent state feeds `operational` (no second status rule). |
| Graph and diagram code | `src/workflows/graph.ts` (layered layout, no library), `views/workflows/WorkflowCanvas.tsx`, three.js + R3F for the map | 2D reuses the existing SVG/layered approach; no React Flow needed (see §5). 3D reuses R3F in Phase 6. |

## 2. The graph model (`src/intelGraph/`)

One derived model, built on the page from the sources above. It is not stored and is not a
registry: every node and edge names its source (`provenance`), and the catalog stays the authority.

- **Nodes** (19 kinds): control plane, department, agent, skill, memory store, knowledge source,
  automation, n8n workflow, GitHub Action, repository, infrastructure, database, integration,
  objective, mission, task, approval, result, artifact. Ids are stable: `<kind>:<key>` (catalog id,
  n8n id, goal code).
- **Edges** (15 kinds, directional): orchestrates, delegates to, reports to, reads from, writes to,
  retrieves context from, produces knowledge for, triggers, executes, depends on, validates,
  approves, maintains, contributes to, hands off to. Each has provenance, truth and a time when a
  record proves it.
- **Truth** (7 states, on every node and edge): verified, executing, configured (not verified),
  failed, awaiting approval, proposed, unknown. Only a record makes something verified: an n8n
  run, agent telemetry, a database health answer, memory records. Declared facts stay configured.
- **Domains**: each node sits in one of the eight Architecture domains (Mission Control, AI Agent
  Network, Memory & Knowledge, Automations & Workflows, Infrastructure & Data, Business Operations,
  Compass, Engineering & Projects).
- **Sources**: the graph lists every source with connected / loading / not connected / error, so
  the views can show what is unknown and why.

Files: `types.ts` (schema), `build.ts` (`buildIntelGraph`, pure), `query.ts` (index, upstream and
downstream, highlight, filter, inspector sections, deep-link lookup), `gaps.ts` (gap detector),
`intelGraph.test.ts` (15 tests).

## 3. What the catalog alone says today

Built from main with no live source (what any visitor sees before n8n and the database answer):

- 164 nodes, 580 edges: 23 AI agents, 66 automations (37 n8n workflows, 14 GitHub Actions, 15
  other), 8 departments, 18 skills, 17 objectives (8 Benjaire, 9 Compass codes), 5 approval gates,
  4 memory stores, 3 knowledge sources, 6 infrastructure services, 3 databases, 4 integrations,
  6 repositories.
- Truth: 125 configured, 29 unknown, 9 proposed, 1 verified (the bundled catalog itself). Nothing
  else is claimed as working until a live source is read.
- Gaps found:
  - 2 automations serve no objective: Data Intelligence · Budget and Credit Watch, Daily AI Job Feed.
  - 11 agents have no memory access granted (Margaret, Marcus, Nadia, Mateo, Andre, Nina, Grace,
    Jordan, Elijah, Sofia, Connor), and the same 11 never write what they learn back to memory.
  - 4 integrations Atlas can't verify (Stripe, Cloudflare, Splunk, Canva): named in manifests, no
    read-only check.
  - 2 skills granted to nobody (Run a GitHub workflow, Publish a product).
  - 0 automations without an owner, 0 objectives without an agent.

Fixed on 2026-12-08 (gap-fix PR, stacked on #656):
  - The 11 agents get memory access in a new `MEMORY_GRANTS` record (read their own building's
    memory, 7-day working notes there). It's separate from `AGENT_GRANTS`, so it never makes an
    agent eligible for live mission work, model routing or tools. The memory service already scopes
    reads by building, and nothing about how it enforces that has changed.
  - Budget and Credit Watch runs in Priya's daily health-check play (LS-009). Daily AI Job Feed
    runs in Grace's role-qualification play (LS-001).
  - Run a GitHub workflow and Publish a product are marked Khaneil-only: they never go to agents
    and aren't counted as unused.
  - Integrations: `buildIntelGraph` now takes `hosts` (deploy status) and `integrations` (read-only
    checks). Cloudflare is verified from the Atlas web Pages deploy. Stripe is verified from the sales
    read once Phase 2 passes it in. Splunk and Canva have no read-only check anywhere in Atlas, so they
    stay flagged and the reason is shown.

With the live overlay the app adds: workflow truth from n8n runs, workflows switched on in n8n but
missing from the catalog, agent truth from telemetry, run and memory counts from the database.

## 4. Gaps in the data sources themselves

| Missing | Effect | Where it gets fixed |
| --- | --- | --- |
| Agent-to-agent messages are not recorded as events | Agent Network can show declared handoffs (contracts) and queued handoff tasks, not conversations | Phase 3 reads queued handoff tasks; real message events need a recorder (later, Khaneil's call) |
| Memory retrievals are not logged per run (use_count is 0 everywhere, #652 audit) | "Which memory did this run use" can't be traced yet | Phase 3 shows declared access and writes; retrieval logging is a separate server change |
| Mission/task/result records are only reachable through the mission API | Execution tracing needs them | Phase 4 reads `/api/missions/*` (read only) |
| D1, R2 and GitHub reachability aren't checked by one call | Those nodes stay unknown | Phase 5 reuses existing GitHub data and the Library's own status |
| #643 evidence snapshot isn't merged | Agent truth uses `registry/telemetry.ts` until it is | Feed its state into `operational` after it merges |

## 5. Decisions

- **No new graph library.** The 2D view needs a radial domain layout and a layered dependency
  layout; `src/workflows/graph.ts` already has the layered one and SVG handles a few hundred nodes.
  React Flow would add a dependency for panning and zooming that SVG `viewBox` does.
- **INTEL keeps its tabs.** One new INTEL tab holds the Explorer, with the six views as pills inside
  it (layout picked by Khaneil from mockups before any UI is built).
- **Read-only.** The Explorer fetches with existing read endpoints and existing polling (n8n every
  2 minutes while visible, data health on open). It has no write action; links open the existing
  screens where actions already sit behind their approval gates.
- **Privacy.** Compass goal wording, memory contents, run inputs and secrets never enter the graph.
  Owner-only sources (data health, memory center) are only read where they already are.

## 6. Phases

1. Foundation: this audit, the graph schema, builder, queries, gap detector, tests. (This PR.)
2. Explorer shell in INTEL, Architecture view (2D), inspector, filters, search, deep links from
   Flows and Agents. Needs Khaneil's layout pick first.
3. Agent Network and Memory & Knowledge views.
4. Execution Flows and Mission Intelligence (mission API, read only).
5. System Health and gap list with links to each component; live refresh on the existing polling.
6. Optional 3D Living Network on the same graph, off by default, inside the existing R3F budget.
7. Stabilization: performance, phone layout, error states, accessibility.

## 7. Status on 2026-12-08 (Phases 2 to 7)

| Phase | Where | What shipped |
| --- | --- | --- |
| 2 | #659 | Intel → Explorer (first Intel tab), Architecture view, directory and state filters, inspector, three answers, goals → proof strip, Flows "Open in INTEL" |
| 3–4 | this PR | Agent Network, Memory & Knowledge, Execution Flows and Mission Intelligence as column views (`intelGraph/views.ts`). Missions and tasks come from the same read Mission Control uses (`useMissions`), newest 25, with truth taken from their recorded state |
| 5 | this PR | System Health: every source and whether it answered, proven share by area, gaps grouped worst first with the fix and links to each part. "Read again" refreshes n8n, data health and missions, and the graph rebuilds every minute |
| 6 | this PR | Optional 3D view of the same graph (`intelGraph/layout3d.ts`, `views/intel/Explorer3D.tsx`). three.js loads only when 3D is switched on, and it draws on demand |
| 7 | this PR | Shared `Stage` (zoom, pan, fit, reset, full screen) for every 2D view, phone order (map, inspector, directory), tests for every layout, visual spec `visual/explorer.visual.ts` |

Still open: agent-to-agent messages and memory retrievals aren't recorded per run (§4), so those
views show declared access and recorded handoffs, not conversations. D1, R2 and GitHub reachability
stay unknown until a read-only check exists. Splunk and Canva stay flagged as unverifiable for the
same reason.
