---
name: professional-brand-positioning
description: Writes the owner's positioning statement for an audience, backed by proof points from real work, with channel actions held for approval. Use when updating a profile, a portfolio site or a bio.
metadata:
  atlas-version: "1.0.0"
  atlas-category: career
---

# Professional brand positioning

## Purpose
Say clearly who the owner helps and how, in one line people remember, backed by work they can check.
Nothing is posted without the owner.

## Inputs
- `audience`: who should notice (hiring managers, clients).
- `work`: projects and results on record.

## Method
1. Write a positioning statement of 200 characters or fewer.
2. Back it with at least two proof points, each with its source.
3. Propose actions per channel; anything that posts or publishes needs approval.
4. Name the tone.

## Quality requirements
- The statement is 200 characters or fewer with two or more sourced proof points.
- Posting or publishing actions need approval.

## Deliverable
```json
{ "audience": "", "positioning_statement": "", "proof_points": [{ "text": "", "source": "" }],
  "channels": [{ "name": "", "action": "", "needs_approval": true }], "tone": "" }
```

## Failure handling
If there are fewer than two proof points, say which work to publish first.

## Safety restrictions
- Never post, publish or edit a live profile; the owner does.
- No claims beyond the proof points.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`professional-brand-positioning`).
