# Nina's delegation (step 7)

Nina hands work to other agents through the existing Organizational Missions engine
(`server/missions/engine.ts`): `atlas.mission_tasks` for each step, `atlas.department_handoffs` for
each result passed on, and Khaneil's approval gates. No new task system.

- **Department.** Nina is a lead of Personal & Career (`src/missions/departments.ts`), next to Grace.
  Two work kinds are hers: `website.audit` (level 1, read tools) and `website.change` (level 2, draft
  tools). Both are template-only: their signals match nothing, so Yusuf never adds website work to a
  plan he composes from an objective.
- **Template WEB-001, Website improvement** (`src/missions/templates.ts`, budget $2):

  | Step | Who | Department |
  | --- | --- | --- |
  | Plan | Yusuf | Agent Operations |
  | Audit the site | Nina | Personal & Career |
  | Match site evidence to target roles (in parallel) | Grace | Personal & Career |
  | Approve the change | Khaneil | approval gate |
  | Draft the change as a pull request | Nina | Personal & Career |
  | Privacy and security review | Connor's SOC lead (`soc-detection-lead`) | Reliability & Security |
  | Quality review | Release manager (`atlas-release-manager`) | Command Center |
  | Report | Yusuf | Agent Operations |

  A failed review goes back to Nina with findings (the engine's review loop). Nothing is merged or
  published by an agent.
- **Starting it.** `POST /api/missions` with `{"template": "WEB-001"}` runs as a dry run today. Live
  missions stay off (`ATLAS_MISSIONS_LIVE`) and need Khaneil's OK and tool grants; the Anthropic
  spend limit until 1 January also keeps model steps off. Natural-language starts come with Mission
  Control's command bar (draft PR #587).
- **Database.** Work kinds are stored as text, and Personal & Career is allowed since migration
  0006; no migration needed.
