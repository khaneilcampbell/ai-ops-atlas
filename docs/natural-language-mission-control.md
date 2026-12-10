# Natural language Mission Control

Khaneil's brief (2026-11-30): describe any personal, business or engineering outcome in plain words and
have Atlas organize, plan, delegate, execute and evaluate it. The owner defines the objective; Atlas
coordinates the work, inside limits Atlas's code enforces.

This page holds the seven initial deliverables, then what the first vertical slice built. It extends the
Intelligent Command Center stack ([roadmap](intelligent-command-center/roadmap.md), PRs #572 to #585) and
the organizational missions engine ([organizational-missions.md](organizational-missions.md), #552 to
#560). It adds no second planner, registry, task store or command box.

## 1. Current architecture assessment

| Brief area | What already exists | Reused how |
| --- | --- | --- |
| Executive Agent | Atlas Executive control plane (`server/executive/`), Yusuf Demir (Agent Operations Lead) as mission coordinator | Yusuf's planner drafts every mission |
| Agent registry, capabilities | Catalog YAML, Agent Registry (`src/registry/`), identities, capability grants (`src/intelligence/capabilities.ts`), department contracts and work kinds (`src/missions/departments.ts`) | Agent selection reads department leads, work kinds and grants; nothing new is registered |
| Command Center | Command Center tab, Intelligence Core drawer (#572) with Executive Intelligence (#578), dispatch (#581), knowledge (#582), meetings (#583), scenarios (#584), learning (#585) | The conversation replaces the single-shot Executive Intelligence box in the Core, and opens anywhere as a palette |
| Task Center, workflow intelligence | Task Center (`src/tasks/`, device), workflow execution orchestrator (`src/execution/`), approvals (`atlas.approvals`, hash-bound) | Mission approvals stay in the Task Center; the palette decides them through the same `/api/data/approvals/<id>/decision` route |
| n8n | Live runs read (`/api/n8n`), allow-listed starts (`src/n8n/startable.ts`), Step Runner, mission orchestrator `rCZxvlIzXlXCSr1c` with the Business Operations step published 2026-11-30 | The slice's real run goes through the orchestrator via the missions engine; no new webhook |
| Database, memory | PostgreSQL `atlas` schema (migrations 0001-0005, all applied), mission tables, `memory_items`; D1 for the live feed and emergency stop | Missions, events, deliverables and spend live in the engine's tables; conversations stay on the device |
| Buildings, movement | Interaction Engine (#556), realism stack #559-#570 (open), Intelligence Core ring | Untouched: the city work waits for the realism stack |
| Auth, permissions | Cloudflare Access on `/api/*`, bearer keys on `/api/hooks/*`, Touch ID on the Mac, emergency stop (`ops_control`) | Missions are sent only from the hosted web page; every engine check still applies |
| Reporting, artifacts | Output Library (R2 + D1), mission deliverables with evidence, PDF reports | The deliverable viewer shows the engine's deliverables and their sources |

Gaps found: no multi-turn conversation, no structured intent (deadline, budget, deliverables,
constraints, references), no clarifying questions, one global autonomy notion per mission only, no
command palette, no client-side check that a result really ran in n8n.

## 2. Architecture

```
Khaneil ──words──▶ Intent engine (src/intelligenceCore/intent.ts)
                     rules today, IntentProvider seam for a model; every intent passes validateIntent
                 ──▶ Conversation (conversation.ts): answer │ ≤2 clarifying questions │ gap │ plan │ monitor
                     plan = Yusuf's planner (src/missions/planner.ts), agents from department contracts
                 ──▶ Autonomy ceiling (autonomy.ts): checkSend, deterministic
                 ──▶ [Khaneil presses Send] POST /api/missions/missions (same body the engine validates)
                 ──▶ Missions engine (server/missions/engine.ts): re-plans, hash-bound approval, grants,
                     budgets, emergency stop, dispatch to n8n orchestrator, report checks
                 ──▶ [Khaneil approves + starts]  n8n rCZxvlIzXlXCSr1c ──report──▶ /api/hooks/mission-message
                 ──▶ Result check (resultCheck.ts): validated only when each step has an n8n execution,
                     each department deliverable is verified with outside sources, spend ≤ budget
```

Intelligence (intent, conversation), planning (planner), execution (engine + n8n) and visualization
(`src/views/core/MissionControl.tsx`) are separate modules. No step lets a model or an agent start,
approve or widen anything.

## 3. Capability and workflow inventory (what a mission can really do today)

| Work | Department and agent | Runs live? |
| --- | --- | --- |
| Market research, competitor analysis, customer requirements | Business Operations · Leila Haddad (benjaire-product-lab) | Yes: orchestrator Business Operations step, published 2026-11-30; one Claude call with web search, about $0.14 a run (test execution 1203) |
| Mission plan, consolidated report | Agent Operations · Yusuf Demir | In Atlas, no model |
| Customer feedback research | Business Operations | No source exists |
| Engineering feasibility, architecture, prototype, reviews | AI Engineering, Security & Infrastructure | No published step: a live run reports "not run" |
| Pricing, go-to-market, launch, metrics | Product & Growth | No published step |
| Job search | none (Career Execution Agent exists as an allow-listed n8n start, not a mission department) | Gap, proposal below |
| Personal finance analysis | none (no authorized read-only data source in missions) | Gap, proposal below |

Other n8n workflows Atlas can already reach: Step Runner `tGYMec2rp0twZFxv` (6 steps), allow-listed
starts `career-job` and `product-idea` (`src/n8n/startable.ts`).

## 4. Data contracts

All strict TypeScript, validated at runtime where data crosses a boundary.

- **`ExtractedIntent`** (`atlas-intent/1`, `intent.ts`): text, mode (ask, research, strategize, execute,
  monitor), modeSource, domain (personal, business, engineering or null), objective, deadline (ISO),
  budgetUsd, deliverables, constraints, count, references (agent, mission, workflow), ambiguous,
  sensitive actions, followUp. `validateIntent` checks every field; a provider's malformed output falls
  back to the rules, and sensitive actions are always re-read by rule.
- **`MissionDraft`** (`conversation.ts`): objective, title, domain, mode, budget, deadline, constraints,
  deliverables, the engine-format `MissionPlan` (`atlas-mission-plan/1`: tasks with keys, agents,
  dependencies, acceptance, max cost, deliverables; success criteria; risk), held sensitive actions,
  agent picks (person, department, work, runs in Atlas / live in n8n / not live, granted tools, cost),
  gaps with proposals, complexity, risk, related missions, and the send check.
- **Mission body** (`missionBody`): exactly what the engine's `validateMissionRequest` accepts. The engine
  re-plans it with the same deterministic planner; the end-to-end test proves the plan approved is the
  plan shown.
- **Engine records** (unchanged, migration 0005): mission (ID, code, correlation ID, state, autonomy,
  mode, budget, spent), tasks (attempts, idempotency key, nonce hash, external execution ID, lease),
  events, handoffs, deliverables with evidence, approvals bound by hash.
- **`MissionResult`** (`resultCheck.ts`): status (pending, running, validated, partial, failed,
  simulated), headline, named checks, n8n execution IDs.

The brief's mission fields map onto these: mission ID and correlation ID (engine), original objective
(intent text), interpreted intent (ExtractedIntent), domain, success criteria and completion criteria
(plan), constraints, required capabilities and assigned agents (work kinds and picks), dependencies (DAG,
checked acyclic by the engine's `graph.ts`), workflow references (orchestrator step per work kind),
permissions (grants and allowed tools), estimated resources (task max cost and plan estimate), approval
requirements (mission approval, gates, sensitive actions), deliverables, retry policy (engine: 3 attempts,
lease timeout 900 s, 2 revisions).

## 5. Phased backlog

| # | Item | Status |
| --- | --- | --- |
| 1 | Intent engine, conversation, clarifying questions, five modes, palette (⌘⇧K), history, suggestions | Built (this PR) |
| 2 | Autonomy levels 1-4, budget ceiling, task and deadline limits | Built (this PR) |
| 3 | Approve, start, cancel and validated result in the palette | Built (this PR) |
| 4 | First real n8n mission from the palette | Waiting for Khaneil to run it (section 7) |
| 5 | Knowledge retrieval in drafts (Phase 4 search) and verified outcomes into memory | Next: drafts list related missions today |
| 6 | Career department adapter (career-job start) for job missions | Proposal, needs Khaneil's OK and an n8n publish |
| 7 | Read-only finance step for personal analysis | Proposal, needs Khaneil to choose a source |
| 8 | Publish more department steps (Engineering, Growth) | Needs Khaneil to publish in n8n |
| 9 | Living city: agents walk to buildings from real mission events | Waits for realism stack #559-#570 |
| 10 | Mission dashboard extensions (rates, actual vs estimated by department) in the Missions panel | After 4 has real data |
| 11 | Model-backed IntentProvider with usage tracking | Optional; the seam exists, rules stay the fallback |

## 6. Security and execution boundaries

- **Nothing in the browser executes work.** The conversation only drafts. Send, approve, start, pause,
  resume, cancel and accept are buttons Khaneil presses; the missions engine re-checks each one.
- **Autonomy is a ceiling set only by Khaneil's click** (`setAutonomy`, logged locally). Levels:
  1 Advisory (answers only), 2 Planning (drafts, dry runs), 3 Supervised execution (default: live
  missions, each waits for approval; engine level 2), 4 Delegated autonomy (engine level 3 after approval).
  `sendDraft` re-reads the level from settings, never from the draft.
- **The site enforces the same ceiling (Dec 10).** The level control also saves to the site
  (`POST /api/ops/autonomy`, behind Access, logged in D1 `autonomy_ceiling_log`), and the hosted page
  shows the site's copy once it loads. The missions engine checks it on create, on every pass of a live
  mission (lowering it pauses the mission with `autonomy.ceiling`) and on resume, so it holds whichever
  client sends work. With no saved value the site uses the defaults below. If it can't be read, no live
  mission work runs (dry runs still may). It is clamped to the engine's caps, so it can only lower them.
- **Limits:** live budget ceiling (default $3, never above the engine's $10), steps per plan (default 10,
  never above 16), deadline window (default 14 days), plus the engine's own: 3 open missions, $2 per task,
  3 attempts, 900 s lease, delegation depth 2.
- **Always held for Khaneil:** financial transactions, purchases, contacting customers, publishing,
  production deploys, merges, new agents, permission and credential changes, destructive database work
  (`SENSITIVE_ACTIONS`). They are never planned, whatever the autonomy.
- **Emergency stop** blocks sending in the palette and every dispatch in the engine.
- **Untrusted data:** web pages, n8n output and agent reports are screened by the engine
  (`screenUntrusted`); suspicious records are flagged and kept out of knowledge, and the result check
  refuses to validate while any are flagged. A model provider's intent is validated and can't remove
  sensitive actions.
- **Credentials** stay as they are: Pages secrets for n8n keys, one-time nonces per attempt (only hashes
  stored), no secret ever reaches the browser.
- **Honest gaps:** personal requests without a department get a gap and a proposal, never a business plan
  dressed up as one; steps with no published n8n step are labelled "Not live yet".

## 7. Acceptance criteria for the first working mission

From the hosted Atlas web page, with autonomy at Supervised execution:

1. ⌘⇧K, Research mode, type: *Research the market and competitors for a reporting tool for small
   agencies, under $1.50.*
2. Atlas shows a live plan: 4 steps, Leila Haddad on market research and competitor analysis marked
   "Live in n8n", estimated $1.10, budget $1.50, no gaps, Send enabled.
3. Send creates `ATLAS-00N` waiting for approval; the palette shows "Approve the mission (live, up to $1.50)".
4. Approve, then Start. Within a few minutes both research steps show an n8n run number.
5. The mission reaches "Ready for your review"; the result panel says **Result validated** with all six
   checks passing, spend at or under $1.50 (about $0.28 expected), and each deliverable lists web sources.
6. The n8n executions appear under the orchestrator in n8n in production mode; Accept closes the mission.

Proven in code before that run: `server/missions/missionControl.e2e.test.ts` runs steps 1 to 5 against
the real engine on PostgreSQL with a stand-in orchestrator returning reports shaped like n8n execution
1203; `visual/mission-control.web.ts` drives the same flow in the browser.

## Rollback

Revert the pull request. Conversations and autonomy settings live in this device's storage
(`atlas:mission-control`, `atlas:mission-control-autonomy`) and are ignored once the code is gone. No
migration, no n8n change, no new secret.
