# Data consistency standard (AGDC-001)

**AGDC-001, the Atlas Global Data Consistency Rule** (Khaneil, 2026-12-09): Atlas is one system. When
anything is created, changed, renamed, switched on or off, archived or deleted, every place that shows
or depends on it reflects the change. The short form and the "done" questions live in `CLAUDE.md`; this
page is the reference behind them.

It builds on two older rules that are now part of it: **keep the dashboard tabs current** (2026-11-13)
and **outside and inside change together** (2026-11-24).

## 1. Kinds of record and where each one lives

One source of truth per kind (see also [ARCHITECTURE.md](ARCHITECTURE.md) §3). Everything else reads it.

| Kind | Stable id | Source of truth | Lifecycle | Who may change it |
| --- | --- | --- | --- | --- |
| Agent, automation | catalog `id` (`[a-z0-9-]+`) | `catalog/*.yaml` | `active`, `idle`, `paused`, `retired` | a pull request |
| n8n workflow | n8n workflow id | n8n Cloud; linked from the owning catalog entry (`links`, label contains "n8n") | published = `active`, draft = `paused` | Khaneil in n8n; catalog follows in a PR |
| Skill (agent skill) | catalog `id` + `ESSENTIAL_ROLES.skills` | `catalog/*.yaml`, `src/catalog/essentialRoles.ts`; SKILL.md registry in `skills/` | as its agent | a pull request |
| Capability grant (permission) | capability id | `src/intelligence/capabilities.ts` `AGENT_GRANTS`, `MEMORY_GRANTS` | listed or not | a pull request, never a side effect |
| Building, desk, landmark | project id, building key | `catalog/workspace/buildings.yaml`, `workspace.yaml`, `src/inventory/mapInventory.ts` | planned, built, retired lot | a pull request |
| Goal, objective | goal code (`LS-…`, `BJR-…`) | Postgres `atlas.goals`; Benjaire objectives in `src/business/objectives.ts` | per goal state | Khaneil (web), migrations |
| Mission, task, approval | mission id, task key, approval id | Postgres `atlas` (missions tables) via `/api/missions/*` | mission state machine (`src/missions/lifecycle.ts`) | Mission Control; approvals only by Khaneil |
| Memory record | record id | Postgres `atlas` memory tables via `/api/data/memory/*` | captured → reviewed → kept or expired (`docs/agent-memory.md`) | agents propose; Khaneil reviews |
| Execution record (run) | n8n execution id, GitHub run id, `agent_runs` id | n8n, GitHub, Postgres `agent_runs`, D1 `events` | queued, running, succeeded, failed | the system that ran it |
| Host, spend cap, integration | host id, cap id | `src/infra/hosts.ts`, `src/finance/caps.ts`, `catalog/workspace/finance.yaml` | listed or not | a pull request |
| Device-only record | per store | one `localStorage` key per store (`lib/storage.ts`) | per store | this device only |

In code, `src/entities/` gives each of these one typed shape (`Entity`: kind + stable id, owner,
lifecycle, last change, who may see it, source, relations) read straight from the source, storing
nothing. `staticEntities(catalog)` covers what ships with the app; Postgres and n8n records join it
where their stores load them.

How they connect is already modelled in one place: the Intelligence Explorer graph (`src/intelGraph`),
which derives every node and edge from the sources above and never stores a copy.

## 2. Impact matrix

When a record of the kind on the left changes, these views must show it. The same table is
`IMPACT` in `src/entities/impact.ts`; `src/entities/entities.test.ts` fails if the two disagree.

| Changes | Agents | Automations / Plant | Map + interiors | Mission Control | Business / Objectives | Intel Explorer + System Health | Task Center / Memory | Command Center | Finance / Infra |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Agent | ✓ | ✓ | ✓ desk, figure | ✓ | ✓ | ✓ | ✓ | ✓ | |
| n8n workflow / automation | ✓ | ✓ | ✓ plaza objects | ✓ | | ✓ | | ✓ | |
| Skill / capability grant | ✓ | | | ✓ | | ✓ | ✓ | | |
| Memory record | | | | | | ✓ | ✓ | | |
| Goal / objective | | | | ✓ | ✓ | ✓ | | ✓ | |
| Mission / task / approval | ✓ | | ✓ activity | ✓ | ✓ | ✓ | ✓ | ✓ | |
| Building / landmark | ✓ | | ✓ | | | ✓ | | | |
| Host / spend cap / integration | | | | | | ✓ | | ✓ | ✓ |
| Execution record | ✓ | ✓ | ✓ routines (simulation only) | ✓ | | ✓ | ✓ | ✓ | ✓ spend |

## 3. How views stay in step today

- **Static records** (catalog, workspace, grants, hosts): every view reads the same files, so one pull
  request updates every tab. The tests below catch a side table left behind.
- **Live records, shared store**: n8n runs use one store (`src/n8n/runs.ts` `useN8nRuns`): one fetch,
  one timer while the window is visible, every screen subscribed. This is the pattern to copy.
- **Live records after a write** (AGDC-001 step 3): a client that writes (missions, objectives, goals,
  approvals, memory reviews) calls `announceChange([...kinds])` from `src/entities/changes.ts` when the
  site says yes. Every store showing those kinds reads again (`onChange`, `useRefreshOnChange`),
  including in other open Atlas windows on the device (BroadcastChannel `atlas:changes`, kinds only).
  Missions now share one store like n8n (`watchMissions`, `useMissions`): Mission Control,
  Organizational Missions, Objectives, the Explorer and the command runtime always show the same
  overview. Missions run on the hosted page only; the Mac app says so instead of reading them.
- **Outside changes** (AGDC-001 step 4): GitHub webhooks, agent runs and production events reach the
  page through the D1 `events` feed (`server/live.ts`, `/api/events?after=<cursor>`, `src/live/feed.ts`),
  polled every 5 seconds while visible. It is ordered, survives reconnects and reports gaps. Site writes
  now add to it too: after a mission route or a data API write commits (whoever made it: Khaneil on
  another device, an agent, an n8n callback, a schedule), `server/changes.ts` `noteChange` adds one
  `entity_changed` event holding the kinds that changed, never ids or content. The page turns new
  events into change notices (`changedKinds`): those kinds, plus `run` for agent runs and finished
  GitHub runs, or every kind after a gap. The first read after loading is history and announces
  nothing. A failed notice never fails the write. The `events` table already existed: no migration.

## 4. What is enforced

| Check | Fails when |
| --- | --- |
| `src/consistency/agdc.test.ts` | a side table keyed by agent id (city figures, roles, grants, model settings, plays, hand-offs, server skills, write actions) names an agent the catalog doesn't have, gives something to a retired agent, an AI agent has no permissions on record, a grant names an unknown capability, or this rule drops out of `CLAUDE.md`, `AGENTS.md`, the architecture doc or the PR template |
| `src/entities/entities.test.ts` | an entity from the shipped sources is defined twice, links to something no source defines (a missing building, owner, n8n workflow, capability or hand-off), a live record leans on a retired one, an owner is invented, or the impact matrix here and in code disagree |
| `server/changes.test.ts`, `src/live/feedChanges.test.ts`, data and mission route tests | a write that commits stops adding a change notice, a read, refusal or replay adds one, a notice carries anything but known kinds, or a broken feed fails a write |
| `src/catalog/dashboardData.test.ts` | catalog statuses, n8n links or district tool kiosks drift from what is live and agreed |
| `src/missions/playIndex.test.ts` | the generated play and hand-off indexes drift from the mission contracts |
| `bohConsistency.test.ts`, `businessHqInteriorPlan.test.ts`, `businessHq.test.ts` | a building's outside and inside drift |
| `src/lib/importCycles.test.ts` | an import cycle appears |
| Consistency monitor (`src/consistency/monitor.ts`, "Is Atlas in step?" at the top of System Health; `monitor.test.ts`) | at runtime: catalog active but none of the agent's n8n workflows (or its owned automations') published, catalog paused but its main workflow published, a linked workflow n8n doesn't have, a workflow switched on in n8n that no entry links, a contract break from §4's entity checks, an AI agent with no permissions on record, or a timed source (n8n, database health) older than a change notice for its kinds. Read-only: stale sources offer "Read again"; record fixes go through Fix with Claude (a draft pull request Khaneil merges); permission findings are described only. A rule whose source didn't answer reports nothing, and "Last full check" names the sources it couldn't check |
| Intelligence Explorer gap detector (`src/intelGraph/gaps.ts`, System Health) | at runtime: workflow switched on in n8n but not in the catalog, workflow with no owner, objective with no agent, and the other gap kinds |

## 5. Next steps (plan approved 2026-12-09)

Each is its own draft pull request, stacked on this one.

1. This rule, this page, the PR template section and `agdc.test.ts`.
2. A typed entity reference (kind + stable id, owner, lifecycle, timestamps, permission scope) in
   `src/entities/`, read from the sources above, storing nothing, using the Explorer's node kinds, with
   the impact matrix as data.
3. Shared missions store and change notices (`src/entities/changes.ts`), so a write in one tab
   refreshes every affected view, including other open Atlas windows. Done for missions, objectives,
   goals, approvals and memory; executive control and the remaining per-screen reads follow the
   same pattern as they are touched.
4. `entity_changed` events on the existing D1 feed from the mission and data write routes, so changes
   made elsewhere show within one feed poll. Kinds only (no ids), so the feed shares nothing new; a
   repeat only causes one more read.
5. The consistency monitor in System Health (Khaneil picked mockup A, the Journey block). Done:
   catalog vs n8n both ways, missing and unlisted workflows, stale sources, the entity checks
   (duplicates, links to nothing, including a building that doesn't exist) and grants. Tab counts can
   no longer disagree for missions, because every screen reads the one shared store from step 3, so
   there is no separate count rule. Auto-fix only re-reads a source; anything that changes a record
   goes to Khaneil as a Fix with Claude issue.
6. Live verification on a localhost preview and a final report.

Guardrails for all of it: no migration without asking first, no new dependency, no added polling loops,
sync never grants a capability or switches anything on, and simulation is never shown as proof.
