---
name: outcome-evaluation
description: Compares what a commercial recommendation predicted with what actually happened, metric by metric, once verified actual results exist. Use when a mission completes, when an approved decision reaches its review date, or when actual sales arrive for a forecast.
metadata:
  atlas-version: "1.1.0"
  atlas-category: business
---

# Outcome evaluation

## Purpose
Close the loop on a recommendation: was the forecast right, by how much, and what should the next forecast
learn from it. Only verified actuals count.

## Inputs
- `subject`: the mission or decision being evaluated.
- `checks`: each metric with the predicted value, the actual value (or null) and the record the actual
  came from.
- `tolerance`: how far off still counts as accurate (default 25%).

## Method
1. For each metric, take the actual only from a verified Atlas record. Without one, the actual is null.
2. Error is (actual minus predicted) divided by predicted, rounded to three places.
3. A metric is within tolerance when the absolute error is no more than the tolerance.
4. Write one lesson per metric that missed the tolerance. A lesson is unverified until the owner or a
   different agent checks it.

## Quality requirements
- Every actual has a source record; a missing actual is null, never zero.
- Errors match the predicted and actual values.
- Lessons are marked unverified.

## Deliverable
```json
{ "subject": "", "tolerance": 0.25,
  "checks": [{ "metric": "", "predicted": 0, "actual": 0, "source": "", "error": 0, "within_tolerance": true }],
  "lessons": [{ "text": "", "verification": "unverified" }] }
```

## Failure handling
With no verified actuals yet, return every check with a null actual and no lessons; the evaluation is
pending, not failed.

## Safety restrictions
- Take actuals only from verified Atlas records; never estimate or invent an actual.
- Lessons stay unverified until the owner or a different agent checks them.
- No buyer personal data in checks or lessons.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`outcome-evaluation`).
