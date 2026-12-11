# Atlas Organizational Charter

Khaneil, 2026-12-11. Part of the mission-driven organizational intelligence work
([plan](mission-driven-plan.md)).

The charter states what Atlas exists to do. Every strategic program, goal, mission and agent
contract should trace back to one of its five pillars, and every agent works by its nine principles.

| Part | Where it lives | Who changes it |
|---|---|---|
| Version, pillar names, domain and program mapping, principles, authority | `catalog/organization/charter.yaml` (public repo) | Khaneil, by pull request with a version bump |
| Mission sentence, pillar details | Atlas database (owner-only, added with migration 0016) | Khaneil only |

Code: `src/strategy/charter.ts` (`parseCharter`, static `CHARTER_VERSION`/`CHARTER_PILLAR_IDS` for the server) and `src/strategy/charterFile.ts` (`CHARTER`, `pillarForDomain`, `pillarsForProgram`,
`principle`). Test: `src/strategy/charter.test.ts`.

## Rules the validator enforces
- `mission` is always the marker `private`. Mission wording in the file fails the build.
- Pillars carry only `id`, `name`, `domains`, `programs`. A `description` or any other key fails, so
  pillar details can't slip into the public repo.
- Each of the six Compass life domains belongs to exactly one pillar; every strategic program
  (`src/strategy/programs.ts`) serves at least one pillar.
- `authority.edit` is `owner_only` and `authority.agents` is `propose`: agents may suggest a change
  through the Compass decision journal; none may write the charter, redefine the mission, or change
  pillars or principles.

## Pillar map
| Pillar | Life domains | Programs |
|---|---|---|
| Career acceleration | career | Ascend |
| Entrepreneurship | business | Genesis |
| Financial independence | finance | (none yet) |
| Technological innovation | (Atlas itself) | Frontier |
| Personal freedom | wellbeing, lifestyle, impact | (none yet) |
