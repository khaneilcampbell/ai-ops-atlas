---
name: presentation-generation
description: Plans a slide deck (numbered slides with short headlines, at most five points each, sourced numbers) for the owner to review before it is rendered. Use when a report, a pitch or a review needs slides.
metadata:
  atlas-version: "1.0.0"
  atlas-category: knowledge
---

# Presentation generation

## Purpose
Make decks that say one thing per slide, with every number traceable, delivered as a PDF by default.

## Inputs
- `topic`: what the deck is for and who sees it.
- `material`: reports, figures and records to draw from.

## Method
1. Number the slides from 1, with no more than 20.
2. Give each slide a headline of 80 characters or fewer that states its point, and at most five points.
3. List every number with its source.
4. Deliver as PDF unless the owner asks for another format.

## Quality requirements
- Slides are numbered 1 to n (at most 20), with headlines of 80 characters or fewer and at most five points.
- Every number has a source, and the format is pdf, pptx or html.

## Deliverable
```json
{ "title": "", "audience": "", "slides": [{ "n": 1, "headline": "", "points": [] }],
  "numbers": [{ "value": "", "source": "" }], "format": "pdf" }
```

## Failure handling
If a number has no source, leave it off the slide and note it for the owner.

## Safety restrictions
- No private details or secrets on slides meant to be shared.
- The owner shares or presents the deck; the skill never sends it.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`presentation-generation`).
