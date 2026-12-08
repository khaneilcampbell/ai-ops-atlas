# Atlas Intelligence & Skills Engine

Khaneil's brief (2026-12-08): give agents real, testable professional capabilities instead of labels.
Phase 1 audit, architecture and backlog: <https://claude.ai/artifact/61kWUxCPVUhUagev4mnKdK>
(approved by Khaneil on 2026-12-08). This page describes what is on `main`.

## Pieces and where they live

| Piece | Location | Notes |
|---|---|---|
| Portable method | `skills/<id>/SKILL.md` | Open Agent Skills format (`name`, `description`, `metadata`). Sections: Purpose, Inputs, Method, Quality requirements, Deliverable, Failure handling, Evaluation. Under 500 lines. No permissions, no scripts. |
| Eval cases | `skills/<id>/evals/cases.yaml` | Fixed sample deliverables with the verdict the checks must give, plus rubric items for a reviewer model (off until model spend is approved). |
| Governance | `catalog/skills/skills.yaml` | Status, version history with sha256, risk, tools, providers, model tier, budget, memory policy, approvals, rollback, provenance, programs (Ascend, Genesis, Frontier). |
| Assignments | `catalog/*.yaml` agent `registry.skills` (foundational, departmental, specialized) | Assigning a skill grants nothing. |
| Logic | `src/skills/` | `parse.ts`, `registry.ts` (`SKILL_REGISTRY`, `skillsOf`, `assignmentProblems`), `authorize.ts`, `quality.ts`. |

## Rules the code enforces

- **A skill never adds a tool.** `authorizeSkill` passes only when the agent's `AGENT_GRANTS`
  (`src/intelligence/capabilities.ts`) already hold every tool the skill lists. Refusals name the rule:
  `unknown_skill`, `not_approved`, `not_assigned`, `tool_not_granted`, `provider_not_allowed`,
  `approval_missing`, `over_budget`.
- **Planned skills never run.** The 52 departmental skills are in the taxonomy as `planned` only.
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
| Nadia Ferreira (`market-research`) | risk-security-awareness | deep-research, evidence-validation, report-generation, self-evaluation |
| Grace Mwangi (`career-studio-lead`) | risk-security-awareness | same as Nadia |
| Elijah Brooks (`development-hub-lead`) | risk-security-awareness | deep-research, knowledge-synthesis, report-generation, self-evaluation |
| Daniel Okafor (`atlas-release-manager`) | evidence-validation, risk-security-awareness | root-cause-analysis (needs a model), self-evaluation |
| Eleanor Park (`documentation-lead`) | evidence-validation, knowledge-synthesis, risk-security-awareness | report-generation, self-evaluation |

Daniel and Eleanor are model-free by Khaneil's 2026-12-06 choice; their model skills stay blocked
until Khaneil decides otherwise.

## Not built yet (later pull requests)

Skill selection (`selectSkills`), the n8n Skill Runner on the intelligence gateway (draft PR #663),
GPT execution and cross-provider review, proficiency tracking with a Phase 3 migration, skill
improvement proposals, cross-agent discovery, and the Skills screens (mockups first). No model calls,
n8n workflows, migrations or UI changes are part of Phase 1.

## Changing or adding a skill

See `skills/README.md`. Third-party skill packages are never copied in without a reviewed pull
request that checks provenance, instructions, dependencies and permissions.
