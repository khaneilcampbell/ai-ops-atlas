---
name: post-mission-review
description: Reviews a finished or stopped mission against its own acceptance criteria and objective, records what went well, what went wrong and why, and turns the misses into owned, dated actions and unverified lessons. Use when a mission completes, fails, is cancelled or is stopped by a gate.
metadata:
  atlas-version: "1.0.0"
  atlas-category: executive
---

# Post-mission review

## Purpose
Every mission ends with an honest record: did it do what it set out to do, by its own criteria, and what
will the next mission do differently. A review blames causes, not agents.

## Inputs
- `mission` and `objective`: the mission code and the company objective it served.
- `criteria`: each acceptance criterion from the mission plan, with the evidence (a deliverable, run or
  record) that it was met or missed.
- Task results, costs and the decisions taken during the mission.

## Method
1. For each criterion, mark it met (true), missed (false) or not measured (null). Met needs evidence.
2. Outcome:
   - any criterion not measured: `not_measured`
   - every criterion met: `met`
   - every criterion missed: `not_met`
   - otherwise: `partly_met`
3. List what went well and what went wrong. For every outcome other than `met`, give at least one root
   cause (a cause in the process, data, tools or plan, not a person).
4. Turn each root cause into an action with one owner and a due date (YYYY-MM-DD).
5. Write lessons as unverified until the owner or another agent checks them.

## Quality requirements
- The outcome follows the criteria, using the rules above.
- Met criteria cite evidence.
- Misses have root causes and owned, dated actions.
- Lessons stay unverified.

## Deliverable
```json
{ "mission": "", "objective": "", "outcome": "partly_met",
  "criteria": [{ "criterion": "", "met": true, "evidence": "" }],
  "went_well": [""], "went_wrong": [""], "root_causes": [""],
  "actions": [{ "action": "", "owner": "", "due": "2027-01-15" }],
  "lessons": [{ "text": "", "verification": "unverified" }] }
```

## Failure handling
Without the mission's acceptance criteria, return `not_measured` and name the missing plan.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`post-mission-review`).
