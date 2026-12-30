# Shared capabilities and the tool loop (ATLAS-FACTORY-002)

Khaneil's brief, 2026-12-26: improve agents together through shared, executable capabilities instead of
engineering each agent from scratch. Builds on the Agent Spec ([factory.md](factory.md)).

## What exists, checked 2026-12-26

| Area | What is there | State |
| --- | --- | --- |
| Capabilities | 28 in `CAPABILITIES` (`src/intelligence/capabilities.ts`) | 2 verified by a checked run (`intelligence.gemini_free`, EVAL-002 exec 3737; `career.assess`, n8n exec 3762), 25 configured (a handler, no checked run on record), 1 with no handler (`shop.publish`, never from Atlas) |
| Skills | 64 in `catalog/skills/skills.yaml` | 2 run as code (`knowledge-synthesis`, `profitability-modeling`), 12 approved methods some agent holds the tools for but no runner sends to a model yet, 50 planned |
| Tool loops | Andre's `OPS_TOOLS` (`server/runtime/opsTools.ts`), Leila's Serper search (`server/runtime/webSearch.ts`) | Each built for one agent; same ideas (site runs tools, bounded steps, fixed feedback) written twice |
| Fixed sequences | EVAL-002 runner (`ops/eval/eval002/n8n/01-gather.js`), n8n step runner, Mission Orchestrator, career.assess (PR #844) | Agents get a context someone pre-picked; they can't ask for more or less |
| Model paths | n8n step runner, intelligence gateway, free Gemini infer, crew infer | Four ways to call a model, each with its own caps |
| MCP connectors | Claude-assisted only (`docs/integrations/connector-intelligence.md`) | Not agent tools; never copied into Atlas |

Duplicated across agents: web search in four forms (`research.web_search` in n8n, `intelligence.research`
in the gateway, `research.opportunity_report` in the Executive workflow, Serper on the site with no
capability of its own), public page reading in three (`web.extract` Firecrawl, the EVAL-002 runner's own
fetches, the crew runtime's mission-page reads), and two hand-built tool loops.

## The reusable architecture

```
objective ─▶ runToolLoop (src/intelligence/toolLoop.ts)
               │ discoverTools: only tools whose capability AGENT_GRANTS gives the agent (authorize())
               │ each step: decider answers { tool | calls[≤3] | final | escalate }
               │ Atlas runs the tools, keeps observations O1..., repeats return the stored one
               │ bad answers get fixed feedback words; budgets: steps, bad answers, each tool's calls
               │ final answer → caller's checks (every claim traced to an observation) → package
               ▼
        tools declare their capability ─▶ research.public_sources (src/intelligence/publicSources.ts)
                                           job_boards · read_posting · read_page (domains scoped per mission)
```

- **Permissions live outside the model.** The decider never sees a tool the agent isn't granted, and a
  batch with one unauthorized call runs nothing. An agent with none of the required tools escalates
  before the first model call.
- **Capability contracts are derived** (`src/intelligence/capabilityContracts.ts`): purpose, inputs,
  outputs, handler, state, authorized agents, dependencies, cost limit, risk, approvals, competency tests
  (`TOOL_LICENSES`) and the skills that use it. The only new data is each capability's domain
  (`DOMAIN_OF`, one of the brief's nine) and `VERIFIED_BY`, which lists a run only after it was read.
- **Descriptive vs executable skills:** `skillExecution()` reports code runner, model instructions,
  instructions only or planned.

## The pilot: Grace's opportunity research

`src/career/opportunityResearch.ts`. Grace searches the allow-listed boards, reads the postings she ranks
(required and preferred split by the posting's own headings, plain-code flags for advanced-degree and
new-grad tracks), reads Khaneil's public portfolio pages, and submits a package. `checkPackage` rejects any
listing she didn't read, any requirement id not in that posting, any match without a portfolio page Atlas
read, a flagged role rated strong, contact details, or a claim that something was applied for or sent.
Leila and Andre reuse the same toolkit with their own page domains once they hold `research.public_sources`.

Offline evidence (`src/career/opportunityResearch.test.ts`, real public data from EVAL-002 day 5, exec 3737;
scripted answers in place of the model):

| Measure | EVAL-002 fixed sequence (live, day 5) | Shared loop (offline, same data) |
| --- | --- | --- |
| Model calls | 1 | 4 (search, read postings, read portfolio, answer) |
| Context sent | 19,802 chars in one call (5,380 tokens) | 23,981 chars over 4 calls; largest 11,905 |
| Sources fetched | 9 (6 boards, 3 pages) every run | 8 (each board once, 2 of 3 pages) |
| Postings the agent sees in full | 9 pre-picked, cut at 1,100 chars | the 3 she ranks |
| Requirement labels | none (raw text); day 5 stated preferred as required | R/P/U ids from the posting; labels come from Atlas |
| Wrong-track roles | day 5 ranked a Master's/PhD new-grad role first; a recruiter role was shown | flagged by plain code; a flagged role can't be rated strong; recruiters left out |
| Claim checks | after the run, by the grader | before the package is accepted; one fix allowed, then escalation |
| Tool selection accuracy | n/a (no choice) | 100% of needed tools, none extra (scripted, so this proves the scoring, not the model) |
| Cost | $0 (free Gemini) | $0 tools; 4 free Gemini requests a run against Grace's 6 a day |

Not measured yet, and why: mission completion, live tool selection accuracy, latency and manual
intervention need a live run with a real model, which needs Khaneil's authorization.

## Prioritized backlog

1. **Live decider** for the loop through the free Gemini gateway (one `tool_step` answer shape), then one
   live Grace run with Khaneil's OK. Grace's Gemini cap (6 a day) fits one run.
2. **Move Andre's and Leila's loops** onto `runToolLoop` (their tools become `ToolSpec`s; the site keeps
   running them), deleting the per-agent loop code. Coordinate with the cloud runtime thread.
3. **Instruction builder (F-4):** send approved SKILL.md methods with each step, so the 12
   instruction-only skills actually run.
4. **Career records as tools:** the job feed and confirmed facts behind `career.assess` (PR #844) as loop
   tools, so the package can cite them too.
5. **Grant `research.public_sources`** to Leila (marketplace domains) and Andre: a permission change for
   Khaneil.
6. **Record verified runs** in `VERIFIED_BY` from run records, so "configured" turns into "verified" only
   with evidence.
7. **A data analysis tool** (tables and charts as code), the one domain with no tool beyond model calls.
