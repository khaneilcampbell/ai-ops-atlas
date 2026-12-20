# Claude steps for agents that had no model

One capped Claude call inside an n8n workflow, for four agents that only ran fixed rules before
(Khaneil's pick, 2026-12-06). Each step sends facts the workflow already gathered, gets back JSON
that matches a schema, and adds one Markdown file to the Atlas Output Library.

| Agent | Workflow (n8n) | Model | When | Cap a run | Output Library file |
|---|---|---|---|---|---|
| Connor Walsh (`soc-detection-lead`) | Connor Walsh · Security Sheet `ArdLbnah1KgzAh7B` | Haiku 5.5 | Daily 7am | $0.01 | `soc-detection-lead:security-triage` |
| Nadia Ferreira (`market-research`) | Nadia · Tech accessories price watch `cXim3QOlgozbm4VW` | Haiku 5.5 | Mondays 8am | $0.01 | `market-research:price-facts-for-leila` |
| Andre Thompson (`benjaire-ops-monitor`) | Andre · Monthly Benjaire memo `zI5apjqCBHhLvyVM` | Sonnet 5.5 | 1st, 9am | $0.15 | `benjaire-ops-monitor:monthly-memo` |
| Elijah Brooks (`development-hub-lead`) | Elijah · Monthly learning plan `hIwXrgcTYXrs3fon` | Sonnet 5.5 | 1st, 9:30am | $0.15 | `development-hub-lead:learning-plan` |

All four were published in n8n on 2026-12-06 with Khaneil's OK. Test runs that day cost about $0.024 in all.

## Rules every step keeps

- **Spend cap.** The request is built in code; if its worst-case estimate is over the step's cap, Claude is
  not called. Nothing to look at (no open alerts, no orders, no gaps, no prices) also skips the call at $0.
- **Fails closed.** A non-200 answer, a refusal, a cut-off answer or non-JSON leaves the Claude part out of
  the file and says why; the rest of the workflow runs as before.
- **No personal data.** Andre sends counts only (no buyer names, emails or inquiry messages). Elijah sends
  role, company, status and missing requirements only (never a resume). Tests check both.
- **Cost is recorded.** Each call posts its tokens and cost to `/api/hooks/usage`, so the Usage tab shows it.
- **Key.** The n8n credential "Anthropic (Benjaire)" (workspace benjaire-flow, $5 a month). It expires
  2026-12-28; paste a new key from that workspace into the same credential before then.
- **Suggests only.** Connor's triage can suggest an incident; nothing is opened automatically.
- **Test-file secrets.** A secret alert whose file is a test file (`*.test.ts`, `tests/`, `fixtures/`, `*_test.go`...) is
  marked as a likely placeholder. Connor says to check the value and close it as "Used in tests", never to rotate it,
  and doesn't suggest an incident for it (Dec 20: the fake Google key in `gemini.test.ts`). A secret anywhere else
  stays urgent. The n8n node `Build Security Tables` records the path from GitHub's `first_location_detected`, never the value.

## Files

- `engine.cjs`: the shared code and each agent's section (prompt, schema, facts, file). The tests run it.
- `build-n8n.mjs`: prints the n8n Code node code. `node ops/claude-steps/build-n8n.mjs "Write memo"`
  prints one node; with no name it lists node sizes.
- `build-sdk.mjs`: writes `ops/n8n/andre-benjaire-memo.sdk.js` and `ops/n8n/elijah-learning-plan.sdk.js`.
- `engine.test.mjs`: `npx vitest run ops/claude-steps`.

## Changing a step

Edit `engine.cjs`, run the tests, then paste the printed code into the n8n node (MCP `update_workflow`,
`setNodeParameter` path `/jsCode`) and publish in n8n. Connor's `Library Entry` node gets one extra block
from `connorLibraryEntry()` so the triage file goes out with the security data.

The Output Library hook takes a catalog project id in `source.project` (for example `benjaire-site`); the
usage hook takes the GitHub `owner/name`.
