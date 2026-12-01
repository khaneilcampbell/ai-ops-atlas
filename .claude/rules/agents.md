---
paths:
  - "catalog/**"
  - "ops/**"
  - "src/registry/**"
  - "src/manage/**"
  - "src/automations/**"
---
# Agents and automations

- Keep the dashboard tabs current (CLAUDE.md): status, trigger, last_run, history and n8n links in
  the agent's `catalog/*.yaml` entry must match what is live. `src/catalog/dashboardData.test.ts`
  guards it. Record only what is on `main` and verified.
- No continuous agent loops. Plain code, schedules and webhooks do the routine work; a model is
  called only for validation or a real decision. Pick the cheapest model that can do the job:
  Haiku to classify or extract, Sonnet to summarise, rank or review, Opus only to write code or
  specs or make critical decisions.
- Agents that call a model keep a spend cap and fail closed when it is reached.
- Agents never merge, approve or enable auto-merge.
- `src/manage/agents.json` is compiled into the Rust app (include_str!), so changing it runs the
  Rust checks.
