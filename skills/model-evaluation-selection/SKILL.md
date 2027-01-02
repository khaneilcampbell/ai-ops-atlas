---
name: model-evaluation-selection
description: Picks the model for a task from the authorized ones, using measured pass rates on test cases and cost per run within the budget. Use when a skill or agent step needs a model, or a new model result arrives.
metadata:
  atlas-version: "1.0.0"
  atlas-category: engineering
---

# Model evaluation and selection

## Purpose
Use the best model the task can afford among the ones the owner authorized, judged by measured results
on the task's own test cases, never by reputation.

## Inputs
- `task`: the skill or step and its test cases.
- `candidates`: models with whether they are authorized, cost per run and measured results.
- `budget_per_run_usd`: the most a run may cost.

## Method
1. For each candidate, record provider, whether authorized, cost per run, and passed and total test cases with the record they came from.
2. Keep authorized candidates within the budget.
3. Choose the highest pass rate among them; on a tie, the cheaper one.
4. Never choose an unauthorized model; authorizing one is the owner's call.

## Quality requirements
- Every result has a record and passed is no more than total.
- The choice is authorized, within budget, and has the best pass rate (cheaper on a tie).

## Deliverable
```json
{ "task": "", "budget_per_run_usd": 0,
  "candidates": [{ "model": "", "provider": "", "authorized": true, "cost_per_run_usd": 0,
    "quality": { "passed": 0, "total": 0, "source": "" } }], "chosen": "", "why": "" }
```

## Failure handling
If no authorized model fits the budget, choose none and say what budget or authorization would fix it.

## Safety restrictions
- Never authorize a model, raise a budget or add a provider; propose it.
- Evaluation runs that cost money need the owner's OK first.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`model-evaluation-selection`).
