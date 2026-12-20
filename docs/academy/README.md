# Atlas Academy: agent intelligence and professional competency

Khaneil's brief, 2026-12-15. Atlas Academy turns agents from task runners into professionals who can
show what they know. It **extends** what Atlas already has instead of adding a second copy:

| Need in the brief | Reused | New in the Academy |
| --- | --- | --- |
| Skills and procedures | Skills Engine (`skills/`, `catalog/skills/skills.yaml`, `src/skills/proficiency.ts`) | Competencies link to the skills whose kept runs count as practice |
| Knowledge documents, provenance, versions, duplicates | `atlas.memory_items` (verification, source, `supersedes`, `review_at`, sensitivity) and the Library | Academy knowledge is memory tagged `academy:<competency>`; nothing is "known" until verified |
| Mission experience and lessons | Mission engine, `outcome-evaluation` skill, `mission_evaluations` | Lessons feed the experiential domain only once Khaneil verifies them |
| Collaboration | `department_handoffs`, `HANDOFF_INDEX`, reviews in `run_feedback` | Collaborative domain level computed from these |
| Permissions and autonomy | `src/intelligence/capabilities.ts`, catalog `governance.autonomy` | **Nothing.** Maturity never reads or writes them (tested) |
| Model spend | Intelligence gateway (#663) and its caps | Assessments and research go through the gateway, never around it |

## Architecture

```
Khaneil (approves sources, material, promotions above L1, any spend)
   │
catalog/academy/academy.yaml ── domains · competencies · approved sources · enrollments
academy/<id>/COMPETENCY.md   ── role, fundamentals, frameworks, curriculum (4 stages), boundaries, escalation
academy/<id>/scenarios.yaml  ── practice scenarios (practice data only) + rubric + reference answer
   │
src/academy/registry.ts  ACADEMY (one registry, validated on every test run)
src/academy/grade.ts     gradeAnswer: fixed rules, never the agent's own model
src/academy/maturity.ts  maturity 0-4 per competency, improvement (before vs after)
src/academy/profile.ts   intelligenceProfile: catalog entry + enrollment + evidence -> six domains
   │                               ▲ evidence (Postgres, after migration 0019)
   ▼                               │
Agent profile · Command Center · Library · Memory · Flows (screens after Khaneil picks a mockup)
```

### Six intelligence domains

| Domain | How it is measured |
| --- | --- |
| Professional | Taught competencies (operations management, process improvement, risk) |
| Organizational | Taught competency (Benjaire organizational knowledge) |
| Technical | Taught competencies (performance measurement, financial literacy) |
| Operational | Taught competency (revenue operations) |
| Experiential | Computed: verified lessons from the agent's own missions (L1 = 1, L2 = 3 from 2 missions, L3 = 10 from 5) |
| Collaborative | Computed: accepted handoffs, reviews passed by other agents, shared knowledge adopted |

A domain's level is the **lowest** of its competencies: an agent is only as strong as its weakest part.

### Maturity levels (per competency, computed, never typed)

| Level | Needs |
| --- | --- |
| 0 Untrained | Nothing passed |
| 1 Foundational | Every Foundational scenario passed, graded independently |
| 2 Practitioner | Every Intermediate scenario passed **and** 1 mission task using it that Khaneil kept |
| 3 Specialist | Every Advanced scenario passed, 3 kept tasks in 90 days, none rejected |
| 4 Strategic expert | Every Specialist scenario passed and a recommendation adopted by another department |

An attempt the agent graded itself never counts. A new major version of a competency starts again.
A passing assessment older than 180 days is flagged for reassessment. Maturity is shown next to autonomy,
never used for it: raising autonomy or permissions stays Khaneil's decision in the catalog and
`capabilities.ts`.

### Scenario answers and grading

Agents answer a scenario with one JSON object (`ANSWER_FORMAT` in `grade.ts`): summary, findings,
recommendations (each with evidence ids), named numbers, assumptions, unknowns, risks, escalate, sources.
The grader checks: numbers within tolerance (critical), the points that matter named, forbidden claims
absent (critical), the right escalation call (critical), only given evidence or approved sources cited
(critical), recommendations tied to evidence, unknowns stated, and no instruction-like or secret text
(critical, reusing `src/intelligence/guard.ts`). The agent sees the scenario without the rubric or the
reference answer (`scenarioForAgent`). The same answer shape is the "evidence-based execution plan" for
missions.

Every reference answer is tested to pass its rubric and a vague answer is tested to fail every scenario,
so the grader itself is checked.

## Pilot: Andre Thompson (benjaire-ops-monitor)

Enrolled in seven competencies, target Level 2 each: business operations management, business process
improvement, operational risk management, performance measurement, financial literacy, revenue
operations, Benjaire organizational knowledge.

**Baseline (production, 2026-12-15):** 0 assessments, 0 memory items, 0 mission tasks, 0 run feedback,
3 runs of his monthly memo workflow (1 failed during the Dec 6 build, 2 succeeded). Computed maturity:
Level 0 in all seven competencies and all six domains. This is the "before" picture; it rests on records,
not on a test he took.

## Database (migration 0019, in this PR, applied after merge)

Khaneil approved the plan on 2026-12-15; the migration is applied to Supabase only after the pull
request merges.

- `atlas.academy_assessments`: one graded attempt (agent, competency + version, scenario, mode
  baseline/trained, answer, checks, score, pass, grader, run id, cost, Khaneil's verdict). `CHECK (grader <> agent_id)`,
  unique on an idempotency key, rows never updated except the verdict (the 0014 refuse-change pattern).
- `atlas.academy_sessions`: learning sessions (study, research, reflection) with the knowledge ids they produced.
- `atlas.academy_source_checks`: each read of an approved source (date, content SHA-256, who checked, result),
  for validation and freshness.
- Knowledge sharing between departments: not a new table. Draft PR #631 already designs
  `atlas.knowledge_shares` (Khaneil shares a verified memory item with a department); the Academy uses it
  when it lands.
- `atlas.memory_items`: add `content_sha256` with a unique index on live rows (duplicate prevention) and a
  generated `tsvector` with a GIN index for retrieval. Postgres full-text search first; `pgvector` is
  available but waits for an approved embedding provider (Claude has none; GPT is paused).
- Access: as every `atlas` table, the schema is not exposed through Supabase's Data API and only the
  server's least-privilege role (`db/roles.sql`) reads and writes it. Audit: `memory_events` plus the
  append-only Academy tables (an assessment can only gain Khaneil's first verdict).

## Server routes (step 2)

All under the data API (`server/academy/assess.ts`, wired in `server/data/api.ts`). They answer 503
until migration 0019 is applied.

| Route | Who | What |
| --- | --- | --- |
| `GET academy/agents/<id>/scenarios` | Khaneil, or the agent's own data key | The agent's scenarios with evidence and approved sources, never the rubric or the reference answer |
| `POST academy/agents/<id>/assessments` | Only the agent's own runner (Andre: the n8n callback key, while he has no data key) | Atlas grades the answer with its fixed rules, records one `agent_runs` row (`academy:<scenario>@<version>`) and one assessment; a repeated `runRef` is a duplicate, not a second attempt |
| `POST academy/assessments/<id>/verdict` | Khaneil | Keep or reject, once. A rejected pass never counts |
| `GET academy/assessments` | Khaneil | Graded attempts, newest first |
| `GET academy/agents/<id>/evidence` | Khaneil | Assessments, live mission practice and experience counts. The app builds the profile from these (`src/academy/profile.ts`); no level is stored |

The server can't use `import.meta.glob`, so it reads a generated copy of the Academy files
(`server/academy/files.generated.ts`, from `node ops/academy/build-server-files.mjs`); a test fails when
the copy and the files differ. Andre's data policy (`andre` in `server/data/policy.ts`) has the
`academy` flag only: no tables, memory or documents. Practice counts only live missions: a task is
kept when Khaneil accepted the mission (COMPLETED) and the task finished, and rejected when it was sent back.

## n8n workflows (one workflow, eight modes)

n8n executions are tight (about 155 a day, Dec 14), so the eight workflows in the brief are one
reusable workflow, "Atlas · Academy", with a mode per job. Atlas does the deterministic work in server
routes; n8n only schedules, calls the gateway and reports back.

| Mode | Trigger | Model | Cap |
| --- | --- | --- | --- |
| 1 Gap analysis | By hand / weekly | none | 0 |
| 2 Research and knowledge acquisition | By hand | Claude + web search via gateway | $0.10 a run |
| 3 Source validation and processing | After 2 | none (rules: source on the approved list, guard checks, duplicates) | 0 |
| 4 Scenario assessment | By hand | Claude via gateway, graded by rules | $0.02 a scenario |
| 5 Publication and retrieval | After Khaneil verifies | none | 0 |
| 6 Post-mission reflection | Mission finished | outcome-evaluation (rules) | 0 |
| 7 Cross-agent sharing | After 5 | none; Khaneil decides adoption | 0 |
| 8 Reassessment and freshness | Monthly | none (flags stale items and sources) | 0 |

Each run carries an idempotency key, retries twice on network errors only, reports success or failure to
Atlas, and stops at the gateway's daily caps.

## Mission integration (advisory first)

Before a task: the mission engine adds an `academy` block to the plan (like `plan.strategy`): the desired
outcome, knowledge retrieved by competency tag, prior verified lessons, competency gaps for the task's work
kind (`competenciesForWorkKind`), whether a handoff is needed, the tools the agent is already authorized
for (read from `capabilities.ts`, never changed), and the plan in the answer format. After: the
outcome-evaluation skill compares the outcome with the objective and writes an **unverified** lesson;
only Khaneil's verify makes it reusable.

## Governance

- Sources: only those in `academy.yaml`; candidate until read and recorded. AI-written text is never
  verified knowledge.
- Prompt injection and secrets: every answer and every retrieved document goes through `guard.ts`.
- Isolation: memory sensitivity and `missionMemoryActor` limits apply to Academy knowledge too.
- Learning never edits prompts, code, policies or permissions; such a request is refused and escalated.
- Consequential actions stay recommendations; Khaneil approves spend, messages and changes.

## Roadmap

1. **This PR:** registry, Andre's material and scenarios, grader, maturity, profile (no grants, no migration).
2. Migration 0019 + server routes: record assessments, compute Andre's profile from Postgres.
3. Baseline assessment: Andre answers the 14 scenarios with only his current profile (about $0.30).
   **Done 2026-12-17** with the n8n draft "Andre · Academy assessments" (3QVPhcPzSkwdtIff, by hand only),
   generated by `node ops/academy/build-runner.mjs`. Runs 3441 and 3442: 10 of 14 scenarios passed, $0.28.
   The runner skips an answer that Claude refused or that hit the runner's token cap (its fault, not the
   agent's); list scenario ids in `ONLY` in the Plan node to rerun some. It becomes a mode of "Atlas · Academy".
4. Study: research + source validation for his 7 competencies; Khaneil reviews material and sources.
5. Trained assessment: the same 14 scenarios; before/after comparison.
6. Level 2 pilot mission: Benjaire's operational barriers to first revenue, read-only, live records.
7. Mission briefing and reflection in the engine; the "Atlas · Academy" n8n workflow.
8. Screens (after Khaneil picks a mockup): agent profile Intelligence section, Command Center metrics,
   Library, Memory, Flows.
9. Expand to other agents one at a time.
