# Project Ascend pilot runbook

The first objective-driven pilot (Khaneil, 2026-12-06). It runs for two weeks and is judged by what Khaneil
used and verified, not by how often automations ran. Readiness assessment: project doc "Project Ascend
readiness assessment".

## Measure

LS-001 is measured as **applications sent, 3 a week** (Khaneil's pick). The unit is a count and progress
comes from verified measurements (`src/strategy/seeds.ts`). Each week Khaneil records that week's count
on LS-001 in Compass (Record measurement, with the tracker link as evidence). An owner entry is verified
the moment it is stored. Grace's prep runs, drafts and reminders never count.

After this merges, the LS-001 row in `atlas.goals` gets the same unit, target and progress method
(metric_unit count, target_value 3, progress_method verified_measurement). Its owner stays Grace.

## Before day 1

| # | Step | Who | State |
|---|---|---|---|
| 1 | LS-001 target | Khaneil | Done: 3 applications a week |
| 2 | About 10 AI engineering roles: Claude finds them, Khaneil keeps or drops each, Claude saves the kept ones through Career Studio | Claude, then Khaneil | 8 posted 2026-12-06, waiting on keep or drop |
| 3 | Tracker duplicates (rows 1, 3, 4, 5, 8 of one Nov 12 job) marked, row 7 kept | Claude, with Khaneil's OK | Done 2026-12-06 (marked Duplicate, kept, not deleted) |
| 4 | Runs attributed to their play and goal | Claude | Done (this PR) |
| 5 | Model spend: Khaneil raises the Anthropic limit by about $20 (organization and atlas-agents); Claude reminds Khaneil on Dec 20 to renew the n8n key before it expires Dec 28 | Khaneil | Waiting on the limit raise |

## The two weeks

- **Grace** qualifies each saved role (fit score, go or skip) and prepares a pack for each go.
  She never applies, messages a recruiter or edits a profile.
- **Khaneil** sends the applications he chooses and records the weekly count.
- **Elijah** maps the chosen roles' requirements into the learning plan, so each item names the
  requirement it closes.
- **Nina** drafts one case-study brief from verified work. Publishing it waits for Khaneil's merge.
- **Priya** checks each play against its contract, using its runs (now carrying `play:` and the goal),
  its deliverable and its evidence.

## Success

Each item below is checked by Khaneil or recorded in goal measurements:
- At least 10 roles get a go or skip from Khaneil.
- At least 3 packs are actually sent.
- The weekly LS-001 count is recorded both weeks.
- There is one learning-plan item and one case-study brief, each tied to a chosen role.

## Stop

The pilot stops if any of these happen:
- The emergency stop is turned on.
- A contract's monthly cap is reached.
- Khaneil says stop.

At the end, Eleanor writes one lesson from the verified outcomes, and Khaneil decides whether to
continue, change or stop.
