---
name: threat-modeling
description: Models the threats to a system or feature using STRIDE (assets, entry points, likelihood, impact, mitigation), with any accepted risk recorded as the owner's decision. Use before building a feature that touches secrets, money, outside services or agent permissions.
metadata:
  atlas-version: "1.0.0"
  atlas-category: security
---

# Threat modeling

## Purpose
Find how a feature could be attacked before it ships, and make sure every serious threat has a
mitigation or the owner's explicit acceptance.

## Inputs
- `system`: the feature or system and its data flows.
- `assets`: what must be protected.

## Method
1. List the assets and entry points.
2. For each threat, give its STRIDE letter (S, T, R, I, D or E), the asset and entry point it hits, and likelihood and impact (low, medium, high).
3. Give each threat a mitigation, or mark it accepted only with the owner as the one who accepted it.
4. A high-likelihood, high-impact threat is never left open without a mitigation.

## Quality requirements
- Threats name listed assets and entry points and a STRIDE letter.
- Accepted threats name the owner; high and high threats have a mitigation.

## Deliverable
```json
{ "system": "", "assets": [], "entry_points": [],
  "threats": [{ "id": "", "stride": "T", "asset": "", "entry_point": "", "likelihood": "medium",
    "impact": "high", "mitigation": "", "status": "open", "accepted_by": "" }] }
```

## Failure handling
If the data flow is unknown, model only what is known and list the rest as an open question.

## Safety restrictions
- Model only; never test attacks against live systems.
- Only the owner accepts a risk.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`threat-modeling`).
