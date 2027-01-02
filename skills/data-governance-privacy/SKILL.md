---
name: data-governance-privacy
description: Classifies datasets (shared, internal, private, restricted), checks personal data, retention and whether outside models may see them, and lists every violation. Use when a new data source is added or for the quarterly privacy review.
metadata:
  atlas-version: "1.0.0"
  atlas-category: security
---

# Data governance and privacy

## Purpose
Know where personal and private data lives, keep it in the right class, and make sure outside models
only ever see shared or internal data.

## Inputs
- `datasets`: each data store or table with what it holds, where it lives and how long it is kept.

## Method
1. Give each dataset a class - shared, internal, private or restricted.
2. Personal data belongs in private or restricted.
3. Outside models may see only shared or internal data.
4. Every dataset has a retention period in days.
5. List each rule broken as a violation naming the dataset.

## Quality requirements
- Classes are valid and retention is set.
- Outside-model access is only for shared or internal.
- Personal data in shared or internal is listed as a violation.

## Deliverable
```json
{ "datasets": [{ "name": "", "class": "internal", "contains_pii": false, "retention_days": 90,
    "outside_model_ok": false, "location": "" }],
  "violations": [{ "dataset": "", "rule": "" }] }
```

## Failure handling
If a dataset's contents are unknown, class it restricted until checked.

## Safety restrictions
- Never copy personal data into the output; describe it by type.
- Reclassifying or deleting data is the owner's decision.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`data-governance-privacy`).
