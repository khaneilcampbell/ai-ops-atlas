---
name: knowledge-conflict-resolution
description: Resolves memory items that contradict each other by fixed rules (newest verified wins, otherwise the owner decides) and deletes nothing. Use when two memories disagree or a review flags a conflict.
metadata:
  atlas-version: "1.0.0"
  atlas-category: knowledge
---

# Knowledge conflict resolution

## Purpose
Settle contradictions in memory the same way every time: the newest verified item wins, both stay
when they are both true, and anything unclear goes to the owner. Nothing is deleted.

## Inputs
- `conflicts`: groups of two or more items on the same topic with their claims, sources, dates and verification.

## Method
1. For each conflict, choose: keep_newest_verified when at least one item is verified, keep_both when both can be true, needs_owner when none is verified.
2. With keep_newest_verified, keep the newest verified item.
3. Give the reason.
4. Never delete; the losing item is marked for review, and deleted stays empty.

## Quality requirements
- Each conflict has two or more items and a valid resolution with a reason.
- keep_newest_verified keeps the newest verified item; with nothing verified the owner decides.
- Nothing is deleted.

## Deliverable
```json
{ "conflicts": [{ "topic": "", "items": [{ "id": "", "claim": "", "source": "", "date": "YYYY-MM-DD", "verified": true }],
    "resolution": "keep_newest_verified", "kept": "", "reason": "" }], "deleted": [] }
```

## Failure handling
If dates are missing, use needs_owner.

## Safety restrictions
- Never delete or merge memory; propose and let the review queue act.
- Restricted items are never read.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`knowledge-conflict-resolution`).
