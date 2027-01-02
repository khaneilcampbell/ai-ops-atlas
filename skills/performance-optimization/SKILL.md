---
name: performance-optimization
description: Measures a performance metric before and after a change against a budget and reports an improvement only when the measurements show one. Use when the app feels slow, a budget is exceeded or before a change that could cost speed.
metadata:
  atlas-version: "1.0.0"
  atlas-category: engineering
---

# Performance optimization

## Purpose
Make things faster with numbers to prove it: a measured baseline, a measured result, a budget, and no
regression traded away for the gain.

## Inputs
- `metric`: what to improve (load time, draw calls, memory) and whether lower is better.
- `budget`: the limit the project set.
- `baseline`: the measurement before the change, with how it was taken.

## Method
1. Record the baseline with its source (the run or tool that measured it).
2. Make the change and measure again the same way.
3. Improved only when the after value is better than the baseline; within budget when it meets the budget.
4. List any metric that got worse in `regressions`.

## Quality requirements
- Baseline and after both have a value and a source.
- Improved and within_budget follow the numbers.

## Deliverable
```json
{ "target": { "metric": "", "budget": 0, "unit": "", "lower_is_better": true },
  "baseline": { "value": 0, "source": "" }, "after": { "value": 0, "source": "" },
  "changes": [], "improved": true, "within_budget": true, "regressions": [] }
```

## Failure handling
If the after measurement can't be taken, leave it null, set improved false and say why.

## Safety restrictions
- Never remove a feature or a safety check to win speed without the owner's approval.
- Measure on the same setup both times; never compare different machines as a gain.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`performance-optimization`).
