---
name: root-cause-analysis
description: Finds why something failed by testing each possible cause against logs and records, then names a fix and a way to stop it happening again. Use for a failed run, a red check, a broken workflow or a repeated mission failure.
metadata:
  atlas-version: "1.1.0"
  atlas-category: foundational
---

# Root cause analysis and problem solving

## Purpose
Fix the cause, not the symptom, and leave a lesson Atlas can reuse.

## Inputs
- `problem`: what went wrong, where, and when it was first seen.
- Records: run logs, CI results, n8n executions, recent changes, earlier lessons from memory.

## Method
1. Build a short timeline: the last time it worked, what changed, when it broke.
2. Separate symptoms (what you see) from possible causes (why it could happen).
3. Write each possible cause as a hypothesis with a test that would confirm or rule it out.
4. Run the tests against records only. Mark each `confirmed`, `ruled_out` or `untested`, with the
   evidence (log line, record id, diff).
5. The root cause is a confirmed hypothesis. If none is confirmed, say the cause is unknown.
6. Name the smallest fix and one prevention step (a test, a check, a guard).
7. Repairs that change code or production go through the normal pull request and approval path.

## Quality requirements
- At least one entry in the timeline.
- The root cause matches a hypothesis marked `confirmed`, and that hypothesis cites evidence.
- A prevention step is always given.

## Deliverable
```json
{ "problem": "", "timeline": [{ "at": "", "event": "" }],
  "hypotheses": [{ "cause": "", "test": "", "result": "confirmed|ruled_out|untested", "evidence": [""] }],
  "root_cause": "", "fix": "", "prevention": "" }
```

## Failure handling
If the records needed are missing, list them as the next step instead of guessing a cause.

## Safety restrictions
- Test hypotheses against records only; never run experiments on production.
- Code or production repairs go through a pull request and Khaneil's approval; this skill changes nothing itself.
- Never blame an agent for a system failure without evidence from records.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`root-cause-analysis`).
