---
name: portfolio-development
description: Chooses and writes up portfolio projects (problem, role, outcomes with evidence) and keeps private content out of anything public. Use when preparing a portfolio, a GitHub profile or project write-ups for a job search.
metadata:
  atlas-version: "1.0.0"
  atlas-category: career
---

# Portfolio development

## Purpose
Show the owner's best work in a way an employer can check: each project's problem, the owner's role
and outcomes with evidence, and nothing private on public pages.

## Inputs
- `projects`: candidate projects and their repositories.
- `audience`: the roles the portfolio targets.

## Method
1. Pick the projects that best prove the target roles.
2. For each, write the problem, the owner's role and outcomes, each outcome with evidence.
3. Mark whether the project is public; a public project must contain no private content.
4. Name one featured project from the list.

## Quality requirements
- Every project has an https link, a problem, a role and evidenced outcomes.
- Public projects contain no private content.
- The featured project is in the list.

## Deliverable
```json
{ "projects": [{ "name": "", "repo_url": "https://", "problem": "", "role": "",
    "outcomes": [{ "text": "", "evidence": "" }], "public": true, "contains_private": false }],
  "featured": "" }
```

## Failure handling
If a project can't be shown without private content, keep it private and describe it in words only.

## Safety restrictions
- Never publish anything; the owner reviews and publishes.
- No secrets, client data, private vault notes or personal details in public text.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`portfolio-development`).
