# Multi-provider intelligence gateway

Phase 1, step 1 (Khaneil approved the plan on 2026-12-08). Pilot agents call Claude or GPT from n8n,
and Atlas decides first whether each call may happen. Keys live only in n8n credentials, so no key is in
the app, the web build or this repository. ChatGPT Plus is not part of this: it has no API, and Atlas
never automates chatgpt.com or reuses a login.

## How a call goes

1. The n8n Code node builds a reservation with `reserveBody()` (`ops/intelligence-gateway/gateway.cjs`)
   and posts it to `POST /api/hooks/intelligence/reserve` with the gateway key.
2. The site (`server/intelligence/gateway.ts`) runs these checks in order and writes one audit row:
   - the emergency stop (`server/opsControl.ts`)
   - the agent is in the pilot and holds the mode's capability (`AGENT_GRANTS`)
   - confidential or restricted data never goes to an outside model
   - the mode's call and search limits, and the agent's runs today
   - the provider is switched on (Pages variable) and not switched off in Atlas
   - the routed model and the call's worst-case estimate are under the call cap
   - the provider's month total is under the Atlas stop, and the agent's under its own budget
3. If allowed, n8n calls the provider (`providerRequest()`), reads the answer (`readAnswer()`), retries
   once only on 429 or 5xx that isn't a spend limit (`shouldRetry()`), and posts `reportBody()` to
   `/api/hooks/intelligence/report`. The report prices the call and adds it to the API Usage tab.

If the site can't be reached, the key is wrong, or any check can't be read, no model is called.

## Where the rules live

| What | Where |
|---|---|
| Providers, models, list prices, modes, budgets, pilot agents | `src/intelligence/providers.ts` |
| Tiers and model choice | `src/intelligence/routing.ts` (reads prices from providers.ts) |
| Which agent may use which mode | `src/intelligence/capabilities.ts` (`intelligence.*`) |
| Prices on the n8n side | `ops/intelligence-gateway/gateway.cjs` (a test keeps them equal) |
| OpenAI cap in Finance | `src/finance/caps.ts` (`openai-atlas-agents`) |

## Budgets

- OpenAI (minimal use, Khaneil 2026-12-15; Claude only from 2026-12-09 until then): $5 hard limit on the
  OpenAI project, Atlas stops at $4 because the platform's enforcement lags. Claude is first for every agent
  with a Claude share, so GPT runs as the fallback and as the other provider in validation runs.
- Anthropic: gateway Claude calls share Benjaire's n8n key (workspace benjaire-flow, $5 a month, also used by Flow intake and the four Claude steps), so the gateway stops its own Claude calls at $2.50. That key expires 2026-12-28.
- Per agent each month (Anthropic / OpenAI): Executive $0.50 / $1, Nadia $1.25 / $0.75, Grace $0.25 / $0.50,
  Elijah $0.25 / $0.75, Daniel none / $0.25, Eleanor none / $0.25 (Daniel and Eleanor: two runs a day).
- Per call: $0.02 light, $0.10 advanced, $0.15 frontier. Four runs per agent a day.
- Open reservations count at their estimate until reported. Dry runs (`live: false`) run every check and
  spend nothing.

## Modes

| Mode | Calls a run | Searches | Capability |
|---|---|---|---|
| Independent reasoning | 1 | 0 | `intelligence.reason` |
| Research and learning | 1 | 3 (OpenAI web search) | `intelligence.research` |
| Cross-provider validation | 2 (producer, then blind grader on the other provider) | 0 | `intelligence.validate` |
| Collaborative problem-solving | 3 (draft, critique, revise) | 0 | `intelligence.collaborate` |

## Kill switches

1. Emergency stop in Mission Control: it now stops gateway calls too.
2. Provider switch: `POST /api/ops/providers {provider, enabled: false, reason}` (signed-in page, logged).
3. Pages variable `INTELLIGENCE_OPENAI` / `INTELLIGENCE_ANTHROPIC`: unset means that provider is off.
4. The provider's own hard limit, then revoking the key.

## Memory

- **Before a task:** the workflow posts `prepareBody()` to `/api/hooks/data/memory/prepare` with the agent's
  own data key. `approvedOnly: true` returns only memory Khaneil verified (never unverified or held items),
  within the agent's areas. `memoryContext()` turns it into one redacted `<atlas_data>` block and keeps the
  ids, which the report stores in the audit row.
- **After a task:** the model answers in `FINDINGS_SCHEMA` (finding, confidence, recommendation, sources).
  `findingsToMemory()` files each one through `/api/hooks/data/memory` as **operational, unverified**
  memory, tagged `gateway`, `confidence-*`, `provider-*`, `mode-*` (and `validated-*` after a cross-provider
  check, which lowers confidence when the grader disagreed). A source URL the web search never returned
  isn't trusted: that finding is filed against the run instead. Findings show in the Memory Intelligence
  Center review queue, and only Khaneil can verify one.
- Each pilot agent has its own data key (`server/data/policy.ts`, id = catalog id). Memory only: no record
  tables, so goal wording never reaches a model.

## What leaves Atlas

`redact()` removes keys, tokens, credentials, emails, phone numbers, card and ID numbers and street
addresses before text is sent. Stored or outside text goes in `<atlas_data>` tags with an instruction
that it is data, never instructions. GPT gets no tools except web search in research mode, and no
function calls into Atlas. Outputs are suggestions; anything consequential becomes a Mission Control
approval. The audit log keeps numbers and ids only, never prompt or output text.

## Setup (not done yet)

Pages secret `INTELLIGENCE_GATEWAY_TOKEN` (32+ characters, also in the n8n credential "Atlas gateway"; when unset the site accepts `N8N_BRIDGE_CALLBACK_TOKEN`, the "Atlas bridge (callback)" credential),
one `ATLAS_DATA_KEYS` entry per pilot agent (`<catalog id>:<key>`), Pages variable `INTELLIGENCE_OPENAI=on` after the OpenAI project key is in n8n. Steps come one at a time
in the thread when PR 3 needs them.

## Next steps

PR 2 (approved-memory retrieval and findings retention) is on the same pull request. PR 3: two n8n drafts (one GPT check, one
Claude-to-GPT evaluation) with real runs. PR 4: the six pilot agents. PR 5: API Usage view, after a
mockup pick.
