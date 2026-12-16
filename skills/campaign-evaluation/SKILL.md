---
name: campaign-evaluation
description: Evaluates one marketing campaign from its recorded spend and results, computes click-through, conversion, cost per customer and return on ad spend by fixed formulas, and recommends continue, change, stop or inconclusive. Use when a campaign ends, at a campaign's review date, or before adding budget to a running campaign.
metadata:
  atlas-version: "1.0.0"
  atlas-category: business
---

# Campaign evaluation

## Purpose
Show what a campaign cost and what it returned, with every number recomputable, so the next budget
decision rests on recorded results and not on how the campaign felt.

## Inputs
- `campaign`, `channel` and `period`.
- `spend_usd`: the recorded spend, with its source.
- `results`: impressions, clicks, orders and revenue, each with a value (or null), a basis and a source.
- `attribution`: direct (orders traced to the campaign), assisted, or unknown.

## Method
1. Take each result only from a recorded source. A missing result is null with basis unknown, never zero.
2. Compute, rounding to four places:
   - click-through rate = clicks / impressions
   - conversion rate = orders / clicks
   - cost per customer = spend / orders
   - return on ad spend = revenue / spend
   A metric is null when an input is null or its divisor is zero.
3. Recommend:
   - `continue` or `stop` only when orders and revenue are verified and attribution is direct.
   - `change` when the numbers point to one specific fix (audience, creative, price) and name it in a
     lesson.
   - otherwise `inconclusive`.
4. Write lessons as unverified until the owner or another agent checks them.

## Quality requirements
- Every metric matches its formula, or is null where it should be.
- Verdicts follow the rules above.
- Lessons stay unverified.

## Deliverable
```json
{ "campaign": "", "channel": "", "period": "", "spend_usd": 0, "spend_source": "",
  "results": { "impressions": { "value": 0, "basis": "verified", "source": "" }, "clicks": {}, "orders": {}, "revenue_usd": {} },
  "metrics": { "ctr": 0, "conversion_rate": 0, "cost_per_customer_usd": 0, "roas": 0 },
  "attribution": "direct", "verdict": "continue",
  "lessons": [{ "text": "", "verification": "unverified" }] }
```

## Failure handling
Without recorded spend, return no metrics and name the missing record.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`campaign-evaluation`).
