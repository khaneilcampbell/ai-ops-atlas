# Agent Mission Contracts: Phase 1 results

Khaneil approved Phase 1 on 2026-12-06: every agent's mission is now a contract stored as data in its
catalog `registry.contract`. The objective registry stays `atlas.goals`. Nothing new runs, no goal changes
owner and no n8n workflow is published by this change. Design and audit: project doc "Atlas Agent Purpose
Audit and Mission Contracts".

## What each contract holds (the 12 parts)

| # | Part | Field |
|---|---|---|
| 1 | Strategic purpose | `purpose` |
| 2 | Supported objectives | `serves` (goal codes in atlas.goals, BJR-###, OBJ-###) |
| 3 | Accountable owner | `owns` (exactly as atlas.goals has it today), `accountable_to: Khaneil` |
| 4 | Intelligence and execution capabilities | `automations` (each owned automation by level) and each play's `level` |
| 5 | Objective-driven plays | `plays` |
| 6 | Inputs and triggers | play `inputs`, `trigger`, `cadence` |
| 7 | Tangible deliverables | play `deliverable` (format and where it lands) |
| 8 | Outcome KPIs | `kpis` (source is goal_measurements, Khaneil's confirmation, accepted mission deliverables or run_feedback; never a run count) |
| 9 | Evidence and verification | play `evidence` (verified, configured, simulated, planned, with proof) and `verify` (who checks, what they read; never the agent itself) |
| 10 | Collaboration | `collaborates` |
| 11 | Approval and authority | `authority` (autonomy no higher than governance, sensitive approvals, never-dos) |
| 12 | Budget and stop conditions | `budget` (monthly model cap, stop conditions) |

Programs group existing goals only (`src/strategy/programs.ts`): **Ascend** LSD-001, LS-001, LS-007, LS-008;
**Genesis** LSD-002, LS-003, LS-004, BJR-001 to BJR-008; **Frontier** LS-008, LS-009.

## The 21 contracts

**Goals and spend Khaneil set on 2026-12-06:** Grace 2 interviews a month by 2027-02-28 (after 3 applications a
week); Sofia 1 product live with its first sale by 2027-02-28 (LS-003); Andre $500 of revenue a month by
2027-03-31 on the way to $1,000 (LS-004); Claire 2 paying clients by 2027-03-31; Connor every high alert reviewed
within 1 day; LS-010 personal time stays Khaneil's with no agent. All agents share $40 a month of AI spend
(`ALL_AGENTS_MONTHLY_CAP_USD`); the caps below add up to exactly $40 and a test fails if they go over.

Hana and Tomás folded into Daniel on 2026-12-06 (Khaneil's pick): their release chat and readiness handoff are now Daniel's automations and plays, so 21 agents hold contracts.

Plays: verified / configured / planned. Owns = accountable owner in atlas.goals today.

| Agent | Purpose | Owns | Serves | Play levels | Plays V/C/P | Cap a month |
|---|---|---|---|---|---|---|
| Yusuf (Agent Operations Lead) | Strategic operations: prioritizes Khaneil's confirmed objectives, coordinates the agents that serve them and plans delegated execution. | LSD-001, LSD-002, LSD-003, LS-009 | LSD-001, LSD-002, LSD-003, LS-009 | observe, decide, execute | 4 / 1 / 0 | $3 |
| Executive Intelligence Director | Runs one approved objective as a governed mission across departments and reports back; never grants itself permissions. | – | LSD-002, LS-003 | execute | 1 / 0 / 0 | $3 |
| Atlas Engineering | Repairs a red main build (lint, types, unit tests) in a sandbox and hands the change to Atlas QA. | – | LS-008 | execute | 0 / 1 / 0 | $1 |
| Atlas Quality Assurance | Independently verifies every Atlas Engineer change from GitHub's own records before a pull request exists. | – | LS-008 | decide | 0 / 1 / 0 | $0 |
| Grace (Career Studio Lead) | Career opportunity qualification, application preparation and outcome tracking for Khaneil's move into AI engineering. | LS-001, LS-008 | LS-001, LS-008 | observe, decide, execute | 1 / 1 / 2 | $5 |
| Elijah (Development Hub Lead) | AI solutions engineering: prototypes, technical experiments and skill development that turn into verified engineering evidence. | – | LS-008, LS-001 | understand, execute | 0 / 1 / 2 | $2 |
| Jordan (GitHub Profile Manager) | Keeps Khaneil's GitHub profile current with his recent public work for AI engineering roles. | – | LS-007, LS-001 | execute | 1 / 0 / 0 | $5 |
| Nina (Claude Site Assistant) | Professional positioning: keeps khaneilcampbell.com reliable and publishes verified engineering evidence for target roles. | LS-007 | LS-007, LS-008, LS-001 | observe, understand, execute | 3 / 0 / 1 | $3 |
| Sofia (Commerce Operations Manager) | Commercialization: takes an approved, validated product to a published listing and its first verified sale. | LS-003 | LS-003, BJR-001 | observe, understand, execute | 1 / 3 / 0 | $4 |
| Andre (Business Operations Monitor) | Revenue measurement and commercial performance intelligence for Benjaire, from recorded sales only. | LS-004 | LS-003, LS-004, BJR-001 | observe, understand | 0 / 1 / 1 | $1 |
| Claire (Client Inquiry Manager) | Client acquisition support: every inquiry is received, answered on time and tracked to a paying client or a closed lead. | – | LS-004, BJR-002 | observe, understand, execute | 2 / 1 / 1 | $2 |
| Mateo (Shop Order Manager) | Delivers every Benjaire order with proof, follows up each buyer once and sends buyer feedback to Product Lab. | – | LS-004 | execute | 1 / 1 / 0 | $0 |
| Leila (Benjaire Product Lab) | Product discovery and customer problem validation: evidence-backed go or no-go product decisions for Benjaire. | – | LS-003, BJR-001 | understand, decide | 2 / 0 / 1 | $3 |
| Nadia (Market Research) | Sourced market, competitor and price facts that feed Product Lab's decisions; facts only. | – | LS-003 | understand, decide | 2 / 0 / 0 | $1 |
| Daniel (Atlas Release Manager) | Engineering director: every Atlas change is tested, released only when Khaneil asks and confirmed shipped. Runs Hana's release chat and Tomás's readiness handoff since 2026-12-06. | – | LS-008, LS-009 | observe, understand, decide, execute | 1 / 4 / 0 | $2 |
| Margaret (Senior Engineering Reviewer) | Engineering quality review: ecosystem risks become tasks, and every automated repair gets independent QA. | – | LS-008, LS-009 | understand, decide, execute | 1 / 2 / 0 | $1 |
| Samuel (Repository Intelligence Agent) | Reads repositories (read-only) for health and merge readiness; proposed to report on Khaneil's public portfolio repos. | – | LS-007, LS-008 | understand, decide | 1 / 1 / 0 | $1 |
| Eleanor (Documentation Lead) | Organizational knowledge: reusable playbooks and lessons drawn from verified outcomes, filed where every agent can find them. | – | LS-009 | observe, execute, adapt | 1 / 1 / 1 | $0 |
| Priya (Atlas Health Monitor) | Independent outcome verification and operational reliability: proves which plays ran, what they delivered and whether Atlas is healthy. | – | LS-009 | observe, understand, decide | 3 / 2 / 0 | $1 |
| Connor (Security Detection Lead) | Defensive security engineering and security boundary assurance across Atlas's agents and the detection lab. | – | LS-008, LS-009 | observe, understand, decide | 1 / 1 / 1 | $1 |
| Marcus (Trade Desk) | Read-only financial intelligence from Khaneil's own figures. Trading stays off. | – | LSD-003 | understand, decide | 0 / 2 / 0 | $1 |
## Findings the contracts make visible

- **Intelligence mix of the 65 owned automations:** observe 21, understand 18, decide 9, execute 17, adapt 0 (two more since Hana's release chat and Tomás's handoff became Daniel's automations; Priya's weekly outcome check added 2026-12-07).
  Monitoring and explaining still dominate, and nothing learns from verified outcomes yet (Eleanor's playbook
  play is the first planned Adapt play).
- **Plays:** 60 in all: 26 verified by a recorded run, 24 configured but unproven, 10 planned (Priya's outcome verification became configured on 2026-12-07). Nothing is
  marked simulated: map animation and routines never count as a play.
- **Goal owners with no built play that acts:** Andre owns LS-004 but only measures and explains (LS-003 moved to Sofia, 2026-12-06);
  Nina owns LS-007 but her live work only watches and reports (publishing a case study is planned).
- **Outcome evidence is empty:** atlas.goal_measurements and run_feedback have 0 rows and no agent run
  carries a goal id, so no KPI has a value yet. Runs are not counted as progress.

## Ownership transfers (Khaneil's picks, 2026-12-06)

| Goal | Today | Proposed | Why |
|---|---|---|---|
| LS-003 Launch a validated Benjaire product | Andre | Sofia (applied in code; prod row after merge) | Sofia runs listing and launch; Andre measures |
| LS-008 Publish AI engineering case studies | Grace | Grace (kept; review later) | Elijah builds the prototypes the case studies prove |
| Release seats (Hana, Tomás) | separate | folded into Daniel (applied) | Both are on-request helpers with no recorded work since Nov 5 |

## Handoffs between agents (Khaneil's pick A, 2026-12-06)

A play can name the plays that pick up its deliverable (`hands_to: [agent/play]`). When the run recorder
stores a newly finished, succeeded run of that play (finished in the last 48 hours), it queues each next
play once as a Task Center task for that agent (source `agent`, goal and area from the next play's goal).
There is at most one open task per next play (`dedupe_key handoff:<agent>.<play>`), so a busy feed never
piles work up. A queued task is work waiting, never progress on a goal; nothing runs it by itself yet.
The validator refuses a handoff to a play that doesn't exist, to an agent the contract doesn't list as a
collaborator, to itself, or any loop. The site reads `src/missions/handoffIndex.data.ts`, regenerated with
`UPDATE_PLAY_INDEX=1 npx vitest run src/missions/playIndex.test.ts`.

| From | Hands to | Triggers on its own today? |
|---|---|---|
| Nadia price-facts | Leila competitor-research | Yes |
| Nadia opportunity-scout | Leila problem-validation | Yes |
| Leila problem-validation | Sofia listing-draft | Not yet: Product Lab runs two plays, so its runs aren't attributed |
| Grace role-qualification | Grace application-prep, Elijah learning-plan | Yes |
| Grace application-prep | Grace application-outcomes | Yes |
| Claire inquiry-intake | Claire conversion-log | Yes |
| Elijah prototype | Grace case-study-pick | Not yet: no automation runs prototype alone |
| Grace case-study-pick | Nina publish-evidence | Not yet: planned play |
| Nina publish-evidence | GitHub Profile Manager profile-refresh | Not yet: planned play |
| Atlas Engineer main-repair | Atlas QA repair-qa | Yes, once Engineer is switched on |

## Free feeds and the budget watch (Khaneil's picks B and D, 2026-12-06)

Khaneil published both in n8n on 2026-12-06. Source in `ops/feeds/`; print the n8n
Workflow SDK code with `node ops/feeds/build-sdk.mjs <name>`.

- **Grace · Daily AI job feed** (`career-job-feed`, n8n 8L5mOUTNkcizMBcf). Weekdays 7:30am: Remotive,
  Arbeitnow and Jobicy public APIs with no model, plain-code filter (last 7 days, US or worldwide remote, no
  senior titles, AI or automation words), dedupe against `career_applications` and `career_job_feed`, up to
  15 new roles saved as `suggested`. One Haiku call ranks them against confirmed facts (cap $0.01 a run).
  Khaneil keeps or drops each; a suggested role is never an application. Hand run 2161: 88 postings, 3 new,
  $0.0004.
- **Priya · Daily budget and credit watch** (`budget-credit-watch`, n8n XnhPbcFa59gIhxJf). Daily 8:15am, no
  model: reported usage (`/api/hooks/usage`, read only) per agent against its contract cap, the $40 all-agent
  cap, and key dates in the next 14 days. Saves a Library file when something needs Khaneil, and on Mondays.
  Caps come from `ops/feeds/budget-caps.json`, which `src/missions/budgetCaps.test.ts` keeps equal to the
  catalog. It can't read the Anthropic bill (needs an Admin API key) or Canva credits (no API). Hand run 2162:
  7 usage rows, $0.03 this month.

## Unresolved dependencies

1. Merge order: #646 (activation sprint) then #648 (Andre and Elijah workflows, Compass reports) then #649.
2. Model spend: the Anthropic atlas-agents workspace limit is reached until Jan 1; the n8n Anthropic key
   expires Dec 28.
3. Run attribution (step 2): the run recorder must stamp goal id and `play:<key>` so verification can
   follow a run to its goal (`goalForAutomation`).
4. Outcome measurements: the seeds now give LS-001 (3 applications a week), LS-007 (1 case study a month),
   LS-008 (1 a month) and LS-009 (5 hours a week) a target; the live atlas.goals rows are updated after merge,
   and LS-008 is added then. LSD-001 still has no metric or target.
5. Engineering Division off: Atlas Engineer and QA plays stay configured until Khaneil switches them on.
6. Benjaire codes BJR-001 to BJR-008 live in code (#629 stack) and are not rows in atlas.goals yet.
7. Canva credits are out, so Sofia's listing design step is unpublished.

## Validation (2026-12-06)

`src/missions/agentContracts.test.ts` (21 tests) checks that all 21 contracts parse, hold all 12 parts,
match atlas.goals ownership, classify every owned automation, keep authority within governance, verify
independently, and never measure an outcome by run counts. Lint, typecheck and the test suite results are
in the pull request.
