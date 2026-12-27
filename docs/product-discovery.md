# Benjaire Product Discovery

Benjaire Product Discovery, the second Command Center mission. The in-app page was deleted on 2026-12-21 (Khaneil); the workflow still runs and its files are in the Output Library (Library building).
One agent role, the **Benjaire Product Discovery Agent**, staffed by the existing Benjaire Product Lab
identity, reads the public benjaire.com site and leaves a draft **product opportunity brief** for
Khaneil. No new agent, building or map change.

## What it does

| Step | Hands off | Limits |
|---|---|---|
| 1 Start discovery | Run scope (site, constraints, run id, time) | Only `https://benjaire.com` or `www.benjaire.com`; anything else stops the run |
| 2 Inventory public pages | Page inventory (URL, title, retrieval time, excerpts) | robots.txt obeyed (no answer = read nothing), sitemap or home page only, at most 20 pages one second apart, private pages (`/account`, `/checkout`, `*-thanks` …) skipped, emails and phone numbers removed |
| 3 Map positioning and offers | Do-not-duplicate list | Audience, pillars, categories, value proposition, calls to action, every Benjaire Flow feature; each item cites its page |
| 4 Research buyer problems | Evidence log | Only approved research sources. **None is configured**, so buyer and demand statements are labelled hypotheses |
| 5 Score opportunities | Ranked ideas | Six criteria shown with weights; duplicates of Flow are dropped; a score is not proof of demand |
| 6 Write the brief | Product Opportunity Brief | Every brief section, pricing labelled an assumption |
| 7 Owner review | Khaneil's decision | Draft in the Output Library; approval is a Task Center approval on one review task per run |

Code: `ops/product-discovery/engine.cjs` (fixed rules, no model, no paid API). UI rules:
`src/commandCenter/discovery.ts`. Screen: `src/views/commandCenter/ProductDiscovery.tsx`.
Tests: `ops/product-discovery/*.test.mjs`, `src/commandCenter/discovery.test.ts`,
`visual/product-discovery.web.ts`.

## What Atlas shows

- Before a run: **Not built in n8n** (or **Draft · no run yet** once imported), every step **No run
  yet**, deliverables **Pending**, the approval checkpoint **Locked**.
- After a run: each step's state from the run record, the source log, and the brief **Awaiting your
  OK**. **Send brief for review** opens the review task; **Approve brief** or **Reject** records the
  decision (Task Center events `approval_requested`, `approval_granted` / `approval_rejected`).
- Creating tasks, changing the website, contacting customers, spending money or publishing all stay
  locked until the brief is approved. Approval does not do any of those by itself.

## Set it up in n8n (Khaneil)

Imported 2026-11-29 as the unpublished draft **Benjaire · Product Discovery**
([workflow Zkzfy1DfHeExIJ97](https://khancam15.app.n8n.cloud/workflow/Zkzfy1DfHeExIJ97)), manual trigger
only. Hand run 1131 read 6 of 6 public pages and filed the three Output Library files (202, verified).
To change it later, edit the engine, then repeat these steps:

1. Regenerate if the engine changed: `node ops/product-discovery/build-sdk.mjs`.
2. Import `ops/n8n/benjaire-product-discovery.sdk.js` into n8n as a new workflow (Claude can do this
   with the n8n tools on request: `validate_workflow`, then `create_workflow_from_code`, or
   `update_workflow` on the existing draft). Leave it **unpublished**; it has only a manual trigger.
   Compare each Code node with `n8nCode()` after the import; they must match exactly.
3. It uses the existing **Atlas reports** credential (add-only Output Library key). No other credential.
4. Put the new workflow id in `DISCOVERY.n8nWorkflowId` (`src/commandCenter/discovery.ts`), and in the
   Benjaire Product Lab catalog entry add a link labelled `n8n workflow: Benjaire · Product Discovery`.
5. Run it by hand (optionally pin `{ "site": "https://benjaire.com", "constraints": ["…"] }` on the
   trigger). Check the three Output Library files, then review the brief there.

## Adding research

When an approved research integration exists, pass its results to `runDiscovery({ research })` as
`{ title, url (https), publishedAt?, claim, supports: [idea ids] }`. Entries without a title, https URL,
claim or supported idea are dropped and never cited.

## Remaining work

- n8n quirks the tests now mirror: the Code sandbox has no `URL` (the engine uses its own `parseUrl`),
  and the HTTP Request node returns page text in `data`, not `body`.
- The do-not-duplicate list also picks up a few non-feature headings from the Flow page (for example
  "n8n" and "Anthropic API key" under what you need). They don't change duplicate detection, which uses
  capabilities only.
- No research source is configured, so every brief is low confidence by design.
- Ideas come from a fixed list in the engine (`CANDIDATES`); new ideas are added there with tests.
- The Task Center keeps the review task in this browser (local storage), like every Task Center task.
