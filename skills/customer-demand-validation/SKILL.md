---
name: customer-demand-validation
description: Tests whether real customers want a product by comparing measured signals (searches, sign-ups, sales, inquiries) with a target set in advance. Use before building or restocking a product, or to decide whether an experiment worked.
metadata:
  atlas-version: "1.0.0"
  atlas-category: business
---

# Customer demand validation

## Purpose
Decide with numbers whether demand is real. The target is set before looking, and only measured
behavior counts; opinions and likes alone never validate a product.

## Inputs
- `hypothesis`: who wants what, stated so it can be wrong.
- `threshold`: the metric and the target value, set before the test.
- `signals`: measured signals, each with its kind, value, date and record.

## Method
1. Keep only signals that have a record. A signal without one is dropped and named in `notes`.
2. Sum the kept signals that measure the threshold metric into `observed`.
3. Verdict `validated` when observed meets the target and at least one signal is a sale, sign-up or inquiry; `not_validated` when there is enough data and it falls short; `insufficient_data` when no kept signal measures the metric.
4. Unless validated, propose the next test.

## Quality requirements
- The verdict follows the rule above.
- Social reactions alone never validate.
- Every signal used has a record and a date.

## Deliverable
```json
{ "hypothesis": "", "threshold": { "metric": "", "target": 0 },
  "signals": [{ "kind": "sale", "metric": "", "value": 0, "source": "", "date": "YYYY-MM-DD" }],
  "observed": 0, "verdict": "validated", "next_test": "", "notes": [] }
```

## Failure handling
With no recorded signals, the verdict is insufficient_data and the next test says what to measure.

## Safety restrictions
- Never contact customers or run paid ads to gather signals; propose that to the owner.
- No buyer names or emails in the output.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`customer-demand-validation`).
