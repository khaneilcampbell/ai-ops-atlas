# Agent Organization 2.0

Khaneil, 2026-12-01: Atlas runs as one organization with one owner per responsibility, reusable
skills and shared intelligence, rather than a growing list of agents. Phase 1 audit:
[Atlas Agent Organization 2.0 — Phase 1 audit](https://claude.ai/artifact/S3CcAcDfz5A2c4s4An6G4N).

## Teams

Seven teams replace the eight essential roles of 2026-11-17 in `src/catalog/essentialRoles.ts`
(the code keeps the `ESSENTIAL_ROLES` name). A team's id is its lead's agent id. Teams group agents
for the Agents tab, the guide and the Strategy Center seating only. No desk, building or district
moves, and every agent id stays the same.

| Team | Lead | Members |
| --- | --- | --- |
| Atlas Command Center | Yusuf Demir, Chief of Staff | |
| Personal & Career | Grace Mwangi, Personal & Career Strategist | Elijah Brooks, Jordan Reyes, Nina Petrova |
| Business Operations | Sofia Mendes, Business Operations Director | Andre Thompson, Claire Dubois, Mateo Rossi |
| Product & Growth | Leila Haddad, Product Innovation Lead | Nadia Ferreira (plus Leila's five Product Lab skills) |
| Engineering & Release | Daniel Okafor, Engineering Director | Samuel Asante, Margaret Lindqvist, Hana Kobayashi, Tomás Herrera, Eleanor Park |
| Reliability & Security | Priya Raman, Reliability & Security Director | Connor Walsh |
| Financial Intelligence | Marcus Reid, Financial Intelligence Analyst | |

Titles live in each agent's `registry.title`; the persona card shows the title.

## Ownership moves (2026-12-01)

| Automation | From | To |
| --- | --- | --- |
| Merge Flow | Tomás (atlas-production-coordinator) | Samuel (repo-intelligence) |
| Design Consistency | Elijah (development-hub-lead) | Margaret (atlas-engineering-review) |
| Opportunity Scout | Elijah | Nadia (market-research) |
| Atlas Engineer | Yusuf (agent-operations-lead) | Daniel (atlas-release-manager) |
| Atlas QA | Yusuf | Margaret |
| Benjaire site CI | Andre (benjaire-ops-monitor) | Daniel |
| Flow error alerts, Flow missed-run check | Andre | Priya (atlas-health-monitor) |
| Investment Operations, Risk and Limits, Trade Journal, Trading Reporting | Priya | Marcus (trade-desk) |

Andre (Business Performance Analyst) and Elijah (Professional Development Specialist) own no
automation after the moves: they are idle, on-request agents until a skill is built for them. Nadia
stays paused and not built; the Investment Operations "Market Research" seat is unchanged.

## Not changed yet

- Mission departments (`src/missions/departments.ts`) still name their 2026-11-29 leads. Reading
  them from the teams is a follow-up, because live missions depend on that contract.
- No n8n workflow, schedule or permission changed. Jordan's autonomy level 3 and the
  Merge Flow and Design Consistency triggers wait for Khaneil.
- Next steps (skill registry, shared repository snapshot, workforce view) are in the audit doc.
