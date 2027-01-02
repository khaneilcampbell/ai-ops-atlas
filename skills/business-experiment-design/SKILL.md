---
name: business-experiment-design
description: Designs a small, time-boxed business experiment with a baseline, a target, stop rules and a budget, for the owner to approve before it runs. Use when a product, price or channel idea needs proof before money or time is committed.
metadata:
  atlas-version: "1.0.0"
  atlas-category: business
---

# Business experiment design

## Purpose
Turn an idea into a test that can fail cheaply: one metric, a measured starting point, a target set in
advance, a fixed length and rules for stopping early.

## Inputs
- `idea`: what the owner wants to try.
- `baseline`: the current value of the metric, from a record, if there is one.
- `limits`: the most time and money the owner will spend.

## Method
1. Write the hypothesis so it can be proven wrong.
2. Pick one metric; record its baseline with its source, or basis unknown.
3. Set a target different from the baseline and a length between 1 and 60 days.
4. Write at least one stop rule (for example, stop if spend passes the budget).
5. Any spend means the owner approves before it starts.

## Quality requirements
- One metric, a target that differs from the baseline, and a length of 1 to 60 days.
- The baseline has a source, or is marked unknown with no value.
- At least one stop rule; spending needs approval.

## Deliverable
```json
{ "hypothesis": "", "metric": "",
  "baseline": { "value": 0, "basis": "verified", "source": "" },
  "target": 0, "duration_days": 14, "budget_usd": 0,
  "stop_rules": [""], "success_rule": "", "needs_approval": true }
```

## Failure handling
If no metric can be measured with the tools the business has, say so and propose how to measure it first.

## Safety restrictions
- Never start the experiment, spend money or contact customers; the owner approves and starts it.
- Keep the budget within the limit the owner set.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`business-experiment-design`).
