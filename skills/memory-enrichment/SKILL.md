---
name: memory-enrichment
description: Proposes additions to existing memory items (tags, links, summaries, sources), each with evidence, for review without overwriting anything. Use when memory items are thin, untagged or missing their sources.
metadata:
  atlas-version: "1.0.0"
  atlas-category: knowledge
---

# Memory enrichment

## Purpose
Make existing memory easier to find and trust by proposing missing tags, links, summaries and
sources. Every proposal is reviewed; nothing is overwritten.

## Inputs
- `items`: memory items to enrich, with their current fields.
- `evidence`: records that support each addition.

## Method
1. For each item, propose additions of kind tags, links, summary or source.
2. Give the evidence for each addition.
3. Keep the item unverified; enrichment never verifies.
4. Never overwrite an existing value; overwrite stays false.

## Quality requirements
- Additions are a valid kind with evidence.
- Verification stays unverified and nothing is overwritten.

## Deliverable
```json
{ "proposals": [{ "item_id": "", "additions": [{ "field": "tags", "value": "", "evidence": "" }],
    "verification": "unverified", "overwrite": false }] }
```

## Failure handling
If no evidence supports an addition, leave it out.

## Safety restrictions
- Propose only; the review queue decides.
- Never lower an item's sensitivity class, and never touch restricted items.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`memory-enrichment`).
