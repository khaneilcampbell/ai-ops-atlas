# Agent tools (ATLAS-AGENT-DEV-001)

Each folder is one deterministic Python tool an agent can use once it is registered in
`catalog/skills/skills.yaml` as `kind: tool`, with its sha256 pinned. Code here runs only through
`ops/tool-sandbox/` (no network, no secrets, no files, hard limits). Layout per tool:

- `tool.py`: one `run(data)` function, standard library only (checked by `ops/tool-sandbox/checker.py`)
- `schema.json`: input and output shape
- `evals/runs.json`: the regression set; every case must still pass before a new version is promoted
- `test_tool.py`: runs the tool through the real sandbox (CI Security job)

| Tool | For | Status |
| --- | --- | --- |
| `price-evidence` 1.0.0 | Leila, product research (`research.product_intelligence` niche_scout, market_analysis) | Built and tested; not registered, so no agent can use it yet (step 4 needs Khaneil's OK) |
