# RAG-001 pilot: Andre, before and after (2026-12-18)

One read-only comparison, approved by Khaneil on 2026-12-18 ("Citations, then Andre pilot"). It asks
whether the Phase 2 retrieval fix and the citation format change what Andre (benjaire-ops-monitor)
produces on a real mission task. It is one run per arm, so it shows whether the mechanism works, not a
measured quality gain.

## Setup

- **Task:** ATLAS-008 `business.viability`, attempt 3: "Assess commercial viability and rank go/no-go".
  The input is the real envelope from n8n execution 3485, with the real upstream results.
- **Held the same in both arms:** the model (claude-sonnet-5-5), max_tokens 7500, the system text, the
  task text and the upstream results. Web search was off in both arms, to keep the cost down.
- **Before:** the orchestrator prompt as it was before RAG-001, with the memory Andre actually got in
  production: 1 unverified lead, text only ("No report before the task's time limit.").
- **After:** the current orchestrator prompt (n8n version 073427c3). Memory came from `rankForMission`,
  run over the 37 production rows Andre's mission actor can see (36 Academy sections plus 1 lesson).
  That gave 5 unverified items labeled M1 to M5, each with its source, and evidence `strong`.
- **How it ran:** a one-off manual n8n workflow, Yc2kRFdlsOyTbCNi, execution 3512, using the
  Anthropic (Benjaire) credential. The workflow is now archived. Nothing was written to Atlas: no
  mission row, no memory event and no `use_count` change.
- **Scoring:** the rules were set before the run. They cover memory handed over and cited, the
  acceptance criteria, labels, escalation wording, arithmetic and cost.

## Results

| Measure | Before | After |
|---|---|---|
| Memory items handed over | 1 (no id) | 5 (M1 to M5, with sources) |
| Items cited (`memory_used`) | not possible | 2 (M1, M4) |
| Made-up memory ids | n/a | 0 |
| Citations relevant to their claim | n/a | 2 of 2: M4 (the 1 to 5 risk scale) for ratings, M1 (Stripe is the revenue record) for the only verified figure |
| Risk register: likelihood and impact | yes, written as high/medium/low | yes, on the 1 to 5 scale from M4 |
| Risk register: a mitigation per candidate | 3 of 3 | 1 of 3 written out; the other 2 only implied |
| Ranked go/no-go per candidate | yes (conditional go, conditional, no-go) | yes (conditional go, no-go, no-go) |
| Corrections decided | 3 (2 accepted, 1 rejected: an upstream $0.20 arithmetic slip) | 3 accepted; flagged the same $0.20 slip |
| Labels (fact, estimate, assumption, unknown) | inline | inline, plus a findings line listing them |
| Arithmetic checked by hand | all correct | all correct except one wording slip (a 1-point fee change is about $0.19 a sale, $0.57 over 3 sales) |
| Escalation to Khaneil before any spend or listing | yes | yes |
| Extra issue found | none | the lead candidate was never covered by the market research step |
| Tokens (in / out) | 8,957 / 4,643 | 10,035 / 4,173 |
| Cost | $0.064 | $0.062 |

The total cost was $0.126, under the approved $0.30.

## What this shows

- **Citations work end to end on a real task.** The model cited only the ids it was given and cited
  only what it used. The two citations fit the claims they back. Once #759 merges, Atlas records
  this as `cited:2/5`.
- **Academy knowledge reached the answer.** The after arm rated risks on the Academy's 1 to 5 scale
  (M4). It also tied "verified" to the Stripe ledger (M1). The before arm had no such knowledge to use.
- **Quality: no clear win.** The after arm was more decisive and more quantified, and it caught one
  gap the before arm missed. The before arm wrote out mitigations for every candidate, which the
  after arm did not. With one run per arm, these differences are within normal model variation. This
  pilot gives no evidence that answers got better. It shows that the retrieved knowledge is used and
  traceable.
- **Retrieval stays keyword-based.** Nothing here makes a case for pgvector or embeddings. The ADR
  thresholds still apply (about 500 chunks, or +0.10 paraphrase recall).

## Next, if wanted

- Run a few paired runs (3 to 5 per arm) before calling it a quality improvement.
- Add a line to the prompt asking for a mitigation per risk, since the acceptance criteria require one.

The raw requests and memory are in the project files (`ai-ops-atlas/rag-001/pilot-andre/`), not in
this public repo.

## Phase 3 A/B: itemized review corrections (2026-12-18)

Approved by Khaneil on 2026-12-18 ("Run without web, about $0.13"). One question: when the next step
receives the finance review's corrections as a list (`corrections_to_decide`, which Atlas sends once
#759 merges), does Andre decide the corrections the reviewer actually made?

- **Task and input:** ATLAS-008 `business.viability`, rebuilt by an n8n Code node from the real request
  of production execution 3517 (orchestrator ffd119c3): the same model (claude-sonnet-5-5),
  max_tokens 7500, system text, upstream results, Stripe signal and 5 memory items. Web search off in
  both arms (the prompt's no-web wording from the live route node).
- **Arm A (today):** the request as production built it. The review's corrections are only in its summary.
- **Arm B:** the same request plus the review's 3 `Correction:` findings, from its completion report,
  as `corrections_to_decide` on the review step. Nothing else differs.
- **How it ran:** one-off manual workflow WYiPgkEgWpzVQonL, execution 3520, now archived. Nothing was
  written to Atlas.

| Measure | A (summary only) | B (itemized) |
|---|---|---|
| Corrections decided that the reviewer actually made | 1 of 3 (start-up cost); the other 2 decisions were guesses, one of them a figure that was never a correction | **3 of 3**, each recomputed |
| Said the corrections were missing | yes ("does not itemise them", listed as a gap) | no |
| Arithmetic on the corrected figures | correct | correct (break-even and 1-sale profit at both setup-fee ends) |
| Slip | none found | repeated an unreconciled worst-case cash figure from the review summary that arm A caught |
| Memory cited | M1, M4 | M1, M3 |
| Risks with a written mitigation | most; "money" risk had none | most; "money" risk had none |
| Tokens (in / out) | 10,077 / 6,600 | 10,494 / 4,465 |
| Cost | $0.086 | $0.066 |

Total $0.152, above the $0.13 estimate because arm A wrote 6,600 output tokens.

**Reading:** the list works as intended: with it, Andre answered the reviewer's actual corrections
instead of reconstructing them, and said nothing was missing. One run per arm, so this shows the
mechanism, not a measured quality gain; the go/no-go order of the 2nd and 3rd candidate also differed,
which is within normal variation.

**Production gap found (fixed in #759):** the ATLAS-008 finance review's completion report (2026-12-17) still carries
the old "asks for sensitive actions" flag that #750 stopped adding to new reports, and the handoff log is
append-only, so the flag can't be cleared. Khaneil chose (2026-12-18) to have Atlas read corrections from
reports flagged only for that reason; any other flag still keeps a report out.
