# CrewAI intelligence runtime (ATLAS-INTEL-001)

Khaneil, 2026-12-19, "Hybrid Agent Intelligence & Autonomous Execution Runtime". CrewAI is added as a
**task executor** inside the cloud runtime Atlas already has. Atlas stays the control plane (agents,
missions, grants, budgets, approvals, records), n8n stays the workflow and integration layer, and no
agent, registry, queue, memory store or gateway is added. Code: `ops/crew-runtime/`.

## Status

| Stage | State |
|---|---|
| A. Baseline | Done: ATLAS-AUDIT-001 Stage 1 (Dec 19, main `dd98efe`), see project files `audit-001/` |
| B. Isolated runtime | **Built and tested here.** CrewAI 1.15.54, 34 Python tests, shadow run passes. Images `ops/crew-runtime/Dockerfile` (shadow) and `ops/oracle-runtime/worker/Dockerfile.crew` (worker + crew) written, not built yet (no Docker daemon in the build container) |
| C. Shadow execution | **Shadow run passed** with scripted answers: six specialists, 6 calls, $0, 1.0 s, 136 MB peak, all checks passed (Dec 19, second build). Scripted answers prove the runtime, not research quality |
| D. Leila pilot (real model) | **Code built** (grant approved by Khaneil's card 2026-12-19, site `infer` route, worker job, template PRODUCT-INTEL-001). Waits on merge, two switches and the Oracle VM (section 9). No live call yet |
| D2. Andre + Connor crew (OPS-CREW-001) | **Code built** (section 11): Connor's grant and the counts-only data class approved by Khaneil's card 2026-12-19. Shadow run passes. No live call yet |
| E-G. Canary, departments, certification | Not started. Need D's evidence first |

Nothing runs in production until three things are true: `ATLAS_CREW_RUNTIME=on` as a Pages variable on
the site (else the `infer` route answers 503 and the context says `flags.crew_runtime: false`),
`ATLAS_CREW_RUNTIME=on` in the VM's `/etc/atlas/runtime.conf` (passed into the container by
`fetch-secrets.sh`, default `off`), and the worker built from `Dockerfile.crew`
(`ATLAS_WORKER_DOCKERFILE`). No n8n workflow changed.

### Claude first, Gemini as backup (Khaneil's card 2026-12-30)

Gemini's free daily quota (20 requests on gemini-3.8-flash) stopped ATLAS-019 on Dec 30, so Khaneil chose
"Crews: Claude first, Gemini backup". Every crew call (`/api/hooks/runtime/infer`, `server/runtime/crew.ts`
`CREW_ROUTE`) now asks Claude Haiku first through `server/intelligence/claudeInfer.ts`: the same request, the same
data rules (public pages, search results, Atlas-computed counts; anything that looks personal or secret is
refused) and the same answer checks (JSON shape, cited block ids). Claude goes through the gateway: grant
`intelligence.reason`, provider switch, emergency stop, the agent's monthly Claude share (Leila $0.50, Andre $0.40,
Connor $0.10; Atlas stop $3.50), and the $0.02 call cap. Each crew call is its own gateway run (`<run>.c<call>`).
Only if Claude refuses or fails does Gemini's free tier answer, as before; the free-quota hold before call 1 applies
only when the site has no Claude key. A saved "No AI" or "Free only" setting (Intel > Cloud > Configure) keeps
Claude out. The worker reports the Claude cost in `usage.cost_usd`, counted by the guard's $1.50 run ceiling.

## 1. What existed before (Phase 0 findings)

Checked in the repository on 2026-12-19, with the live facts from ATLAS-AUDIT-001 Stage 1 the same day.

- **No CrewAI or other agent framework in Atlas.** The only CrewAI code is the retired commerce pipeline
  repository (`multi-agent-commerce-pipeline`, catalog `multi-agent-commerce-pipeline.yaml`).
- **Reusable infrastructure, all on `main`:**
  - Mission engine (`server/missions/engine.ts`): missions, tasks, leases, attempts, idempotency keys,
    nonces, correlation ids, approvals, emergency stop. This already *is* submit, status, cancel and
    approve: CrewAI needs no second set.
  - Cloud runtime pull queue (`server/runtime/`, migration 0023, `ops/oracle-runtime/worker/`): a worker
    claims jobs over outbound HTTPS with `ATLAS_RUNTIME_TOKEN`, reports back as mission messages, files
    reports in the Output Library. **0023 is not applied and the Oracle VM isn't running** (audit).
  - Intelligence gateway (`server/intelligence/`): grants, data class, quotas, provider switches,
    budgets, audit log; Gemini free tier runs **site-side** (`/infer`), so callers never hold a key.
  - Professional profiles (`src/organization/brief.ts` + `staff.ts` + `professions.ts`): role, method,
    knowledge, judgment checks, decides, escalates, limits, approvals, objectives, autonomy for every
    canonical agent. These *are* the "intelligence profiles" of Phase 2; the runtime reads them.
  - Grants (`src/intelligence/capabilities.ts`), skills registry (`skills/`, `catalog/skills/`),
    certification (`src/certification`, EVAL-001), observability (Langfuse over OTLP, OBS-001),
    Context Bridge (`src/contextBridge`), memory with review (`server/memory`).
- **Leila (benjaire-product-lab)**: first-class n8n Agent `ruOvE7nfE713WDUL` (Sonnet 5.5, reasoning high,
  web search, five skills, monthly task, Gmail and Notion tools), $3 a month and $1.50 a session,
  autonomy 1. Last verified run: scheduled session 2026-12-01 (597k prompt tokens). Her live mission work
  goes through the published Organizational Mission Orchestrator `rCZxvlIzXlXCSr1c`.
- **Model money**: the Anthropic key Leila's n8n Agent uses expires 2026-12-28; the gateway's own Claude
  stop is $2.50 a month. Gemini free tier is live (health check passed Dec 18) for three pilot agents.

## 2. Historical recovery (multi-agent-commerce-pipeline at 230605f)

Source: project files `crewai-commerce-structure/` (PDF + verbatim prompts). No run outputs survive.

| Pattern in the old crew | Kept as |
|---|---|
| Six sequential specialists (Niche Scout, Market Analyst, Brand Strategist, Visual Director, Copy/SEO, Launch Planner) | **Six CrewAI Agents and six Tasks** with the original roles, goals and task steps (section 13), `Process.sequential`, under **one** Atlas identity (Leila). The specialists are internal to her crew: no catalog entry, no grants, no desk, so none is an Atlas employee |
| Selective `context=` between tasks | The original lists, unchanged: analyst reads scout; strategist reads scout + analyst; visual and copy read analyst + strategist; launch planner reads analyst, strategist, visual and copy |
| Structured expected outputs | JSON shapes per task, checked by code (`validate.py`), never repaired by a model |
| `max_rpm 8`, bounded iterations | `max_rpm 5` (Gemini free default; the guard now waits out the minute like CrewAI did, instead of failing), `max_iter` the original value capped at 3, 6 calls a job, 7 minute wall time |
| $5-$35 price band, 7-day freshness, 5 a week, 24 h cooldown, 3 strikes + PAUSE file | `policy.CommerceParams`, configurable per mission. Freshness is checked on evidence. Cooldown, cap and strikes stay with the mission engine and n8n (they own scheduling) |
| Serper web search | Plain-code fetch of the mission's listed https pages on allowed sites, before the crew starts. Cheaper and the model can't browse |
| Claude Haiku via LiteLLM with a key on the VPS | No key anywhere in the runtime: every call goes through Atlas |
| Approval before Stripe draft / publish | Every publish, charge, pay or send step must say `needs_approval`; the runtime has no tool that can do any of them |

## 3. Architecture decision (ADR)

**Decision.** Run CrewAI as one Python job kind, `research.product_intelligence`, on the existing Oracle
pull worker. Build each agent from the professional profile Atlas sends with the job. Route every model
call through a new runtime route on the Atlas site that applies the gateway's own checks. Start with
Leila on the Gemini free tier.

**Why.** Every control the brief asks for (identity, missions, idempotency, approvals, emergency stop,
budgets, grants, Output Library, observability) already exists in Atlas. A separate CrewAI service with
its own queue, keys or agent list would duplicate them and be a second place to keep in sync.

**Rejected.**
- *CrewAI service with its own HTTP API called by n8n*: a second queue, an inbound port on Oracle, and a
  second retry owner. The pull worker has no inbound port.
- *Give CrewAI a provider key (LiteLLM)*: spend and data checks would then depend on worker code alone.
- *Hierarchical crews / CrewAI Flows now*: one agent with three sequential tasks and one conditional
  task does the pilot. Flows add state that the mission engine already keeps. Revisit for multi-agent
  missions in Stage F.
- *CrewAI memory (LanceDB/Qdrant)*: off. Atlas memory with Khaneil's review is the only store.

```mermaid
flowchart LR
  A[Atlas mission engine<br/>missions, tasks, approvals, stop] -->|routine work| N[n8n Cloud<br/>triggers, integrations, delivery]
  A -->|research.product_intelligence| Q[(runtime_jobs queue<br/>0023)]
  W[Oracle worker<br/>no inbound port] -->|claim / context / report<br/>ATLAS_RUNTIME_TOKEN| Q
  W --> C[CrewAI job<br/>Leila, 3 tasks, code checks]
  C -->|every model call| I[/api/hooks/runtime/infer<br/>gateway checks, site holds key/]
  I --> G[Gemini free tier]
  C -->|report + execution record| A
  A --> L[Output Library] & O[Langfuse trace] & B[Context Bridge]
  N -->|start mission, approvals, notify| A
```

## 4. Agent capability matrix (canonical 18)

Source: `staffIndex.data.ts`, `staff.ts`, `capabilities.ts`, `providers.ts` on 2026-12-19; maturity and
last verified execution from ATLAS-AUDIT-001 (Register.xlsx). Model access = granted, not proven: the
audit verified model use for 7 agents. CrewAI integrated: **none** (verified).

| Agent | Function | Aut. | Model grants | Memory | Delegates | Audit maturity | CrewAI path |
|---|---|---|---|---|---|---|---|
| Leila Haddad, Product Innovation Lead | Commercial | 1 | light, advanced, web search | yes | no | L3 | **Pilot (Stage D)** |
| Nadia Ferreira, Market & Growth Analyst | Commercial | 0 | advanced, gateway full | yes | no | L1 | Wave 1: research task in Leila's missions |
| Andre Thompson, Business Performance Analyst | Business Ops | 1 | advanced, Gemini free | yes | no | L3 | Wave 1: financial feasibility task |
| Claire Dubois, Client Relations Specialist | Commercial | 1 | light, advanced, web search | yes | no | L3 | Wave 2: customer requirements, read-only |
| Eleanor Park, Knowledge Engineer | Intelligence & Research | 0 | gateway review, Gemini free | yes | no | L2 | Wave 2: evidence and knowledge synthesis |
| Grace Mwangi, Personal & Career Strategist | Founder office | 1 | gateway review, Gemini free | yes | no | L2 | Wave 2: career research (public job posts only) |
| Elijah Brooks, Professional Development Specialist | Founder office | 1 | advanced, gateway full | yes | no | L1 | Wave 2: skills gap analysis |
| Priya Raman, Reliability & Security Director | Risk & Security | 1 | advanced | yes | no | L1 | Wave 3: incident investigation, read-only |
| Connor Walsh, Cybersecurity Specialist | Risk & Security | 0 | advanced | yes | no | L1 | Wave 3: alert correlation, read-only |
| Daniel Okafor, Engineering Director | AI Engineering | 1 | advanced, reason, validate | yes | no | L1 | Wave 3: release readiness review |
| Samuel Asante, Repository Intelligence | AI Engineering | 1 | none | yes | no | L0 (idle) | Wave 3, after a model grant is approved |
| Margaret Lindqvist, Engineering Quality Reviewer | Risk & Security | 1 | none | no | no | L0 (idle) | Wave 3, after a model grant is approved |
| Yusuf Demir, Chief of Staff | Executive | 1 | none | yes | **yes** | L3 | None: coordination stays in the mission engine |
| Jordan Reyes, Professional Brand Manager | Founder office | 3 | n8n Agent | no | no | L2 | None: stays a first-class n8n Agent |
| Nina Petrova, Personal Website Engineer | Founder office | 2 | GitHub/Claude Code | no | no | L1 | None: code work stays in GitHub |
| Sofia Mendes, Business Operations Director | Business Ops | 1 | none | no | no | L1 | None: deterministic commerce stays in n8n |
| Mateo Rossi, Commerce Specialist | Commercial | 1 | none | no | no | L1 | None: deterministic orders stay in n8n |
| Marcus Reid, Financial Intelligence Analyst | Founder office | 0 | advanced | yes | no | L3 | None: money stays out of agent runtimes |

Every wave needs: Leila certified first, the agent's own exam in EVAL-001, its grants unchanged unless
Khaneil approves, and a comparison against its current n8n path on the same mission.

## 5. Runtime (`ops/crew-runtime/`)

| Module | Does |
|---|---|
| `policy.py` | Defaults and hard ceilings (5 calls, 9 min, $1.50 = Leila's session budget). Atlas can lower, never raise. Autonomy 0-4 tool table; publish, pay, send, delete, deploy, shell, file and grant tools are refused before start |
| `guard.py` | Trusted limits outside the model: calls, spend (before and after each call), rate, wall time, cancellation |
| `evidence.py` | Fetches the mission's https pages on allowed sites, refuses pages with personal data or keys (not masked; the one exception is an email address at the page's own site, such as contact@benjaire.com, which is blanked out, Khaneil 2026-12-30), fences text as `<untrusted_source>`, flags instruction-like text, records id, time and SHA-256 |
| `validate.py` | Code checks per task: shape, every claim cites a source the job read, no unverified trademark/domain/volume/revenue claims, price band, Etsy limits (13 tags of 20 chars, 140-char title; Etsy Help checked 2026-12-19), approval on every publish/pay/send step, no invented backstory |
| `profiles.py` | CrewAI role, goal and backstory from Atlas's professional profile. No profile or no profession = no agent |
| `llm.py` | The only LLM CrewAI sees. Asks the guard, then the transport. No provider key, no LiteLLM |
| `transport.py` | `GatewayTransport` (Atlas route, below) and `ScriptedTransport` (shadow, marked simulated) |
| `crews/product_intelligence.py` + `crews/leila_specialists.json` | Leila's six specialists (the JSON is read by the worker and the site); tasks 3-6 are conditional on the market analysis not being a no-go |
| `runner.py` | One job end to end: switch and flag gates, idempotency, evidence, crew, checks, report, execution record |

CrewAI's own telemetry and tracing are switched off by environment before import. Python 3.10-3.13.
Measured on 2026-12-19: 569 MB installed, about 230 MB resident after import, 135 MB peak for the shadow job.

## 6. n8n and Atlas contract

Operations the brief asks for, mapped to what already exists:

| Operation | Where | New? |
|---|---|---|
| Submit mission | Mission Control / Task Center, or n8n Atlas Start webhook (signed), then the mission engine | No |
| Status | Mission and task state in the engine (`/api/missions`), runtime status in the runtime API | No |
| Cancel | Mission cancel and the emergency stop. The worker sees `stop` on every claim and heartbeat; the guard checks it before every model call | No |
| Validated result | Worker `report` becomes a completion or failure mission message; the report goes to the Output Library | No |
| Approval decision | Mission approvals (cards / Mission Control), as today | No |
| Runtime health | Worker heartbeat (`/api/hooks/runtime/heartbeat`) | No |
| Model call for a crew job | `POST /api/hooks/runtime/infer` (`server/runtime/crew.ts`) | **Yes (built)** |

`/api/hooks/runtime/infer`. Worker key only. Body `{worker_id, job_id, call, task_key, sources, prior,
live}`: **data only, no prompt text**. The site finds the worker's held claim on `job_id` (otherwise 409),
takes the agent and mission from the claim (never from the body), fixes each task's instructions, call
number, slot and answer shape (`crew_market_research`, `crew_product_brief`, `crew_launch_kit` in
`geminiSchemas.ts`), accepts sources only as `{url, text}` on the allowed https sites, labels earlier
crew answers as `https://atlas.local/crew/<job>/<task>` data, and calls the existing `infer()` with
`runId = job's idempotency key`. Answers: `{state: "answered", answer, model, usage, log_id}`, or
`deferred` / `denied` / `refused` with a reason. The gateway's context ids C1.. are mapped back to the
runtime's E1.. ids by the worker (`transport.c_to_e`). The context route gives a crew job Leila's
profile, fixed limits, allowed sites and the mission's sources; the report route records the job's
`model_calls`. Worker side: `ops/oracle-runtime/worker/jobs/product-intelligence.mjs` runs
`python -m atlas_crew.runner --worker` with only the runtime's own variables, SIGTERM 20 s before the
job's time runs out.

Every execution carries the engine's `correlation_id`, `mission_id`, `agent_id` and `idempotency_key`.
**Retry ownership:** n8n retries only its own call into Atlas (deduplicated by the engine's keys); the
engine owns task retries; the runtime queue is unique on the idempotency key; `infer()` is idempotent on
`(runId, call)`; the runtime itself never retries a model call or a refused job. So an n8n retry can't
start a second crew run or a second paid call. Leila's n8n Agent and the orchestrator path stay as they
are and remain the fallback.

## 7. Security and threat model

| Threat | Control (outside the model) |
|---|---|
| Prompt injection in a web page | Pages fenced and flagged; the crew has **no tools**, so injected text can't act; code checks reject uncited claims |
| Runaway loops or spend | Guard limits per job; gateway quotas and budgets per agent and provider; Gemini free tier only, never falls back to paid |
| Duplicate execution | Idempotency key at engine, queue, runtime and gateway |
| Data leaving | Only `{public, https, text}` context; personal data and keys stop the call; no memory goes to Gemini (no public class yet) |
| Unauthorized actions | No write tools exist; forbidden tool names refused; approvals stay in Atlas and n8n |
| Key theft on the VM | The worker holds one key that opens `/api/hooks/runtime/*` only; no model or gateway key on the VM |
| Personal devices | The runtime runs only on Oracle; nothing reaches Khaneil's Macs |
| Kill switches | Global: emergency stop. Provider: Gemini switch. Runtime: `ATLAS_CREW_RUNTIME` on the VM. Agent and mission: `flags.crew_runtime` from Atlas |

## 8. Cost and resources

Shadow: $0, no model. Pilot on Gemini free tier: $0 (6 calls a run, 2 on a no-go; Leila's quota is 12 a day, one run plus a retry).
Oracle: Always Free E2.1.Micro (1 GB, container capped at 640 MB): the crew's 135-230 MB fits one job at
a time. No recurring cost is added. Leila's $3 a month n8n budget is unchanged.

## 9. What waits on Khaneil

1. ~~Grant~~ **Done** (Khaneil's card 2026-12-19 08:04Z): `intelligence.gemini_free` for Leila and a
   `GEMINI_PILOT` entry (public data only, 6 requests a day, schemas `crew_*`).
2. ~~Build~~ **Done** on PR #775: `infer` route, answer shapes, `research.product_intelligence` adapter,
   PRODUCT-INTEL-001 template, worker job and crew image.
3. **Merge** PR #775 (release thread, on Khaneil's "merge").
4. **Infrastructure** (Oracle thread): Oracle VM applied and running, migration 0023 applied,
   `ATLAS_RUNTIME_TOKEN` set.
5. **Switches**: Pages variable `ATLAS_CREW_RUNTIME=on`; on the VM, `ATLAS_CREW_RUNTIME=on` and
   `ATLAS_WORKER_DOCKERFILE=ops/oracle-runtime/worker/Dockerfile.crew` in `/etc/atlas/runtime.conf`.
6. **Pilot run**: start Operation Product Intelligence (PRODUCT-INTEL-001) for Leila, $0, publishing and
   payment off. Only after a real run completes can its result be reported.

## 10. Run, test, roll back

```bash
python3 -m unittest discover -s ops/crew-runtime/tests -t ops/crew-runtime   # stdlib tests (CrewAI tests skip)
python3 -m venv v && v/bin/pip install -r ops/crew-runtime/requirements.txt
v/bin/python -m unittest discover -s ops/crew-runtime/tests -t ops/crew-runtime    # all 34
npx vitest run server/runtime/crew.test.ts ops/oracle-runtime                        # site route + worker job
cd ops/crew-runtime && ../../v/bin/python -m atlas_crew.runner --shadow --profile fixtures/leila-profile.json < fixtures/shadow-mission.json
```

`fixtures/leila-profile.json` is a copy of Atlas's profile; `ops/crew-runtime/profile.test.ts` fails when
it drifts (`UPDATE_CREW_PROFILE=1 npx vitest run ops/crew-runtime` refreshes it).
Rollback: set `ATLAS_CREW_RUNTIME` off on the site or the VM (either one stops every crew call), or
revert the pull request. No migration and no n8n change in this PR.

## 11. Operations crew: Andre + Connor (OPS-CREW-001)

Second brief (Khaneil, 2026-12-19 13:20Z). Atlas's first collaborative crew, read-only, work kind
`operations.crew_health` on the same Oracle worker, runtime and gates as Leila's crew.

| Task | Agent (fixed on the site) | Data it sees | Answer shape |
|---|---|---|---|
| `ops_review` (call 1) | Andre Thompson, `benjaire-ops-monitor` | C1: Atlas record counts and states | `crew_ops_review` (findings F1.. with severity, block ids) |
| `security_review` (call 2) | Connor Walsh, `soc-detection-lead` | C1 + Andre's answer | `crew_security_review` (a verdict on every finding) |
| `action_plan` (call 3) | Andre | Both answers | `crew_action_plan` (owner, finding ids, `needs_approval` on any production change) |

**Data (Khaneil's card 2026-12-19 13:26Z, "Counts and statuses only").** The site reads the same records as the
cloud review (health checks, database health, mission and task counts, runtime status) on each call and
`opsAggregate` (`server/runtime/crew.ts`) keeps only numbers, booleans and short lowercase state words. Labels,
details, names, links, times, messages and anything credential-like are dropped. The result goes to Gemini as
context kind `aggregate`, which only Atlas code can create (`parseInfer` refuses it from callers) and only agents
with `maxClass: "aggregate"` may send (Andre and Connor). The records never reach the VM: the worker gets the two
profiles and limits only, and a crew call that carries worker `sources` is refused.

**Grants.** Connor gets `intelligence.gemini_free` and a `GEMINI_PILOT` entry (one advanced call a run, 4 a day,
`crew_security_review` only). Andre's entry gains `operations_review`, `crew_ops_review`, `crew_action_plan`.

**Checks in code.** Unique finding ids, severities, every finding and risk cites C1, Connor gives a verdict on
every finding, plan owners are crew members or Khaneil, and any step that changes production, access or spending
says `needs_approval` (also caught by wording). Each agent is built only from its own Atlas profile; the fixtures
`andre-profile.json` and `connor-profile.json` are guarded by `profile.test.ts`.

**Evidence kept.** Execution record with `crew` (both ids), per-call task, model, tokens, $0 cost, checks, stop
reason, correlation and idempotency ids; report filed to the Output Library by the existing report route.
Shadow run (scripted answers): completed, six specialists, 6 calls, $0, all checks passed. **No live run yet.**

**Memory (Phase 8).** Not written by the crew in this step: findings land in the Output Library report. Writing
lessons to `memory_items` needs a separate, approved change (and the memory store has no class that may go to
Gemini).

## 12. n8n workflows as crew tools (design only; nothing enabled)

Path A (n8n → crew) already exists: n8n starts missions through the mission engine hooks, which own status,
cancellation, results, history and callbacks; a crew task is one mission task. No new API is needed.

Path B (crew → n8n) is designed, not built, because every tool means running a real workflow:
- Tools live in one registry on the site (never on the VM, which holds no n8n key). Each entry: n8n workflow id,
  purpose, input and output JSON schema, agents allowed, risk class (read / write / external), timeout, calls per
  run and per day, and `needs_approval` for anything not read-only.
- The crew asks the site for a tool by name; the site checks the claim, the agent's grant in
  `src/intelligence/capabilities.ts`, the limits and the emergency stop, calls the webhook with the existing n8n
  bridge credential, records the n8n execution id in the run, and returns the output as a data block.
- First candidates (read-only, each needs Khaneil's OK to publish and enable): Connor's Atlas Security Sheet
  (`ArdLbnah1KgzAh7B`, GitHub reads, unpublished draft) and the System Health Check (`dNjG5zzqCdRsxTbM`, draft).
  Their state was taken from project notes and must be checked in n8n before enabling. No workflow is
  published, duplicated or switched on by this PR.

## 13. Leila's six specialists (Khaneil's brief, 2026-12-19 13:47Z)

Khaneil asked to bring back the original six CrewAI agents inside Leila, as real CrewAI Agents, Tasks and a
Crew, not isolated calls. The first build had folded them into three calls; this build restores all six.

| # | Specialist (CrewAI Agent) | Task | Reads (`context=`) | Pages | Answer shape | Code checks |
|---|---|---|---|---|---|---|
| 1 | Digital Product Niche Scout | `niche_scout` | nothing | yes | `crew_niche_scout` | 3-5 candidates on five dimensions, cited blocks, price band, chosen niche is a candidate |
| 2 | Digital Product Market Research Analyst | `market_analysis` | 1 | yes | `crew_market_analysis` | Researches the chosen niche, cited competitors, sentiment, at least 2 cited gaps, revenue only as estimate, problem validation, go / no_go / needs_evidence |
| 3 | Brand Strategist | `brand_strategy` | 1, 2 | no | `crew_brand_strategy` | 3 names and a pick, 3 tone words, based on named findings, names/domains/trademarks unverified |
| 4 | Visual Identity Director | `visual_identity` | 2, 3 | no | `crew_visual_identity` | 2-3 colors + 1-2 neutrals as #RRGGBB, Google Fonts pair, logo type, 3 mockup styles |
| 5 | Brand Copywriter and SEO Strategist | `copy_seo` | 2, 3 | no | `crew_copy_seo` | Tagline of 10 words or fewer, 9 tone bullets, exactly 13 tags of 20 characters or fewer, title of 140 or fewer |
| 6 | Launch Asset Planner | `launch_plan` | 2, 3, 4, 5 | no | `crew_launch_plan` | Weeks 1-4 with 5-7 actions each and a free tool; every publish, price, pay, buy, email or post step needs approval |

- **One definition, both sides.** `ops/crew-runtime/atlas_crew/crews/leila_specialists.json` holds each
  role, goal, backstory and task. The worker builds the CrewAI Agents and Tasks from it; the site builds
  each task's fixed prompt from the same text (`server/runtime/crew.ts CREW_TASKS`). A test ties the call
  numbers, answer shapes, Leila's Gemini schema list and the worker's `TASK_CALL` together.
- **What CrewAI does, what Atlas does.** CrewAI runs the Agents, the sequential Process, each Task's
  `context`, the conditional skip and the outputs. Each Task makes one model call through `AtlasLLM`,
  which sends only data (pages and the earlier answers the Task's `context` names) to the site; the site
  holds the prompt, the grant, the quota and the key.
- **Modernized, not rewritten.** Goals and task steps are the originals. Backstories drop claimed
  achievements ("launched over fifty stores"); the originals are kept in the JSON as `original_backstory`.
  Serper search is replaced by public pages the worker reads first. The brand guide (`brand_guide.md` in
  the original) is assembled by code from the six answers and filed in the Output Library.
- **Memory.** A completed live run's first five findings (niche and decision, problem validation, gaps,
  proposed positioning, approvals needed) become unverified knowledge in `atlas.memory_items` through
  the mission engine's existing knowledge intake, for Khaneil to verify.
- **n8n tool: shop sales counts** (Khaneil's pick on the 13:58Z card). n8n workflow
  `n1GGHZV9PzHeSS8c` "Leila · Shop sales tool (read-only)", webhook `atlas-leila-shop-sales` behind the
  existing bridge key credential (`N8N_BRIDGE_TOKEN` on the site). It only runs `read_sales` on the
  existing Product Lab hand-off (`ABtXhTwIRF9FkNGv`) and answers counts and state tokens; it ignores
  anything in the request body. Published 2026-12-19; test run 3571 answered `no_live_products`, all 0.
  The site calls it (never the VM) only for `niche_scout` and `market_analysis`, reduces the answer with
  `opsAggregate`, and adds it as an `aggregate` context block after the pages. The worker maps that
  block to `T1`, which is citable only when the site attached it. Leila's Gemini class is therefore
  `aggregate` (public pages plus site-computed counts; product names never go to Gemini), and her quota
  is 12 calls a day (two runs).
- **Not built:** any listing, pricing, publishing or design work. No new database, queue, scheduler or
  worker.


## 14. The agentic standard: Andre investigates with his own tools (Khaneil, 2026-12-22)

Khaneil: "Are my agents agentic, they move like automation" and "I want my agents to run like my pipeline".
His April pipeline was smart because two agents chose their own Google searches in a loop. Atlas's crews
made one fixed call per agent with no tools. The standard every Atlas crew agent now follows:

1. **A goal, not a script.** The task states the goal and the tools; the agent decides what to read.
2. **Real tools, chosen by the agent.** CrewAI `BaseTool`s in a ReAct loop (`Action` → `Observation`).
   Andre's five tools are read-only Atlas counts (`server/runtime/opsTools.ts` `OPS_TOOLS`): `site_health`,
   `database_health`, `mission_board`, `cloud_worker`, `recent_failures`.
3. **The site runs every tool.** The worker sends only the names of the tools picked so far; on each step
   the site reads the records again and rebuilds every earlier observation itself (blocks C1, C2, ... in
   the order read). The worker can't feed the agent data the site didn't read, and no key sits on Oracle.
4. **Bounded.** Up to 5 steps (`OPS_MAX_STEPS`, one answer shape `crew_agent_step`: a tool or `final`),
   the job's call, time and $0 budget limits, and the last step must answer.
5. **Checked, with one retry.** Code checks the answer (findings, severity, evidence only from tools read).
   A weak answer gets one retry with a fixed note the site words (`OPS_FEEDBACK`); a second weak answer
   stops the crew. Connor then reviews the findings for security risk.
6. **Recorded.** The report lists each step (tool and reason), any check and retry, and evidence as S1..Sn.

Calls: Andre 1-5, Connor 6, plan 7 (runtime ceiling 7 calls, 6 loop turns). All on the Gemini free tier
until Khaneil picks a model.

### 14.1 Leila's researchers search Google (Serper), like the April pipeline

Khaneil, 2026-12-22: "I was using serper lets implement". The niche scout and market analyst each get a
`web_search` tool (`server/runtime/webSearch.ts`) and work in steps: search, read the results, search
again or answer. Scout: up to 3 steps (2 searches), calls 1-3. Analyst: up to 4 steps (3 searches),
calls 4-7. The other four specialists make one call each, 8-11. At most 5 searches a run.

- **The site searches** with its Pages secret `SERPER_API_KEY` (Khaneil's existing Serper key, free
  credits only; nothing buys credits). The key never reaches Oracle. Without the key the tool answers
  "Search unavailable" and the specialist answers from the pages.
- **No repeated searches.** A search costs a credit, so the site signs each result (HMAC, a key derived
  from site-only secrets) and the worker sends the signed results back on later steps; the site checks
  every signature and refuses the call if one is changed or invented. The shop sales counts (n8n) are
  read once per task the same way, instead of on every step.
- **Evidence.** Results are data blocks after the pages (and T1): the report cites them as W1, W2...
  across the job and lists each search. Snippets are the pages' own claims, not verified facts.
- **Checks and one retry** as in section 14. Leila's Gemini cap is 22 calls a day (two runs' worth).


## 15. A free limit that resets is a wait, not a failure (ATLAS-AGENT-STD-001 Phase 2A, 2026-12-30)

Before: when the site answered a crew call `deferred` (a free Gemini limit used up, nothing run), the crew
runner raised, the worker reported the job failed, and the engine counted a failed attempt and sent the task
again about a minute later, three times per Retry (ATLAS-021, Dec 30: 14 such jobs). Now, with no migration:

- The site's infer route records its own `deferred` answer on the job row (`site_deferral` in the job's
  envelope, `noteDeferral` in `server/runtime/queue.ts`), only while that worker holds the claim. The worker
  can't set it; text in its report changes nothing.
- When that job's failure report arrives, the engine (`deferAttempt` in `server/missions/engine.ts`) puts the
  task back to `ready` with the attempt handed back and `lease_until` at the limit's reset (at least 5 minutes
  away). The dispatcher sends nothing before then. The next send is a new job with a new idempotency key.
- The job closes as `cancelled` with an error starting "Deferred:", which the Cloud tab shows as "Deferred",
  not counted with failures.
- After 3 deferrals of one task, or when the reset is after the mission's deadline, it fails the normal way
  ("needs a fix first"), so it stays visible and can't loop. Real failures are unchanged.
- No worker or crew change, so no Oracle rebuild. Tests: `server/runtime/runtime.e2e.test.ts`
  ("a free limit that resets is a wait, not a failure").

**Crew budget with Claude first (2026-12-31).** The crew context's `budget_usd` was still the free-tier $0, so
the worker's guard stopped every crew after its first Claude answer (ATLAS-021, 02:26Z). With a Claude key on
the site it is now the task's `max_cost_usd`, at least $0.05 and at most the worker's $1.50 ceiling
(`crewBudgetUsd` in `server/runtime/crew.ts`); without a key it stays $0. It is a backstop only: the gateway's
reservation still refuses any call past the agent's monthly share or Atlas's stop (tested). Crew reports now
carry their Claude cost from the gateway log (all `<run>.c<call>` rows), so the mission's spend shows it.

**Claude's answer length (2026-12-31).** Claude crew calls had a flat 2,000-token output limit, and the crews'
`lightLimits` capped output at 2,000 too, so Andre's last investigation step (an "advanced" call, 4,000 on
Gemini) was cut off three times on ATLAS-021 (03:05Z). Claude now gets Gemini's room for the call's slot
(`claudeCrewMaxOutput`, `MAX_OUTPUT` in `server/intelligence/gemini.ts`), and the three crew agents'
`lightLimits` allow 4,000 output. Worst case per Haiku call: 24k in + 4k out = $0.0044, under the $0.02 light
call cap; the monthly shares are unchanged.
