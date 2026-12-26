# Agent factory: one spec per agent (ATLAS-FACTORY-001)

Khaneil's brief of 2026-12-26 asks that creating or upgrading an agent be mostly configuration,
skill assignment and validation, not new workflows. Atlas already keeps every part of an agent
somewhere. The **Agent Spec** puts the parts together, so you can see in one place what an agent is,
what it may do, how it runs, how it is tested and what is missing.

It is derived, never stored (like `professionalProfile`). There is no second agent registry. You
close a gap by fixing the source the gap names, never by editing the spec or its test.

```sh
ATLAS_AGENT=career-studio-lead npm run agent:spec   # one agent, Markdown
ATLAS_AGENT=all npm run agent:spec                  # every agent with a contract, gap counts
```

## The 11 parts and where each lives

| # | Part | Source of truth |
| --- | --- | --- |
| 1 | Identity and professional role | catalog `registry.identity`; `src/organization/staff.ts` |
| 2 | Strategic objectives and responsibilities | catalog `registry.contract` (purpose, serves, owns, plays) |
| 3 | System instructions and reasoning methods | `professionalBrief` (`src/organization/brief.ts`) |
| 4 | Reusable skills and authorized tools | `registry.skills` + `catalog/skills/skills.yaml`; `AGENT_GRANTS`, `MEMORY_GRANTS`; integration registry; `EXECUTION_TOOLS` |
| 5 | Knowledge sources and memory access | memory grants; Academy enrollments (`catalog/academy/academy.yaml`) |
| 6 | Execution method and model selection | play `work_kind` → `src/missions/adapters.ts`; `AGENT_INTELLIGENCE`, `GEMINI_PILOT` |
| 7 | Input and output schemas | play `inputs`; Gemini answer shapes; deliverable formats |
| 8 | Deliverable requirements and success criteria | play `deliverable`, `done_when`, `verify` |
| 9 | Competency tests | `src/certification/framework.ts`, `exams.ts`, EVAL-002 missions |
| 10 | Permissions, budgets and autonomy limits | contract `authority`, `budget`; catalog `governance.autonomy`; provider allotments |
| 11 | Escalation and termination conditions | contract `authority.never`, `budget.stop_when`; profile `escalateWhen` |

## States

- **missing**: the source has nothing for this part.
- **configured**: declared, granted or switched on, not proven.
- **tested**: offline tests, fixtures or exams exist for it.
- **verified**: only when a caller passes the production record that proves it (`SpecFacts.verified`,
  a receipt, run or assessment id). The spec never infers proof from code, and it never trusts what
  the catalog says about itself.

## Gaps it reports

Gap codes are stable, so tests pin them. `src/organization/agentSpec.test.ts` lists the gaps of the
five pilot agents (Grace, Leila, Andre, Connor, Eleanor) exactly.

| Code | Meaning |
| --- | --- |
| `hand_written:<file>` | A file writes "You are <name>" instructions itself instead of using `professionalBrief` (found by the test's scan of `ops/` and `src/`). |
| `no_skills`, `skill_planned:<id>`, `skill_tool_not_granted:<skill>:<cap>` | Skills missing, not approved yet, or needing a tool the agent isn't granted (the skill can't run). |
| `no_adapter:<work>`, `work_tool_not_granted:<work>:<cap>` | A play's mission work has no live adapter, or needs a tool the agent isn't granted. |
| `no_academy`, `no_memory_read` | No approved knowledge sources, or can't read Atlas memory. |
| `no_framework`, `exam_blueprint`, `no_practical` | Can't be certified, exam not ready, or no practical mission. |
| `budget_mismatch`, `autonomy_above_governance` | Provider allotments above the contract cap, or contract autonomy above the catalog's. |
| `self_verified:<play>` | The agent would verify its own deliverable. |
| `no_never`, `no_stop_when`, `no_escalate_when` | Missing limits or stop conditions. |

## Execution method

`executionMethod` picks the simplest method that fits the contract. It picks **crew** only where a
play's work is a CrewAI job (`CREW_WORK`). It picks **single_agent** (one bounded gateway call per
step, with Atlas checks around it) where the agent holds a model grant or allotment. Otherwise it
picks **deterministic** (n8n or GitHub steps with no model). The Mission Engine governs all three.

## Lifecycle: Define, Configure, Equip, Test, Evaluate, Certify, Approve, Operate, Improve

| Step | Where it happens today |
| --- | --- |
| Define | catalog entry + contract (`docs/adding-to-atlas.md`) |
| Configure | staff profile, providers, budget |
| Equip | skills assignment; grants in `capabilities.ts` (Khaneil approves each) |
| Test | the spec has no gaps for the part; skill evals; Promptfoo |
| Evaluate | EVAL-002 practical missions, EVAL-003 audits |
| Certify | `src/certification/` `certify`, lifecycle events |
| Approve | Khaneil, through approvals and autonomy changes |
| Operate | Mission Engine, adapters, receipts |
| Improve | learning ledger (`src/data/learningLedger.ts`), workforce scorecard |

## Pilot gaps on 2026-12-26

From `ATLAS_AGENT=all npm run agent:spec` and the test (the test also counts hand-written prompts).
First count is F-1, second is after F-2 (same day):

- **Grace** 21 → 10: granted `research.web_search`, `model.light`, `model.advanced`, `handoff.report`
  and `improvement.propose`, so her assigned skills and `career.research` have their tools. Left: 4
  hand-written prompts, 3 planned career skills, no Academy, no live `career.research` adapter (thread
  37), exam blueprint. After PR #844 merged, its career assessment workflow added 2 more hand-written
  prompts (12).
- **Leila** 5 → 3: assigned 7 approved skills (all tools already held) and a role framework. Left: 1
  hand-written prompt, no Academy, no practical mission.
- **Andre** 8: unchanged (7 hand-written prompts, exam blueprint).
- **Connor** 8 → 5: assigned evidence-validation, risk-security-awareness, root-cause-analysis;
  granted `status.read` and `decision.record` for `review.access`. Left: 1 hand-written prompt, no
  Academy, no `review.access` adapter, exam blueprint, no practical mission.
- **Eleanor** 13 → 8: Khaneil kept her at $0 (card, 2026-12-26): she left the paid gateway pilot (an
  unused $0.25 OpenAI share and its review modes) and the report-generation and self-evaluation skills.
  Left: 3 hand-written prompts, 3 planned docs skills, no Academy, exam blueprint.

What stays open needs other work: hand-written prompts (F-4, after the EVAL pilot ends Dec 27),
planned skills (SKILL.md text and Khaneil's review), Academy enrollment (career and docs competencies),
live adapters, exam blueprints (the Academy answer format has no tool field) and practical missions
(the EVAL thread).
