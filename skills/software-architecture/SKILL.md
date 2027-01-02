---
name: software-architecture
description: Writes a short architecture decision for a change (options, the choice, where the data lives, new modules and how to roll back) that extends existing code instead of copying it. Use before adding a module, a store, a route or a service.
metadata:
  atlas-version: "1.0.0"
  atlas-category: engineering
---

# Software architecture

## Purpose
Make each structural change once and in the right place: extend the existing source of truth, keep
screens and logic apart, and know how to undo it before writing code.

## Inputs
- `change`: what needs to be built and why.
- `architecture`: the project's architecture notes and the modules that already exist.

## Method
1. Name the existing source of truth the change extends. Never add a second store, list or client for the same data.
2. Compare at least two options with pros and cons; choose one.
3. List any new module with its path and why an existing one can't hold it.
4. Check import direction - screens may import logic, logic never imports screens - and say whether it holds.
5. Write the consequences and the rollback.

## Quality requirements
- At least two options, and the choice is one of them.
- The source of truth is named; every new module says why it is needed.
- Import direction holds and a rollback is written.

## Deliverable
```json
{ "decision": "", "context": "", "source_of_truth": "",
  "options": [{ "name": "", "pros": [], "cons": [] }], "chosen": "",
  "new_modules": [{ "path": "", "why": "" }], "imports_ok": true,
  "consequences": [], "rollback": "" }
```

## Failure handling
If the source of truth is unclear, stop and ask; do not design around a guess.

## Safety restrictions
- Design only; writing code, merging or deploying is a separate, reviewed step.
- Never weaken a guard test or a permission check to make a design fit.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`software-architecture`).
