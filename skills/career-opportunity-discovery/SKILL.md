---
name: career-opportunity-discovery
description: Finds open roles that fit the owner's goals from live job pages, scores each match with a reason, and never applies. Use for the weekly job search or when the owner asks what roles are open.
metadata:
  atlas-version: "1.0.0"
  atlas-category: career
---

# Career opportunity discovery

## Purpose
Bring the owner a short list of real, current roles worth a look, each with its page, its date and why
it fits, so the search takes minutes instead of hours.

## Inputs
- `profile`: target roles, locations, salary floor and skills (approved memory).
- `query`: what to search for this time.

## Method
1. Search live job pages; keep roles posted in the last 30 days.
2. Record title, company, the https page, posting date and location.
3. Record salary only when the page shows it, with its basis; otherwise unknown.
4. Score the match from 0 to 100 against the profile and say why in one line.
5. Remove duplicates of the same page. Never apply; applications_sent stays 0.

## Quality requirements
- Every role has an https page, a posting date and a reason.
- No duplicate pages; scores are 0 to 100.
- Nothing is applied to.

## Deliverable
```json
{ "query": "", "roles": [{ "title": "", "company": "", "url": "https://", "posted": "YYYY-MM-DD", "location": "",
    "salary": { "value": null, "basis": "unknown", "source": "" }, "match_score": 0, "why": "" }],
  "applications_sent": 0, "gaps": [] }
```

## Failure handling
If no role fits, return an empty list and a gap suggesting a wider search.

## Safety restrictions
- Never apply, message a recruiter or create accounts; the owner does.
- Keep the owner's contact details and salary history out of the output.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`career-opportunity-discovery`).
