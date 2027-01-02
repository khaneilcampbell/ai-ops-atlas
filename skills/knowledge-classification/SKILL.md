---
name: knowledge-classification
description: Classifies notes and records by competency domain, vault layer (raw, wiki, outputs) and sensitivity, with a reason for each. Use when notes arrive in the vault's raw layer or before knowledge enters approved memory.
metadata:
  atlas-version: "1.0.0"
  atlas-category: knowledge
---

# Knowledge classification

## Purpose
File every piece of knowledge where people and agents will find it, at the right sensitivity, so
private notes never reach outside models and nothing gets lost.

## Inputs
- `items`: notes or records with their titles and text.

## Method
1. Pick one of the twelve competency domains.
2. Pick the layer - raw (as captured), wiki (reviewed knowledge) or outputs (finished work).
3. Pick the sensitivity - shared, internal, private or restricted. When unsure, choose the stricter one.
4. Add up to 8 tags in lowercase-with-dashes and a one-line reason.

## Quality requirements
- Domain, layer and sensitivity are valid values.
- Every item has a reason and at most 8 well-formed tags.

## Deliverable
```json
{ "items": [{ "id": "", "title": "", "domain": "research-intelligence", "layer": "raw",
    "sensitivity": "internal", "tags": [], "reason": "" }] }
```

## Failure handling
If an item can't be read, classify it restricted in raw with the reason.

## Safety restrictions
- Classify only; never move, rename or delete notes without the owner's approval.
- Never lower a sensitivity someone already set.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`knowledge-classification`).
