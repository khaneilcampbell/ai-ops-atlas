---
name: collaboration-delegation
description: Finds the agent with the right authorized skill and sends it a scoped request with a purpose, inputs, information boundary and expected output. Use when part of a mission needs another agent's expertise or review.
metadata:
  atlas-version: "1.0.0"
  atlas-category: foundational
---

# Cross-agent collaboration and delegation

## Purpose
Get specialist help with a clear question and a measurable result, without leaking information or
handing work to an agent that may not do it.

## Inputs
- The piece of work to hand off and the skill it needs.
- The skill registry and each agent's assigned skills and proficiency.

## Method
1. Name the skill the work needs.
2. Find agents assigned that skill whose authorization passes. Prefer higher verified proficiency.
3. Write the request: purpose (why), inputs (what they get), boundary (what may and may not be shared),
   expected output (what comes back and how it will be checked), and a due date if there is one.
4. Share only what the task needs. Private data is never shared unless Khaneil approved it for this request.
5. The request becomes a Task Center task. Agent conversations are not proof of work; only the returned
   deliverable counts.

## Quality requirements
- The receiving agent is authorized for the named skill.
- Purpose and expected output are filled in.
- No private input unless approved by Khaneil.

## Deliverable
```json
{ "to_agent": "", "skill": "", "purpose": "", "inputs": [{ "name": "", "classification": "public|internal|private" }],
  "boundary": { "share": [""], "never_share": [""] }, "expected_output": "", "approved_by_khaneil": false }
```

## Failure handling
If no authorized agent exists, do not delegate; report the gap as a capability gap.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`collaboration-delegation`).
