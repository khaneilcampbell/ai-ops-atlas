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
| C. Shadow execution | **Shadow run passed** with scripted answers: 3 calls, $0, 1.1 s, 135 MB peak, all checks passed. Scripted answers prove the runtime, not research quality |
| D. Leila pilot (real model) | **Code built** (grant approved by Khaneil's card 2026-12-19, site `infer` route, worker job, template PRODUCT-INTEL-001). Waits on merge, two switches and the Oracle VM (section 9). No live call yet |
| D2. Andre + Connor crew (OPS-CREW-001) | **Code built** (section 11): Connor's grant and the counts-only data class approved by Khaneil's card 2026-12-19. Shadow run passes. No live call yet |
| E-G. Canary, departments, certification | Not started. Need D's evidence first |

Nothing runs in production until three things are true: `ATLAS_CREW_RUNTIME=on` as a Pages variable on
the site (else the `infer` route answers 503 and the context says `flags.crew_runtime: false`),
`ATLAS_CREW_RUNTIME=on` in the VM's `/etc/atlas/runtime.conf` (passed into the container by
`fetch-secrets.sh`, default `off`), and the worker built from `Dockerfile.crew`
(`ATLAS_WORKER_DOCKERFILE`). No n8n workflow changed.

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
| Six sequential specialists (Niche Scout, Market Analyst, Brand Strategist, Visual Director, Copy/SEO, Launch Planner) | Three task calls by **one** Atlas identity (Leila). Brand, visual, copy and launch are one call. The specialists are task instructions, never agents, so none is an Atlas employee |
| Selective `context=` between tasks | Same: brief reads research; launch kit reads research + brief |
| Structured expected outputs | JSON shapes per task, checked by code (`validate.py`), never repaired by a model |
| `max_rpm 8`, bounded iterations | `max_rpm 5` (Gemini free default), `max_iter 2`, 3 calls a job, 7 minute wall time |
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
| `evidence.py` | Fetches the mission's https pages on allowed sites, refuses pages with personal data or keys (not masked), fences text as `<untrusted_source>`, flags instruction-like text, records id, time and SHA-256 |
| `validate.py` | Code checks per task: shape, every claim cites a source the job read, no unverified trademark/domain/volume/revenue claims, price band, Etsy limits (13 tags of 20 chars, 140-char title; Etsy Help checked 2026-12-19), approval on every publish/pay/send step, no invented backstory |
| `profiles.py` | CrewAI role, goal and backstory from Atlas's professional profile. No profile or no profession = no agent |
| `llm.py` | The only LLM CrewAI sees. Asks the guard, then the transport. No provider key, no LiteLLM |
| `transport.py` | `GatewayTransport` (Atlas route, below) and `ScriptedTransport` (shadow, marked simulated) |
| `crews/product_intelligence.py` | Leila's crew: market research, product brief with problem validation, conditional launch kit |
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

Shadow: $0, no model. Pilot on Gemini free tier: $0 (3 calls a run, inside Leila's 6-a-day quota).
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
Shadow run (scripted answers): completed, 3 calls, $0, all checks passed. **No live run yet.**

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
