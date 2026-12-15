# Atlas Intelligence Evolution

Khaneil's brief of 2026-12-15: make Atlas an organization that knows, does, finishes and learns, through
four connected systems built on what already exists. This file is the implementation register and the
Phase 1 contracts. It adds no new store: every row below names the existing source of truth it extends.

## The four systems and where they live

| System | Answers | Built on (existing) | Phase 1 adds |
| --- | --- | --- | --- |
| Intelligence Gateway | What Atlas knows | `atlas.memory_items` (0003), `server/memory/`, `src/intelligence/guard.ts`, Intelligence Library, Shared Intelligence Inbox (`src/intelInbox`) | `src/intelligence/knowledgeIntake.ts`: knowledge record contract, local intake, approval, permission-first retrieval, conflicts |
| AI Execution Gateway | What Atlas can do and with which AI | `src/intelligence/providers.ts`, `capabilities.ts`, `routing.ts`, `server/intelligence/gateway.ts` (reserve/report), Claude Code runner (`docs/engineering-division.md`) | `src/intelligence/resources.ts`: AI capability registry with computed status; `delegation.ts`: delegation contract, checks, result intake |
| Mission Engine | What Atlas must accomplish | `server/missions/engine.ts`, `src/missions/` (strategy, assign, lifecycle, templates incl. PASSION-001), autonomy ceiling (`src/intelligenceCore/autonomyRules.ts`) | `delegation.ts` execution states (requested to mission completed) |
| Evaluation and Learning | Did it work, what did we learn | `atlas.mission_evaluations` (0015), `src/intelligenceCore/missionEval.ts`, `learning.ts`, skills proficiency (`src/skills/`), Atlas Academy (draft #712) | Independent-verifier rule in `canAdvance` |

## Implementation register (main b3751b7, production checked 2026-12-15)

Production: migrations to 0018; 1 mission ever (ATLAS-002, in review), 0 completed; 9 live memories,
0 verified; 3,106 agent runs (1,327 in 7 days), 0 run feedback, 0 mission evaluations, 1 decision.
40 tables in schema `atlas`, row-level security on none; `anon` and `authenticated` have no access to
the schema, so authorization is the server's (`server/data/policy.ts`, Access, hook keys).

| Area | State | Evidence | Gap or next step |
| --- | --- | --- | --- |
| Agent identities, roles, grants | Exists | catalog, `AGENT_GRANTS`, `MEMORY_GRANTS`, AGDC test | Professional profiles live in Academy (#712, draft) |
| Model routing (tier 0/1/2, budget, privacy) | Exists | `routing.ts` | Resource routing across non-API resources: added (`selectResource`) |
| Multi-provider gateway, budgets, kill switch | Exists, Claude first | #663 merged; `INTELLIGENCE_ANTHROPIC` on since Dec 9 | OpenAI allowed again at minimal use (Dec 15: $4 stop, fallback and second opinion); needs a restricted key and `INTELLIGENCE_OPENAI`; shared Claude key expires Dec 28 |
| AI capability registry (all resources, status) | Partial before, added | providers + integrations registry | Added `resources.ts`; `/api/intelligence` now returns every resource's state from switches and the newest live "done" call in `intelligence_log` (Phase 4, done) |
| Claude Code | Exists, off | `engineering.implement_fix`, `ATLAS_ENGINEERING_ENABLED` unset | Stays off until Khaneil switches it on |
| Claude Duet | Founder handoff only | No developer API (GA Dec 10 on paid plans); Inbox #697 merged | Compass context pack #709 (draft) |
| ChatGPT / Claude Chat | Founder handoff only | Plus doesn't include API use; context bridge #660 unmerged | Read-only context pack is the path |
| Local models | Unavailable | Integration registry "ollama" plan skip | n8n Cloud can't reach the Mac without a tunnel |
| Knowledge ingestion with approval | Missing | Memory writes exist; no intake for exports | Added contract and local intake; storage route + UI in Phase 2 |
| Knowledge record fields | Partial | `memory_items` has provenance, sensitivity, verification, supersedes, review | Missing: epistemic kind, multiple named agents, confidence column (Phase 2 migration) |
| Retrieval with permissions | Exists (keyword) | `memoryVisibility`, `missionMemoryActor` | No vector search; permission-first rule now tested for intake records |
| Structured delegation | Missing | Handoffs exist (`department_handoffs`), no bounded contract | Added `delegation.ts`; mission reports that try to set grant/approval fields are flagged suspicious (`protocol.ts`, Phase 5 first step). Engine tasks are assigned by Khaneil's approved plan, so `checkDelegation` applies once agents hand work to each other |
| Duplicate and loop protection | Partial | Mission dispatch keys (#681), gateway unique index | Delegation dedupe key, depth limit, breaker added |
| Execution states and verification | Partial | Mission lifecycle, outcome ladder, independent reviewer rule | Delegation ladder with verifier rules added |
| Learning loop | Exists, unused | 0015 applied; 0 evaluations | Needs real missions to produce evidence |
| Autonomy | Exists | Server ceiling (#681), levels 1-4 | No change in this work; increases need Khaneil |
| Row-level security | Missing | 0 of 40 tables | Defense in depth only (schema not exposed); proposal in Phase 2 |
| Chief Intelligence Officer | Not assigned | Eleanor (documentation-lead) is model-free, review-only | Recommend Eleanor, recommendation-only (Khaneil decides) |

## Phase 1 contracts

- **AI resource** (`resources.ts`): provider, integration, skills, models (from providers.ts), capabilities,
  credential (name only), enable switch, billing, highest data sensitivity, cost rank, founder restriction,
  whether agents may start it. Status is computed: `unavailable`, `restricted`, `manual_handoff`,
  `configured` (switch off), `connected` (on, no proven success in 14 days), `verified`. Authorized agents
  are derived from `AGENT_GRANTS` and the provider budgets in `AGENT_INTELLIGENCE`.
- **Delegation request and result** (`delegation.ts`): mission and task ids, requester, department,
  target, objective, purpose, approved context, skills, capability, deliverables, success criteria,
  allowed tools, classification, spending/time/attempt limits, approvals, verification, chain. Results are
  taken in as `unvalidated`; permission-like fields are dropped; instruction-like text is flagged.
- **Knowledge record** (`knowledgeIntake.ts`): id, subject, source and provenance, classification,
  domain, department, authorized agents (deny by default), missions, objectives, intelligence, insights,
  evidence, confidence, epistemic kind, validation, approval, timestamps, review date, version,
  supersedes. Stored as `memory_items` rows by `toMemoryRow` once Khaneil approves.

## Roadmap

1. Phase 1 (this PR): register, contracts, authorization checks, synthetic security tests. No migration,
   no live change, no spend.
2. Phase 2: knowledge intake route (owner only) + migration for epistemic kind, confidence and named-agent
   access; Library "Knowledge review" inside the existing Library (mockups first).
3. Phase 3: professional profiles from Academy (#712) feed mission briefings; baseline evaluations.
4. Phase 4 (done Dec 15): gateway success times feed the registry status. Still open: show it in INTEL (needs a mockup pick).
5. Phase 5 (started Dec 15): report grant-smuggling flagged in the mission protocol. Still open: `checkDelegation` on agent-to-agent subtasks, which the engine doesn't create yet.
6. Phase 6: lessons from verified outcomes only, freshness monitoring.
7. Phase 7: Benjaire First Revenue validation mission (PASSION-001 dry run first, synthetic data).
