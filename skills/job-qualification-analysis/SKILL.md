---
name: job-qualification-analysis
description: Compares one job's requirements with the owner's proven experience, requirement by requirement with evidence, and rates the fit. Use before applying to a role or tailoring a resume for it.
metadata:
  atlas-version: "1.0.0"
  atlas-category: career
---

# Job qualification analysis

## Purpose
Say honestly how well the owner fits a role: each requirement met, partly met or missing, backed by
real experience, so effort goes to roles worth applying for.

## Inputs
- `role`: the job posting.
- `experience`: the owner's verified experience, projects and certifications.

## Method
1. Split the posting into requirements, each marked must or nice.
2. Mark each met, partial or missing; met and partial need evidence from the owner's record.
3. Count musts met (only "met" counts).
4. Fit: strong when every must is met; stretch when one must is not met; weak otherwise.

## Quality requirements
- Met and partial requirements have evidence.
- Counts and fit follow the rule.

## Deliverable
```json
{ "role": "", "requirements": [{ "text": "", "kind": "must", "met": "met", "evidence": "" }],
  "must_met": 0, "must_total": 0, "fit": "strong", "next_steps": [] }
```

## Failure handling
If the posting lists no clear requirements, say so and rate fit from the job title only as weak.

## Safety restrictions
- Never overstate experience; missing stays missing.
- Keep private details out of anything meant to be shared.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`job-qualification-analysis`).
