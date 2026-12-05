# Objective lifecycle

Code: `src/objectives/lifecycle.ts`. `moveObjective(from, event)` is the only way an objective
changes state. A model, an n8n callback or a button can only ask for an event.

| From | Events → To |
|---|---|
| Draft | analyze → Analyzing |
| Analyzing | need_info → Needs your answer · plan → Planning · plan_blocked → Blocked |
| Needs your answer | info_given → Analyzing · pause → Paused |
| Planning | plan_ready → Waiting for your approval · plan_blocked → Blocked · need_info → Needs your answer · pause |
| Waiting for your approval | approve → Ready · reject → Planning · pause |
| Ready | start → Executing · pause |
| Executing | block → Blocked · submit_for_review → Ready for your review · fail → Failed · pause |
| Blocked | unblock → Planning · info_given → Analyzing · fail → Failed |
| Ready for your review | accept → Completed · reject → Executing · fail → Failed |
| Paused | resume → Planning (or the state named) |
| Completed, Failed, Cancelled | nothing |

Every non-terminal state accepts cancel → Cancelled.

Guards: approve, reject and accept need Khaneil; accept also needs every success criterion met and
at least one verified piece of evidence; plan_ready needs an approval-ready plan (blockers go to
Blocked); need_info needs a question; block, plan_blocked and fail need a reason.

Storage: `goalStatusOf` maps to the five `atlas.goals` statuses (proposed, active, paused,
achieved, dropped), so persisting needs no status migration.
