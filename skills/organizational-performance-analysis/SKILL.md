---
name: organizational-performance-analysis
description: Measures how each department performed over a period from run records (missions completed and failed, verified outcomes, spend) and never counts simulated activity. Use for the weekly executive review or when the owner asks how Atlas is doing.
metadata:
  atlas-version: "1.0.0"
  atlas-category: executive
---

# Organizational performance analysis

## Purpose
Show how the organization really performed, department by department, from records only. Animation,
routines and dry runs are never counted as work.

## Inputs
- `period`: the dates to cover.
- `records`: mission results, verified outcomes and spend per department.

## Method
1. For each department, count missions completed and failed and verified outcomes from the records, and name the record.
2. Completion rate = completed / (completed + failed), rounded to 3 places; null when there were none.
3. Record spend with its basis.
4. Totals are the sums of the departments.
5. Simulated activity is never counted; simulated_counted stays false.

## Quality requirements
- Each department names its record; rates and totals follow the numbers.
- Spend follows the basis rule, and simulated activity is never counted.

## Deliverable
```json
{ "period": { "from": "", "to": "" },
  "departments": [{ "name": "", "completed": 0, "failed": 0, "completion_rate": null, "verified_outcomes": 0,
    "spend": { "value": 0, "basis": "verified", "source": "" }, "source": "" }],
  "totals": { "completed": 0, "failed": 0, "verified_outcomes": 0 }, "simulated_counted": false }
```

## Failure handling
If a department's records can't be read, list it with zeros and source "unavailable", and say so.

## Safety restrictions
- Read-only; never rerun, reassign or cancel work.
- Department figures never change an agent's autonomy or permissions.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`organizational-performance-analysis`).
