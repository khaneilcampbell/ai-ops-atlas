# Agent Intelligence & Capability Architecture

A read-only assessment of the whole Atlas workforce, made on 2026-12-06: what every agent can actually
do today, the evidence for it, and how to make the workforce more capable. Nothing in Atlas, n8n,
GitHub or the database was changed to make it.

| File | What it is |
|---|---|
| `Atlas-Agent-Intelligence-Architecture.pdf` | The report: summary, organization, heatmap, readiness, collaboration, scenarios, architecture, objectives, gaps, roadmap and one intelligence card per agent |
| `Atlas-Agent-Capability-Matrix.csv` | 23 agents × 17 capabilities (Verified, Partial, Configured, Blocked, None) |
| `Atlas-Agent-Intelligence-Registry.json` | Every agent's full record, metrics and the 58 automations with their run evidence |
| `improvement-roadmap.md` | The prioritized roadmap (also in the PDF) |
| `diagrams/*.dot`, `*.svg` | Editable Graphviz sources and their SVGs; the heatmap SVG is drawn by `build.py` |
| `source/` | `intel.py` (the assessment), `evidence.json` (the production snapshot), `build.py`, `build_pages.py`, `report.css`, `render.mjs` |

## How the statuses were decided

Only production records count: `atlas.agent_runs` in the Atlas database, mission handoffs, n8n
executions and n8n Agent sessions, and GitHub runs. Catalog labels and map animation are not evidence.
Each card lists the evidence it rests on; anything that could not be checked says so. Names, titles,
teams, buildings, autonomy, tools, inputs, outputs and owned automations are read from
`catalog/*.yaml`, `src/catalog/essentialRoles.ts` and the map inventory, so they stay in step with main.

## Rebuild

```sh
npm run inventory                     # optional: refresh buildings (ATLAS_INVENTORY_OUT=... then copy into source/map-inventory-snapshot.json)
python3 docs/agent-intelligence-architecture/source/build.py
node docs/agent-intelligence-architecture/source/render.mjs   # CHROMIUM=/path/to/chrome if Playwright's own browser is missing
```

Needs Python 3 with PyYAML, Graphviz (`dot`), poppler (`pdftotext`, `pdfinfo`) and the Inter font.
To reassess, update `source/evidence.json` from fresh read-only queries and the judgments in `source/intel.py`.
