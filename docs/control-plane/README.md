# ATLAS-CTRL-001 · Atlas as its own control plane

Phase 0: discovery and plan (Khaneil's directive, 2026-12-30). Nothing in this file is built yet. It
records what Atlas can already do from its own screens, what is missing, how the missing parts reuse
what exists, and the smallest first slice. Live facts were read on 2026-12-30 at about 08:15 UTC from
`main` at `92c269d`, the production Postgres (`atlas` schema), the site's D1 database and GitHub.

The rule for every phase: Atlas extends the source of truth that already holds a fact (CLAUDE.md,
"Architecture"). No second registry, store, client or list.

## 1. Where things live today

| Fact | Source of truth | Who reads it |
|---|---|---|
| Providers, model ids per slot, prices, provider budgets, enable variables | `src/intelligence/providers.ts` (`PROVIDERS`, `PROVIDER_MODELS`, `PROVIDER_BUDGETS`) | gateway, routing, resources, Intel → API |
| Which agents may use which paid provider, in what order, monthly share, runs a day | `providers.ts` `AGENT_INTELLIGENCE` | `server/intelligence/gateway.ts` `reserve` |
| Which agents may use Gemini, slots, highest data class, requests a day, answer shapes | `providers.ts` `GEMINI_PILOT` | `server/intelligence/gemini.ts` |
| Free Gemini models | `providers.ts` `GEMINI_FREE_MODELS` (checked 2026-12-18) | `gemini.ts` `isFreeModel` |
| Capabilities and grants | `src/intelligence/capabilities.ts` `AGENT_GRANTS` (changed only on purpose) | every authorize call |
| Routing (tier 0 no AI, tier 1, tier 2) | `src/intelligence/routing.ts` `routeModel` | gateway |
| Resource states (unavailable → verified) | `src/intelligence/resources.ts` + live facts | Intel → Intelligence |
| Provider kill switch per provider | D1 `provider_control` (+ `_log`), `/api/ops/providers` | gateway, Intel → API |
| Emergency stop, autonomy ceiling | D1 `ops_control`, `autonomy_ceiling` (`server/opsControl.ts`) | n8n bridge, gateway, missions |
| Model calls, actual provider and model, cost | D1 `intelligence_log` | Intel, Cloud, receipts |
| Cloud jobs and worker | Postgres `atlas.runtime_jobs`, `runtime_workers`, `runtime_heartbeats` | Intel → Cloud (`src/views/cloud/CloudView.tsx`, `src/infra/cloudWorker.ts`) |
| Agent schedule and monthly cap (GitHub agents) | workflow `cron:` and policy JSON; changed by a one-line PR from Manage agents (`src-tauri/src/actions/agent_config.rs`, Touch ID) | Agents → Manage |
| Studio (sidebar, presentation) | device `localStorage` `atlas:studio`, revisions, conflict check (`src/studio/`) | this device only |

## 2. Capability matrix (what Khaneil can do from Atlas today)

States: **Executable** (a button does it, with checks), **Configurable** (a saved setting changes
behavior without code), **Read-only** (shown, not changeable), **Restricted** (exists but held behind an
approval or switched off on purpose), **Missing**.

| Area | Operation | State | Evidence |
|---|---|---|---|
| Agent AI | See an agent's provider list, shares, runs a day | Read-only | Intel → API / Intelligence read `AGENT_INTELLIGENCE`, `GEMINI_PILOT` |
| Agent AI | Change an agent's provider or model | **Missing** | model comes from `PROVIDER_MODELS[provider][slot]` (`gemini.ts` line 487, `gateway.ts` `routeModel`); a change is a code edit, PR, merge and release |
| Agent AI | Choose a policy (free only, balanced, performance, manual) | **Missing** | no policy field anywhere; `frontier` boolean is the only knob, in code |
| Agent AI | No-AI option | Configurable in code only | routing tier 0 for deterministic task types; model-free work kinds (`operations.cloud_review`) |
| Agent AI | Switch a whole provider off or on | Executable | `/api/ops/providers` POST, logged in `provider_control_log`; table empty today (all default on) |
| Agent AI | See the model that actually answered | Read-only | `intelligence_log.model` is the provider-reported model (`report`); 70 live Gemini Flash-Lite calls done, last 2026-12-27 |
| Agent AI | Fallback provider | Configurable in code only | gateway walks `AGENT_INTELLIGENCE[agent].providers` in order, never past it; Gemini has no fallback |
| Spend | Provider stops, per-agent shares, call caps | Read-only (code) | `PROVIDER_BUDGETS`, `CALL_CAP_USD`; Atlas stop Anthropic $2.50, OpenAI $4, Gemini $0 |
| Spend | GitHub agent monthly cap | Executable (by PR) | Manage agents, cap ≤ $5 hard max, Touch ID, one-line PR |
| Schedules | GitHub agent schedule | Executable (by PR) | Manage agents, cron checks, 15 min floor, 240 min for paid |
| Schedules | Mission schedules | Executable | migration 0024, Mission Control |
| Cloud | Worker health, vitals, jobs, agents that run there | Read-only | Intel → Cloud; worker `atlas-cloud-runtime-01` on `92c269d`, heartbeat 08:14:58 UTC |
| Cloud | Rebuild the worker | Executable (from GitHub, by Claude or Khaneil) | `.github/workflows/oracle-rebuild.yml`, plan guard |
| Cloud | Retry a failed task | Executable (mission level) | `missions/<id>/tasks/<task>/retry`, Touch ID on Mac |
| Cloud | Cancel or pause one queued job | **Missing** | only whole-mission pause/cancel; `runtime_jobs.state` has `cancelled` but no route sets it per job |
| Cloud | Diagnostic or config test with no AI call | **Missing** | nothing resolves "what would this job use" without running it |
| Cloud | Logs of a job | Partial (read-only) | error text, waited, ran, memory; no step log |
| Cloud | Effective provider and config revision per job | **Missing** | jobs carry no config snapshot; only `intelligence_log` rows by run id |
| Missions | Create, start, pause, resume, cancel, accept, close partial | Executable | `app_action_path` in `src-tauri/src/live.rs`, Touch ID |
| Missions | Approve decisions and deliverables | Executable | `approvals/<id>/decision`, Needs you list |
| Missions | Create objectives in Compass, activate | Executable | `strategy/objectives`, `objectives/<code>/activate` (#842) |
| Missions | Set AI resources per mission | **Missing** | missions inherit agent policy only |
| Missions | Expected cost before start | Partial | approval card "How it will run" shows budget; no per-provider estimate |
| Business | Listing drafts (Etsy) | Restricted | dry-run PRs #854-#857 open; publishing needs Khaneil |
| Workflows | Start an allow-listed n8n workflow | Executable | `src/n8n/startClient.ts` → `server/n8nStart.ts`, Review run + Confirm, idempotency key |
| Workflows | Test with synthetic data | **Missing** in Atlas | n8n has `test_workflow` with pin data; Atlas has no route |
| Workflows | Inspect dependencies, failures, results | Read-only | Automations Board/Live/Flows, Workflow Intelligence |
| Workflows | Publish, unpublish, edit | Restricted (by design) | done in n8n by Khaneil; Atlas lists drift as "Not in Atlas yet" |
| Governance | Emergency stop, autonomy ceiling | Executable | `ops/control`, `ops/autonomy`, logged |
| Governance | Revisioned config with rollback | **Missing** for runtime config | exists only for device Studio (`src/studio/store.ts`) and as git history for PR-based changes |

### Live findings on 2026-12-30

- **The "database didn't answer" failures are not a database outage.** 10 of the 24 failed cloud jobs
  read "The database didn't answer within 8 / 110 seconds". They were the crew's model call waiting on
  Gemini, labeled as the database (traced by thread 40, fixed in #827 and #830; `server/runtime/api.ts`
  now names the model wait). All 24 failures are from 2026-12-22 to 2026-12-24, before their fixes went
  live. No job has run since 2026-12-24 11:42 UTC, so there is nothing to retry and no retry was made.
- **10 Gemini reservations are still open** (`intelligence_log` state `reserved`, Flash, 2026-12-24 11:43
  UTC). They are the calls of the jobs cut off that day. They cost $0 and the daily count has reset, but
  they show as unfinished. Phase 3 closes stale reservations as expired.
- **The provider switch table is empty**: every provider is "not switched off", and only the Pages
  variables decide which are configured.
- **The worker is current**: `atlas-runtime-worker/1+92c269d7e048.20261228T1149Z`, running.

## 3. Proposed architecture

### 3.1 One owner-controlled runtime config, layered on the code policy

Code keeps the ceiling. The new record can only choose **inside** it.

```
code policy (providers.ts, capabilities.ts, caps)   ← the ceiling; changed only by PR
   └─ organization default        (D1 agent_config, scope "org")
        └─ agent preference       (D1 agent_config, scope "agent:<id>")
             └─ mission override  (Phase 4, scope "mission:<id>")
                  └─ always subordinate to: data class, spend stops, grants, provider switch, emergency stop
```

Precedence: the most specific saved layer wins for each field it sets; anything it leaves out comes
from the layer above. Whatever the layers say, a choice the code policy does not allow is refused at
save time **and** again at run time, so a stale or tampered row can never widen anything.

Record (D1, beside `provider_control`; same database, same Access boundary):

```
agent_config      (scope TEXT PK, revision INT, config TEXT json, at, by, reason)
agent_config_log  (id, scope, revision, before TEXT, after TEXT, at, by, reason, kind 'set'|'rollback')
```

`config` fields (all optional): `policy` (`no_ai` · `free_only` · `balanced` · `performance` ·
`manual`), `manual` (`{provider, model}`), `fallback` (one provider from the agent's list, or none),
`timeoutSec`, `retries` (0 or 1). Monthly shares and caps stay in code in Phase 1 (lowering only, later).

Policy resolution (pure function in `src/intelligence/agentConfig.ts`, used by site, Mac app and tests):

| Policy | Resolves to |
|---|---|
| `no_ai` | tier 0; the job runs only if its work kind is model-free, else it is refused with a reason |
| `free_only` | Gemini free models only (`GEMINI_FREE_MODELS` ∩ the agent's `GEMINI_PILOT` slots); never a paid provider, even as fallback |
| `balanced` | today's behavior: provider order from `AGENT_INTELLIGENCE`, routing tiers, frontier off. Work the code routes to the free tier (`GEMINI_PILOT`) keeps its default free model (ATLAS-022) |
| `performance` | same list, frontier slot allowed only if the code policy has `frontier: true` |
| `manual` | exactly one `{provider, model}`; must be in the agent's providers and the provider's model list |

Fallback never crosses from free to paid unless the saved `fallback` names that provider and the code
list allows it. An exhausted quota or missing credential stops the call with a reason; it never
silently moves to a paid provider.

### 3.2 Write path (one route, owner only)

- Web: `GET/POST /api/ops/agent-config` behind Cloudflare Access, same-site check, like
  `/api/ops/providers`.
- Mac: `agents/<id>/config` added to `app_read_path` and `app_action_path` in `src-tauri/src/live.rs`,
  Touch ID on save, like the mission actions. The Mac app is the main client (Khaneil, 2026-12-22).
- `POST {scope, expectedRevision, action: "validate" | "save" | "rollback", config | toRevision, reason}`.
  `validate` saves nothing and returns the before/after diff, the effective resolution and any refusal.
  `save` and `rollback` fail with 409 if `expectedRevision` is not the current one (optimistic
  concurrency). Rollback writes a **new** revision equal to the old config, so history only grows.
- The response never holds a key: it says "configured" or "not configured" per provider, as now.

### 3.3 Runtime acknowledgment and evidence

- When a job is enqueued (`server/runtime/queue.ts enqueue`), the site stamps the job envelope with
  `config: {scope, revision}`. A running job keeps the revision it started with (immutable snapshot);
  a change applies to the next job, and the drawer says so.
- `intelligence_log` gains `config_rev` (nullable, `ALTER TABLE` in the gateway's `ensure`). Every
  reserve writes the revision it resolved and the model it chose; `report` already records the model
  the provider says answered. "Verified" in the drawer means: a call after the save has `config_rev` =
  the saved revision **and** a provider-reported model that matches.

### 3.4 Action lifecycle (shared pattern)

Draft → Validate (server) → Preview changes (before/after) → Authorize (Touch ID / Access) → Execute →
Verify (read back the record and, for runtime config, the next call's evidence) → Audit (log row).
The drawer shows four labels side by side: **Requested**, **Saved (rev N)**, **Effective now**,
**Verified by** (the job or call id). A 200 answer alone never shows as success.

## 4. Phase 1 — smallest meaningful slice

One cloud agent: **Andre Thompson (`benjaire-ops-monitor`)**, Gemini free tier only, because his calls
cost $0, his jobs already run on the Oracle worker, and his evidence already lands in `intelligence_log`.

1. `src/intelligence/agentConfig.ts`: types, validator, `resolveAgentModel(policy, config, slot)`,
   tests (invalid provider, paid model under free-only, model not free, slot not allowed, manual outside
   list, unknown agent, grant still required).
2. D1 `agent_config` + `_log`, `server/intelligence/agentConfig.ts` GET/POST with validate, save,
   rollback, 409 on stale revision; route `functions/api/ops/agent-config.ts`.
3. `gemini.ts` reads the effective model for the agent instead of the fixed slot model (still checked by
   `isFreeModel` and Google's model lookup); `intelligence_log.config_rev`.
4. Test without AI: `validate` returns what the next Andre job would use (model, data class, requests
   left today), no Gemini call.
5. Mac: `live.rs` read + action paths with Touch ID (Rust: `cargo test`, macOS CI by hand).
6. UI: Configure on Andre's row in Intel → Cloud → Agents that run here, design picked by Khaneil.

Choices Khaneil can make in the slice: Andre's light and advanced model from the four free models, or
No AI (cloud review only). Nothing paid can be chosen for Andre: his code policy has no paid provider.

Acceptance (from the directive): inspect Andre's real config; choices match `GEMINI_PILOT` and
`GEMINI_FREE_MODELS`; a saved change survives restart (it is in D1); the next Andre crew job ($0, Gemini
free tier, needs Khaneil's start) resolves it; `intelligence_log` shows the revision and the model Google reports; invalid and stale saves
are refused by the server (tests); rollback restores the previous config as a new revision; $0 spent.

Steps for a routine model change: today 7 (edit `providers.ts`, open PR, wait for CI, ask to merge,
release ships, Pages deploys, run a job to check), about 30 to 60 minutes and a coding assistant. After
the slice: 4 (Configure, pick, Review changes, Confirm with Touch ID), under a minute, no build.

## 5. Backlog (each a small draft PR)

| # | Phase | Item | Approval needed |
|---|---|---|---|
| C-1 | 1 | Resolver + validator + tests (no route, no screen) | no |
| C-2 | 1 | `agent_config` tables + owner route (validate/save/rollback, 409) | **yes: new write route** |
| C-3 | 1 | Gemini path reads the effective model; `config_rev` in the log | yes (changes runtime model choice) |
| C-4 | 1 | Configure drawer on Intel → Cloud (Andre) | design pick |
| C-5 | 1 | Mac `live.rs` paths, Touch ID | **yes: Rust allow-list** |
| C-6 | 2 | Job envelope config snapshot; "Effective" and "Verified by" in drawer; history list + rollback button | yes |
| C-7 | 2 | Gateway (Anthropic/OpenAI) agents read the same config; fallback field | **yes: paid path** |
| C-8 | 3 | Close stale reservations as expired; job step log; per-job cancel of queued work | yes: new write |
| C-9 | 3 | "Run diagnostic" = CLOUD-001 model-free review on demand | yes |
| C-10 | 4 | Mission-level override in Mission Control approval card; cost estimate per provider | yes |
| C-11 | 4 | Benjaire / Aire District: drawer on listing-draft missions (after #854-#857) | yes |
| C-12 | 5 | n8n: test with pinned synthetic data for allow-listed workflows; dependency view | **yes: new n8n write** |
| C-13 | 5 | Schedule changes through the existing Manage agents PR path | no new route |
| C-14 | 6 | Security review, usability pass (step counts), production-readiness check | no |

Agents, Automations, Mission Control and Business reuse the same drawer and lifecycle component; no new
dashboard.

## 6. Risks

- **Gateway fallback today is automatic down the agent's list.** Fine while the lists are short and
  reviewed in code, but C-7 must make the saved fallback the only one used.
- **Google can change the free models.** The resolver keeps `isFreeModel` and Google's model lookup at
  run time, so a saved model that stops being free is refused, not billed.
- **Two clients, one record.** Mac and web both write D1 through the site; the 409 check covers races.
- **Mac Rust change** needs the macOS build run by hand before merge (CLAUDE.md).
- **Overlap**: thread 38's Agent Spec (#846) may later own per-agent fields; C-1 keeps the config shape
  small so the spec can point at it rather than copy it.
