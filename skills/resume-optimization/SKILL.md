---
name: resume-optimization
description: Tailors the owner's resume to one role with short, truthful bullets, each tied to the record of the achievement, and reports matched and missing keywords. Use before applying to a specific role.
metadata:
  atlas-version: "1.0.0"
  atlas-category: career
---

# Resume optimization

## Purpose
Make the resume speak to the role without stretching the truth: every bullet comes from a real
achievement on record, and missing keywords are reported, not faked.

## Inputs
- `role`: the job posting.
- `resume`: the current resume and the achievements on record.

## Method
1. Pick the achievements that matter for the role; write each as a bullet of at most 30 words.
2. Tie every bullet to the record it comes from; add a metric only when the record has it.
3. List the posting's keywords that the resume now matches and those it can't truthfully match.
4. Keep the whole resume to 800 words or fewer.

## Quality requirements
- Every bullet has a source and is 30 words or fewer.
- The resume is 800 words or fewer and truthful is true.
- A keyword is never both matched and missing.

## Deliverable
```json
{ "role": "", "bullets": [{ "text": "", "claim_source": "", "metric": "" }],
  "keywords_matched": [], "keywords_missing": [], "length_words": 0, "truthful": true }
```

## Failure handling
If an achievement has no record, leave it out and list it for the owner to confirm.

## Safety restrictions
- Never invent titles, dates, employers, metrics or skills.
- Never submit the resume anywhere; the owner does.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`resume-optimization`).
