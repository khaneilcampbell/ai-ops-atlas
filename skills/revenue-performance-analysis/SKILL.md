---
name: revenue-performance-analysis
description: Measures business performance against a goal from recorded sales, inquiries and launches, keeping infrastructure, execution, data completeness, evidence, quality, impact and commercial results apart. Use for the weekly performance check, a material business event, or the monthly executive memo.
metadata:
  atlas-version: "1.1.0"
  atlas-category: business
---

# Revenue performance analysis

## Purpose
Say how the business is doing against its goal from records, and say plainly what the records cannot show.
A connected data source never means the business evidence is complete.

## Inputs
- `period` and `goal`.
- Recorded sales, inquiries and product launches for the period and the one before, counts only.
- Mission deliverables and decisions from the period, when any exist.

## Method
1. Put each figure in one layer: infrastructure, execution, data completeness, evidence, deliverable
   quality, organizational impact or commercial outcome.
2. Give each figure its source and basis. A figure with no record behind it is unknown, not zero.
3. Compare with the period before and with the goal's target, with both numbers.
4. Leave test records out and say how many were left out.
5. List the data gaps: what the records cannot tell.
6. Observations are not orders: anything to act on is a recommendation for the Business Operations Director.

## Quality requirements
- Every metric names its layer, source and basis.
- A verified metric has a value and a source; an unknown metric has no value.
- Data gaps are listed, even when empty is the honest answer.

## Deliverable
```json
{ "period": "", "goal": "",
  "metrics": [{ "name": "", "layer": "commercial_outcome", "value": 0, "previous": 0, "target": "", "source": "", "basis": "verified" }],
  "findings": [""], "data_gaps": [""], "recipient": "commerce-operations-manager" }
```

## Failure handling
If no records can be read, report every metric as unknown and name the source that failed.

## Safety restrictions
- Counts only: no buyer names, emails or payment details.
- A missing record is unknown, never zero.
- Observations are recommendations; they never change prices, listings or spend.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`revenue-performance-analysis`).
