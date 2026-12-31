---
name: cross-department-coordination
description: Tracks handoffs between departments (who gives what to whom, by when, owned by whom) and resolves conflicts or sends them to the owner. Use when work spans departments or two departments need the same agent, budget or deadline.
metadata:
  atlas-version: "1.0.0"
  atlas-category: executive
---

# Cross department coordination

## Purpose
Keep work moving between departments: every handoff has an owner and a date, and every conflict is
either resolved by rule or put in front of the owner.

## Inputs
- `work`: missions and tasks that cross departments.

## Method
1. List each handoff with from, to, the item, a due date and an owner; from and to differ.
2. List conflicts between two departments with the issue.
3. Resolve each conflict by priority rank, or mark it as needing the owner.
4. List anything blocked.

## Quality requirements
- Every handoff is between two different departments with a due date and an owner.
- Every conflict names two departments and is resolved or needs the owner.

## Deliverable
```json
{ "handoffs": [{ "from": "", "to": "", "item": "", "due": "YYYY-MM-DD", "owner": "" }],
  "conflicts": [{ "between": ["", ""], "issue": "", "resolution": "", "needs_owner": false }], "blocked": [] }
```

## Failure handling
If an owner is unknown, mark the handoff blocked and name who should own it.

## Safety restrictions
- Coordinate only; never reassign agents or move budgets yourself.
- Conflicts about money or permissions always go to the owner.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`cross-department-coordination`).
