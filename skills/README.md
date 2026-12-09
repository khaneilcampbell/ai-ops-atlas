# Atlas skills

Each folder is one skill in the open Agent Skills format (<https://agentskills.io/specification>):
`SKILL.md` (frontmatter `name`, `description`, `metadata`) plus `evals/cases.yaml`. The text is
portable: it says how to do the work, not who may do it.

Who may run a skill, its tools, risk, budget, providers and status live apart from the text, in
`catalog/skills/skills.yaml`. Agents are assigned skills in their catalog entry (`registry.skills`).
Logic is in `src/skills/`. See `docs/skills/README.md`.

## Changing a skill

1. Edit the skill's files.
2. Add a new entry to its `history` in `catalog/skills/skills.yaml` with the next version and the new
   sha256 (the test prints it), and set `version` and `metadata.atlas-version` to match.
3. `npx vitest run src/skills` must pass, including every eval case.

An agent can propose a change; it can never make one. No skill here runs scripts.
