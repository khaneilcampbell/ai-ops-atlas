---
name: product-market-fit
description: Judges whether one product has product-market fit for one buyer segment from measured signals (paid orders, repeat buyers, conversion, unprompted demand), each against a threshold set before looking. Use when a product has been on sale long enough to measure, before scaling spend on it, or when deciding whether to keep, change or drop it.
metadata:
  atlas-version: "1.0.0"
  atlas-category: business
---

# Product-market fit

## Purpose
Say plainly whether buyers in one segment want this product enough to pay for it again and tell others,
using measured signals only. Opinions, likes and views are not fit.

## Inputs
- `product` and `segment`: the product and the buyer group being judged.
- `signals`: each signal with its metric, the measured value (or null), the threshold set before
  measuring, its basis (verified, assumption, estimate or unknown) and the record it came from.
- `period`: the dates the signals cover.

## Method
1. Set each threshold before reading the value. A threshold changed after the fact is an assumption.
2. Take a value only from a verified Atlas record (orders, sales feed, inquiries). Without one the value
   is null and the basis is unknown. Unknown is not zero.
3. A signal passes when its verified value meets or beats its threshold.
4. Verdict:
   - `fit` needs at least two verified passing signals, one of them about money changing hands
     (paid orders, repeat purchases or retention).
   - `no_fit` needs at least one verified signal that missed its threshold.
   - otherwise `not_yet_measurable`.
5. Name the next test that would change the verdict.

## Quality requirements
- At least three signals, each with a basis; verified signals name a source and a value.
- The verdict follows the rules above.
- A next test is always given.

## Deliverable
```json
{ "product": "", "segment": "", "period": "",
  "signals": [{ "signal": "", "metric": "", "value": 0, "threshold": 0, "basis": "verified", "source": "" }],
  "verdict": "fit", "next_test": "" }
```

## Failure handling
With no verified signals, return `not_yet_measurable` and the measurements needed; never guess a value.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`product-market-fit`).
