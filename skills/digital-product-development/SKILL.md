---
name: digital-product-development
description: Plans and tracks a digital product (files, formats, license, acceptance checks) from idea to launch-ready, without publishing it. Use when a product has been chosen and needs to be built, or to check whether it is ready to list.
metadata:
  atlas-version: "1.0.0"
  atlas-category: business
---

# Digital product development

## Purpose
Get a chosen digital product to launch-ready with nothing forgotten: every file made, every
acceptance check met with evidence, and a license stated. Publishing stays with the owner.

## Inputs
- `product`: the chosen product, its audience and the problem it solves.
- `deliverables`: the files the buyer receives.
- `acceptance`: the checks the product must pass (sizes, print test, spelling, license).

## Method
1. List every deliverable with its file name, format and status (planned, draft or ready).
2. For each acceptance check, record whether it is met and the evidence (file checked, test print).
3. State the license the buyer gets.
4. Mark launch_ready only when every deliverable is ready and every check is met with evidence.
5. Never publish; `publish` stays false.

## Quality requirements
- At least one deliverable and one acceptance check.
- Launch-ready only when everything is ready and every check is met with evidence.
- A license is stated and publish is false.

## Deliverable
```json
{ "name": "", "audience": "", "problem": "",
  "deliverables": [{ "file": "", "format": "", "status": "ready" }],
  "acceptance": [{ "criterion": "", "met": true, "evidence": "" }],
  "license": "", "launch_ready": false, "publish": false }
```

## Failure handling
If a check can't be run, mark it not met with the reason as evidence and keep launch_ready false.

## Safety restrictions
- Never publish, list or price the product; the owner does.
- Use only fonts, images and data the business is licensed to sell.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`digital-product-development`).
