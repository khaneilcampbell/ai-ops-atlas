# Atlas Intelligence & Skills Engine

Khaneil's brief (2026-12-08): give agents real, testable professional capabilities instead of labels.
Phase 1 audit, architecture and backlog: <https://claude.ai/artifact/61kWUxCPVUhUagev4mnKdK>
(approved by Khaneil on 2026-12-08). This page describes what is on `main`.

## Pieces and where they live

| Piece | Location | Notes |
|---|---|---|
| Portable method | `skills/<id>/SKILL.md` | Open Agent Skills format (`name`, `description`, `metadata`). Sections: Purpose, Inputs, Method, Quality requirements, Deliverable, Failure handling, (standard 2) Safety restrictions, Evaluation. Under 500 lines. No permissions, no scripts. |
| Eval cases | `skills/<id>/evals/cases.yaml` | Fixed sample deliverables with the verdict the checks must give, plus rubric items for a reviewer model (off until model spend is approved). |
| Governance | `catalog/skills/skills.yaml` | Status, version history with sha256, risk, tools, providers, model tier, budget, memory policy, approvals, rollback, provenance, programs (Ascend, Genesis, Frontier). |
| Assignments | `catalog/*.yaml` agent `registry.skills` (foundational, departmental, specialized) | Assigning a skill grants nothing. |
| Logic | `src/skills/` | `parse.ts`, `registry.ts` (`SKILL_REGISTRY`, `skillsOf`, `assignmentProblems`), `authorize.ts`, `quality.ts`, `card.ts` (standard skill card, domain coverage). |

## The skill standard (ATLAS-KNOW-001, 2026-12-30)

The shared skill library is this registry; there is no second list (the vault's `wiki/skills/` notes are
generated from it). Every skill carries:

- **domain**: one of 12 competency domains (`SKILL_DOMAINS`): AI engineering, software development,
  cybersecurity, cloud infrastructure, business strategy, financial analysis, project management, research and
  intelligence, marketing and commerce, quality assurance, workflow automation, document and presentation
  generation. `category` still names the governing department.
- **kind**: `executable` (a checked SKILL.md an agent runs) or `reference` (knowledge an agent reads, such as an
  Academy competency; it names its file in `reference`, holds no tools or model, and `authorizeSkill` refuses it
  with `not_executable`). A document is never an executable skill until the registry checks its package.
- **review**: `{ last, every_days }`; the card flags an overdue review.
- **standard**: 2 adds a `## Safety restrictions` section (at least two bullets, after Failure handling). 63 of
  64 approved skills are on standard 2. `deep-research` stays on 1 until its n8n Skill Runner draft is updated
  (its version is pinned there).

## Skills by role (2026-12-31)

Khaneil asked for skills that fit each agent's identity and position, written for the 11 agents that had none
first, and then for every planned skill that can be tested today. 50 skills moved from planned (or new) to
approved, each with a standard-2 SKILL.md, at least four fixed eval cases and a rules check in
`src/skills/quality.ts`. Testing them costs nothing: the cases are graded by rules in `npm test`, with no model.

- New for the roles that needed them: `inquiry-triage`, `client-reply-drafting` (Claire),
  `order-delivery-verification` (Mateo), `portfolio-risk-review` (Marcus).
- Still planned (9): the executive skills Yusuf's thread owns (`strategic-decision-making`,
  `organizational-performance-analysis`, `resource-allocation`, `objective-prioritization`,
  `mission-orchestration`, `cross-department-coordination`, `risk-opportunity-analysis`), plus
  `incident-investigation` and `model-evaluation-selection`.
- Assigned in the catalog to Sofia, Leila, Mateo, Claire, Marcus, Margaret, Samuel, Nina, Priya, Connor and
  Jordan. No grant changed. An assigned skill runs only when the agent already holds its tools, so Sofia, Mateo,
  Margaret, Nina and Jordan (no grants on record) can run only `risk-security-awareness` until Khaneil grants
  tools in `src/intelligence/capabilities.ts`.
- Rules-only skills (`model_tier: 0`) can run on Atlas's own data; model skills still need the Skill Runner wired
  for them (today it runs only `deep-research`, at about $0.10 to $0.15 a run).

`skillCard(skill, agents)` assembles the standard card from the registry, the SKILL.md and the catalog: id,
purpose, applicable agents (from `registry.skills`, never stored), tools with names, inputs, method, outputs,
validation, safety, risk, approvals, version, last review, review due, and the gaps that keep it from the current
standard. `domainCoverage` shows approved, planned and staffed skills per domain. Tests:
`src/skills/standard.test.ts`.

## Rules the code enforces

- **A skill never adds a tool.** `authorizeSkill` passes only when the agent's `AGENT_GRANTS`
  (`src/intelligence/capabilities.ts`) already hold every tool the skill lists. Refusals name the rule:
  `unknown_skill`, `not_executable`, `not_approved`, `not_assigned`, `tool_not_granted`, `provider_not_allowed`,
  `approval_missing`, `over_budget`.
- **Planned skills never run.** The 55 departmental skills are in the taxonomy as `planned` only.
- **Versions are pinned.** Each approved skill's package sha256 must equal its last `history` entry, so
  any edit needs a new version (test: `src/skills/skills.test.ts`). Rollback = revert, the previous
  version is back.
- **Quality is checked by rules.** `checkOutput` grades a deliverable with deterministic checks; a
  skill without checks fails closed. A self-evaluation can never set proficiency or permissions.
- **Skill text is data-safe.** Tests reject secrets, prompt-injection phrases and permission fields in
  skill packages.

## Pilot assignments (assigned, not proven)

Proficiency for all of them is Level 1 (assigned, unverified). Phase 1 changed no tool grants, so
only these assigned skills pass authorization today:

| Agent | Runs today | Waits on tool grants (decided in the Skill Runner PR) |
|---|---|---|
| Atlas Executive (`atlas-executive`) | mission-decomposition, collaboration-delegation, risk-security-awareness | strategic-decision-analysis, self-evaluation |
| Nadia Ferreira (`market-research`) | evidence-validation, risk-security-awareness; deep-research on Claude (grants Khaneil, 2026-12-09) | report-generation, self-evaluation |
| Grace Mwangi (`career-studio-lead`) | risk-security-awareness | deep-research, evidence-validation, report-generation, self-evaluation |
| Elijah Brooks (`development-hub-lead`) | risk-security-awareness | deep-research, knowledge-synthesis, report-generation, self-evaluation |
| Daniel Okafor (`atlas-release-manager`) | evidence-validation, risk-security-awareness | root-cause-analysis (needs a model), self-evaluation |
| Eleanor Park (`documentation-lead`) | evidence-validation, knowledge-synthesis, risk-security-awareness | report-generation, self-evaluation |

Daniel and Eleanor are model-free by Khaneil's 2026-12-06 choice; their model skills stay blocked
until Khaneil decides otherwise.

Paid model work is Claude first (Khaneil, 2026-12-09; minimal OpenAI use allowed again 2026-12-15): agents
call Claude through the intelligence gateway and GPT is only the fallback and second opinion, within small
budgets. ChatGPT Plus is Khaneil's own chat plan and pays for no agent work.
Nadia's deep-research runs need #663 merged and `INTELLIGENCE_ANTHROPIC=on`; her Claude share there is
$1.25 a month.

## Proficiency (evidence only)

`src/skills/proficiency.ts` computes levels from records, never from typing or activity:

| Level | Rule |
|---|---|
| 0 | Not assigned |
| 1 | Assigned in the catalog |
| 2 | The agent's executor passed every controlled run (`skills/<id>/evals/runs.yaml`) for the current major version |
| 3 | 3 production runs that passed Atlas's checks and that Khaneil kept |
| 4 | In 60 days: 10 or more kept runs, 90% or more of reviewed runs kept, none over budget |
| 5 | Level 4 plus 3 kept multi-skill missions and a passing cross-provider review |

A new major version starts again at the controlled runs. Proficiency never changes autonomy, permissions
or tools. `src/skills/controlled.ts` runs the controlled sets through executors Atlas can run itself
(`EXECUTORS`, rules only); other skills wait for the Skill Runner.

Today (Dec 9): Eleanor's knowledge-synthesis is Level 2 (4/4 controlled runs, rules-only executor
`src/skills/runners/knowledgeSynthesis.ts`). Every other pilot skill is Level 1. A dry run on the live
memory (9 items, read only) passed the quality checks: 6 items kept, 3 duplicate failure lessons proposed
for retirement, 2 price conflicts flagged unresolved (AgencyAnalytics and DashThis).

### Recording real runs (Level 3 and up)

Two owner-only routes in `server/skills/run.ts` (agents get 403):

- `POST /api/data/skills/<skillId>/run` with `{ "agentId": "documentation-lead" }` runs a rules-only
  skill on live memory (restricted items never read, earlier skill reports skipped) and grades it with
  the skill's checks. Nothing is written. Add `"submit": true` to record it: one `agent_runs` row with
  `input_ref` `skill:<id>@<version>`, cost 0, and one unverified operational memory item (the report,
  tagged `skill-run`) in the memory review queue. Nothing is retired or merged automatically; a run
  that fails its checks is refused (422), not recorded.
- `GET /api/data/skills/evidence` lists recorded skill runs. Verifying the run's memory item in the
  review queue counts as "keep", disputing it as "reject". These rows are the `runs` input to
  `proficiency()`.

Only skills in `src/skills/serverTable.ts` run here (today knowledge-synthesis for Eleanor); a test ties
that table to the registry, the executors and `authorizeSkill`. No migration and no screen change.

## Skill Runner (model skills, Claude only)

`ops/skill-runner/` builds the n8n workflow "Atlas · Skill Runner" (n8n draft `mA8Z82Yor3gnRSVK`, unpublished; `ops/n8n/atlas-skill-runner.sdk.js`,
from `node ops/skill-runner/build-sdk.mjs`). Today it runs Nadia's deep-research 1.0.0, by hand only:

1. "Plan the run" takes the question and the skill's own Method from `skills/deep-research/SKILL.md`.
2. "Ask Atlas first": the intelligence gateway reserve (research mode, Claude, at most 3 searches). Atlas
   refuses when Claude is switched off, Nadia's $1.25 a month share is spent or a limit is hit.
3. Claude answers with its own web search; the call is reported back to the gateway (API Usage tab).
4. The callback key (or Nadia's own data key, if one is ever added) posts the deliverable to `POST /api/hooks/data/skills/deep-research/result`. Atlas
   grades it with the skill's checks, and every cited URL must be one Claude's search returned in that run.
   A passing run is a succeeded `agent_runs` row (`skill:deep-research@1.0.0`, with its cost) plus one
   unverified memory item for Khaneil's review; a failing run is recorded as failed, with no review item.

Setup, once, before the first run (Khaneil, Dec 9: no new keys): all three n8n calls to Atlas use the
existing "Atlas bridge (callback)" credential (`N8N_BRIDGE_CALLBACK_TOKEN`). The gateway accepts it while
`INTELLIGENCE_GATEWAY_TOKEN` is unset, and the result route files it as Nadia while she has no
`ATLAS_DATA_KEYS` entry (that key works for nothing else in the data API). The only switch is the Pages
variable `INTELLIGENCE_ANTHROPIC=on`. A run costs
about $0.10 to $0.15 (Claude Sonnet plus up to 3 searches at $0.01 each).

## Not built yet (later pull requests)

Skill selection (`selectSkills`), GPT execution and cross-provider review, proficiency tracking with a Phase 3 migration, skill
improvement proposals, cross-agent discovery, and the Skills screens (mockups first). No model calls,
n8n workflows, migrations or UI changes are part of Phase 1.

## Changing or adding a skill

See `skills/README.md`. Third-party skill packages are never copied in without a reviewed pull
request that checks provenance, instructions, dependencies and permissions.
