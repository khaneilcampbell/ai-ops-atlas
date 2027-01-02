---
name: professional-skills-assessment
description: Rates the owner's professional skills from 1 to 5 using evidence from real work, and lists the gaps to a target level. Use before a job search, a learning plan or a performance review.
metadata:
  atlas-version: "1.0.0"
  atlas-category: career
---

# Professional skills assessment

## Purpose
Know where the owner really stands: each skill's level backed by work that proves it, and the gaps
that matter for the next role. Self-rating alone never counts.

## Inputs
- `skills`: the skills to assess.
- `evidence`: projects, pull requests, certifications and results on record.
- `target`: the level each skill needs for the next role.

## Method
1. Rate each skill from 1 (aware) to 5 (expert) as a whole number.
2. A level of 3 or more needs at least one piece of sourced evidence.
3. For each skill below its target, add a gap with the current and target level.
4. Mark self_rated false; the rating comes from evidence, not opinion.

## Quality requirements
- Levels are whole numbers from 1 to 5; 3 and up have sourced evidence.
- Gaps aim higher than the current level and match the skill's rating.

## Deliverable
```json
{ "skills": [{ "name": "", "level": 1, "evidence": [{ "text": "", "source": "" }] }],
  "gaps": [{ "skill": "", "current": 1, "target": 3 }], "self_rated": false }
```

## Failure handling
Without evidence for a skill, rate it 2 at most and say what would prove more.

## Safety restrictions
- Never inflate a level; ratings stay private unless the owner shares them.
- Ratings never change an agent's permissions.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`professional-skills-assessment`).
