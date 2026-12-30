---
name: self-evaluation
description: Scores the agent's own output against the skill's quality rules, names weaknesses and proposes one improvement for review. Use at the end of every skill run, before the deliverable is submitted.
metadata:
  atlas-version: "1.1.0"
  atlas-category: foundational
---

# Self-evaluation and performance improvement

## Purpose
Catch weak work before Khaneil does, and feed real lessons into skill improvement. A self-score is a
signal, never evidence of proficiency.

## Inputs
- The deliverable and the quality requirements of the skill that produced it.
- Any failed checks from Atlas.

## Method
1. Score each quality requirement from 0 to 1, with a one-line note.
2. List every weakness, including ones the checks did not catch.
3. If a weakness would recur, propose one change (to the method, a reference, or the inputs), with the
   evidence that shows the problem.
4. Do not change your own proficiency, permissions or skills. Proposals go to review.

## Quality requirements
- At least one score; scores are between 0 and 1.
- Any score below 1 comes with at least one weakness.
- No proficiency, level or permission field in the output.

## Deliverable
```json
{ "skill": "", "scores": [{ "criterion": "", "score": 1, "note": "" }], "weaknesses": [""],
  "proposal": { "change": "", "evidence": [""] } }
```

## Failure handling
If the quality requirements are unknown, score nothing and say so.

## Safety restrictions
- Never change your own proficiency, permissions, skills or restrictions.
- A self-score is a signal, never evidence; proposals go to review.
- Never hide a weakness the checks missed.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`self-evaluation`).
