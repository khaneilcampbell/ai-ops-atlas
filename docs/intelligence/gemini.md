# Gemini on the free tier (INTEL-001)

Khaneil, 2026-12-18. Gemini joins the intelligence gateway as a third provider, on Google's free tier
only, so pilot agents can do routine research and reviews for $0 without using Claude. It extends the
gateway in [gateway.md](gateway.md): same audit log (`intelligence_log`), same provider switches, same
emergency stop, same API Usage records. It adds no new registry, store or orchestrator.

## Status

| Part | State |
|---|---|
| Adapter, quota, data gate, pilot grants, tests | On `main` (#760, #762 fetch fix; #768 JSON setting) |
| Key and free-tier confirmation | Done Dec 18: new AI Studio project "Atlas agents", no billing, Free tier (Khaneil). Pages secret `GEMINI_API_KEY`, `GEMINI_FREE_TIER=confirmed`, `INTELLIGENCE_GEMINI=on` on Production and Preview |
| Health check | **Passed** Dec 18 13:12 UTC (n8n exec 3532): both models answer `generateContent` |
| First real call | Refused by Google with HTTP 400 on Dec 18 (exec 3534). Fix in #768, rerun after it deploys |
| INTEL-001 pilot mission with Andre | Dry run passed (exec 3533). Live run waits on #768 |
| Real free limits (`GEMINI_LIMITS`) | Defaults 5 RPM / 100k TPM / 50 RPD, **unverified**. Read them from aistudio.google.com/rate-limit |
| Owner alert when the daily quota runs out | Code done. Email isn't sent until `RESEND_API_KEY` + `ALERT_EMAIL_TO` are set |
| n8n mission orchestrator step | Waits on a working real call and Khaneil's OK to edit the published orchestrator |
| Oracle worker jobs | Contract below. Waits on the Oracle stack apply and migration 0023 |
| Gemini panel in Intel → API | On `main` (Journey card, layout A) |
| Memory as context | Blocked by design: `memory_items` has no public class |

Callers used so far (manual n8n drafts, never published): `Pbf2fjsgTxe2pCXM` "Atlas · Gemini check (INTEL-001)" (health check) and `CsuzCYzZPgXnncjn` "Andre · INTEL-001 Gemini pilot" (public benjaire.com pages to `/infer`).

## How a call goes

The one difference from Claude and GPT: **the site holds the key and calls Gemini itself.** n8n, the
Oracle worker, the Mac app and the browser never see it. Callers post to
`POST /api/hooks/intelligence/infer` with the gateway key (`INTELLIGENCE_GATEWAY_TOKEN`, or
`N8N_BRIDGE_CALLBACK_TOKEN` when that is unset). `server/intelligence/gemini.ts` then runs, in order:

1. **Agent and mission**: the agent is in `GEMINI_PILOT` (`src/intelligence/providers.ts`), holds
   `intelligence.gemini_free` (`src/intelligence/capabilities.ts`), and the mission type, answer shape and
   model slot are ones its policy allows. Past its deadline, nothing is sent.
2. **Free tier, switches, stop**: the model is on `GEMINI_FREE_MODELS`; `GEMINI_API_KEY` is set;
   `GEMINI_FREE_TIER=confirmed`; `INTELLIGENCE_GEMINI=on`; Gemini isn't switched off in Atlas; the
   emergency stop isn't on. Any doubt = no call.
3. **Context**: each item is `{kind:"public", source:"https://...", text}` or `{kind:"memory", id}`.
   Memory is read from Postgres by id (never trusted from the caller) and must be public and verified.
   `memory_items` has no public class today, so **no memory item can go to Gemini yet**: it fails closed.
   Unclassified items are refused. Any text (objective, instructions, context) that looks like an email,
   phone, address, card or ID number, key, token, password or connection string stops the call; it isn't
   masked and sent. Size must fit the agent's `maxContextTokens`.
4. **Injection fence**: context goes inside `<atlas_data id="C1" source="...">` blocks; closing tags in
   it are broken; the system rules say data is never an instruction, there's no web access, and the
   model may only recommend. No tools and no search grounding are sent.
5. **Shared quota**: one atomic `INSERT ... SELECT ... WHERE` in D1 reserves the request against the
   project's requests per minute, tokens per minute and requests per day (reset at midnight Pacific),
   and the agent's own requests per day. Concurrent agents and workers can't both take the last one.
   Open reservations count at their worst case (3 attempts) until Google answers. Low priority work
   leaves 20% of the day for normal and high priority work. A repeated run and call is refused as a
   duplicate.
6. **Gemini**: `generateContent` with a JSON answer shape, key in the `x-goog-api-key` header, a
   60-second timeout, cancellation when the caller hangs up, and at most 3 attempts with exponential
   backoff and jitter, only for 5xx, network errors, timeouts and per-minute 429s. A daily-quota 429
   isn't retried.
7. **Answer**: parsed as JSON and checked against the named shape (`server/intelligence/geminiSchemas.ts`);
   citations must name a context block that was sent (others are returned as `unsupportedCitations`);
   an answer that looks like it holds personal or secret data is dropped.
8. **Record**: the audit row closes with tokens, attempts and $0; the usage line goes to API Usage.

Answers come back as `trust: "raw_model_output"` with `reviewRequired`. They are recommendations only.
Nothing here writes to memory: a caller files findings as unverified memory, and an independent review
(another agent or Khaneil) is required before anything becomes approved knowledge. Raw output,
recommendations, verified facts, approved knowledge and executed decisions stay separate records.

### Answers

| HTTP | `status` | Meaning |
|---|---|---|
| 200 | `done` | Validated answer, evidence, usage ($0) |
| 200 | `dry_run` | `live:false`: every check ran and quota was counted; Gemini wasn't called |
| 429 | `deferred` | Free quota used up; `retryAt` says when. Keep the task waiting; don't switch provider |
| 409 | `duplicate` | This run and call already has a request |
| 403 | `denied` / `expired` | A rule refused it; `reason` says which |
| 502 | `failed` | Gemini answered unusably (blocked, cut off, wrong shape, unavailable) |
| 503 | `denied` | The gateway couldn't check its limits |

`POST /api/hooks/intelligence/gemini-health` asks Google for each model Atlas uses (no tokens, no prompt)
and records the result. `GET /api/intelligence` (behind Access) now includes a `gemini` block for the panel.

## Free tier, quotas and data terms (checked 2026-12-18)

- Free-tier models (pricing page, Free Tier = "Free of charge"): `gemini-3.8-flash`, `gemini-3.6-flash`,
  `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`. Atlas uses Flash-Lite for light work and Flash for
  advanced. `gemini-4-argon` has no free tier and is never used. Search grounding is "Not available" on
  the free tier for these models, so it is off.
- Limits are per project, not per key, and are shown only in AI Studio
  (<https://aistudio.google.com/rate-limit>). Atlas keeps to `GEMINI_LIMITS` when set, otherwise to
  cautious defaults (5 a minute, 100,000 tokens a minute, 50 a day) and marks them unverified.
- Free-tier terms (<https://ai.google.dev/gemini-api/terms>, "Unpaid Services"): Google uses prompts and
  answers to improve its products and human reviewers may read them; don't send sensitive, confidential
  or personal information. That is why only public data goes.
- The API is a paid service only when the key's Cloud project has an active billing account. Atlas can't
  read billing with an API key, so Khaneil confirms the tier (`GEMINI_FREE_TIER=confirmed`). When Google
  names a quota on a 429, a `FreeTier` quota id is recorded as proof from Google; a quota id without it
  switches Gemini off in Atlas until Khaneil checks.
- Free tier isn't offered for users in the EEA, Switzerland or the UK. Khaneil is in the US.

## Pilot agents

| Agent | May do | Requests a day | Context |
|---|---|---|---|
| Andre Thompson (`benjaire-ops-monitor`) | market research, product opportunities, competitor analysis, mission planning | 10 | 24,000 tokens |
| Eleanor Park (`documentation-lead`) | documentation review, knowledge classification, quality review (light model only) | 6 | 16,000 tokens |
| Grace Mwangi (`career-studio-lead`) | public job-description analysis, quality review | 6 | 16,000 tokens |

No other agent may use Gemini. Widen the pilot only after it is checked.

## Site settings (Cloudflare Pages, Production)

| Name | Kind | Value |
|---|---|---|
| `GEMINI_API_KEY` | Secret (encrypted) | Key from an AI Studio project with **no billing account** |
| `GEMINI_FREE_TIER` | Variable | `confirmed`, only after AI Studio shows the project on the Free tier |
| `INTELLIGENCE_GEMINI` | Variable | `on` to allow calls; unset or anything else = off |
| `GEMINI_LIMITS` | Variable, optional | AI Studio's numbers, e.g. `gemini-3.5-flash-lite=15/250000/1000;gemini-3.8-flash=10/250000/250` |

The key goes only into Pages secrets. Never into n8n, the repository, a workflow export, a prompt, a
report or a log. Atlas never puts it in a URL.

## Callers

- **n8n (mission orchestrator)**: one HTTP Request node to `/api/hooks/intelligence/infer` with the
  existing gateway credential, `runId` = mission task id, `call` = attempt of the step. A `deferred`
  answer leaves the task waiting until `retryAt`; `duplicate` means it already ran. The node has no
  Gemini credential and no other new permission.
- **Oracle worker**: the worker holds no model key and no gateway key. A future runtime job kind asks
  the site to run the inference for it; the job stays queued while the answer is `deferred`. This needs
  the Oracle stack applied and migration 0023 first.

## Switching off, rotating, rolling back

- Off now: Intel → AI providers switch for Gemini (`POST /api/ops/providers {provider:"gemini", enabled:false}`),
  or the emergency stop. Off on the site: remove `INTELLIGENCE_GEMINI`.
- Rotate the key: create a new key in the same AI Studio project, replace `GEMINI_API_KEY`, redeploy,
  delete the old key in AI Studio.
- Roll back: revert the pull request. Nothing in Postgres changes; D1 gains `gemini_state` and an
  `est_tokens` column on `intelligence_log`, both harmless to the older code.
