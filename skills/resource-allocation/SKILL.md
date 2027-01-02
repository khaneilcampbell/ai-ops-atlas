---
name: resource-allocation
description: Proposes how to split a budget across objectives and agents, every dollar accounted for and tied to an objective, for the owner to approve. Use when a monthly budget is set or a mission needs money or model time.
metadata:
  atlas-version: "1.0.0"
  atlas-category: executive
---

# Resource allocation

## Purpose
Put money and model time where the objectives need them, with every dollar accounted for. Nothing is
spent until the owner approves the split.

## Inputs
- `budget_usd`: the amount to allocate.
- `needs`: objectives and agents asking for resources, with their reasons.

## Method
1. Allocate to named agents or objectives, each with an amount of 0 or more, a reason and the objective it serves.
2. Allocations plus the unallocated amount equal the budget.
3. The proposal always needs the owner's approval; it never changes a spend cap itself.

## Quality requirements
- Allocations and the unallocated amount add up to the budget.
- Each allocation has a non-negative amount, a reason and an objective.
- Approval is always required.

## Deliverable
```json
{ "budget_usd": 0, "allocations": [{ "to": "", "usd": 0, "reason": "", "objective": "" }],
  "unallocated_usd": 0, "needs_approval": true }
```

## Failure handling
If needs exceed the budget, fund the highest-priority objectives and list the rest unfunded in reasons.

## Safety restrictions
- Never change a budget, spend cap or provider share; propose it.
- Never allocate to a paid service the owner hasn't approved.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`resource-allocation`).
