---
name: interview-preparation
description: Prepares the owner for one interview with likely questions, answer outlines built on real stories, sourced facts about the company and questions to ask. Use once an interview is scheduled.
metadata:
  atlas-version: "1.0.0"
  atlas-category: career
---

# Interview preparation

## Purpose
Walk into an interview ready: the likely questions, honest answers built from real work, the company's
facts straight, and good questions to ask back.

## Inputs
- `role`: the job and the company.
- `stories`: the owner's achievements on record.

## Method
1. List at least five likely questions, each marked behavioral, technical or company.
2. Outline an answer for each; a behavioral answer names the real story it uses.
3. Gather company facts from https pages.
4. Write at least two questions for the owner to ask.

## Quality requirements
- Five or more questions with outlines; behavioral ones name their story.
- Company facts cite https sources.
- Two or more questions to ask.

## Deliverable
```json
{ "role": "", "questions": [{ "q": "", "kind": "behavioral", "answer_outline": "", "story_source": "" }],
  "company_facts": [{ "text": "", "source": "https://" }], "questions_to_ask": [] }
```

## Failure handling
If little is public about the company, say so and focus the prep on the role.

## Safety restrictions
- Never contact the company or interviewers.
- Answers stay truthful; never invent experience.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`interview-preparation`).
