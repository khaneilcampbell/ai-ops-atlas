---
name: technical-documentation
description: Writes or updates technical documentation for a feature, checked against a named commit and pointing at the real files it describes. Use after a change merges, when docs drift from code or when a new reader needs a guide.
metadata:
  atlas-version: "1.0.0"
  atlas-category: engineering
---

# Technical documentation

## Purpose
Keep docs true to the code: each doc names the commit it was checked against and the files it
describes, so a reader can trust it and a stale doc is easy to spot.

## Inputs
- `subject`: the feature, module or procedure to document.
- `audience`: who reads it (the owner, an engineer, an agent).
- `code`: the files and the commit to check against.

## Method
1. Write for the audience in plain American English.
2. Use at least two sections, each with a heading and a body.
3. Point to real files by repository-relative path.
4. Name the commit you checked the doc against.
5. List open questions in `todos`, never as TODO notes inside the text.

## Quality requirements
- Two or more sections with non-empty bodies.
- Code references are repository-relative paths with no "..".
- The commit is a 7 to 40 character hex id.

## Deliverable
```json
{ "doc": "", "audience": "", "sections": [{ "heading": "", "body": "" }],
  "code_refs": [{ "path": "" }], "verified_against": "", "todos": [] }
```

## Failure handling
If the code contradicts what the doc should say, document the code as it is and list the conflict in todos.

## Safety restrictions
- Never include secrets, keys, internal hostnames or private data in a doc.
- Docs describe; they never grant permissions or change settings.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`technical-documentation`).
