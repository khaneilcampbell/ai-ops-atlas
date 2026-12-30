---
name: mission-decomposition
description: Breaks an objective into at most eight concrete tasks, each with an owner, an input, a done-when test and its dependencies. Use when a mission or goal arrives and someone must decide who does what, in which order.
metadata:
  atlas-version: "1.1.0"
  atlas-category: foundational
---

# Mission planning and task decomposition

## Purpose
Make a mission executable: every task is a known kind of work with an eligible owner and a clear finish line.

## Inputs
- `objective` and the expected `outcome`.
- Atlas work kinds (`src/missions/departments.ts` WORK_KINDS) and who may take each one.
- Approved memory: earlier plans and lessons for similar objectives.

## Method
1. Write the objective and the outcome that would prove it done.
2. List the tasks needed, smallest first. Merge tasks until there are no more than eight.
3. For each task, pick a work kind and an owner who leads or may take that work.
4. Give each task an input (what it starts from) and a done-when (an observable result).
5. Add dependencies only where a task truly needs another task's output. No cycles.
6. Anything that spends, publishes, sends or merges is marked as waiting for Khaneil.

## Quality requirements
- One to eight tasks, with unique keys.
- Every work kind is a real Atlas work kind.
- Every dependency points to a task in the plan, and there are no cycles.
- Every task has a done-when.

## Deliverable
```json
{ "objective": "", "outcome": "",
  "tasks": [{ "key": "", "work_kind": "", "owner": "", "input": "", "done_when": "", "depends_on": [""] }] }
```

## Failure handling
If no eligible owner exists for a needed task, keep the task, leave `owner` empty and say what is missing.
Do not assign it to someone without the skill.

## Safety restrictions
- Never assign a task to an agent that isn't eligible for its work kind.
- Mark anything that spends, publishes, sends or merges as waiting for Khaneil; a plan approves nothing.
- Never add tools, permissions or budgets in a plan; they come from Atlas's grants only.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`mission-decomposition`).
