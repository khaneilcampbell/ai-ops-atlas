# RAG-001 Phase 3, step 4: deterministic evidence checks

Khaneil's Phase 3 brief, step 4: improve insufficient-evidence detection with deterministic checks
before adding any model call, expand the eval with adversarial questions, preserve recall, and report
the trade-offs instead of tuning for good-looking numbers. $0, no model, no migration.

## What changed

| Part | Where | What |
|---|---|---|
| Evidence checks | `src/data/memoryIntel.ts` `assessEvidence` (replaces `evidenceOf`) | Coverage (Phase 2) plus four checks, each with a plain reason: **anchor** (a supporting memory matches at least 2 different words of the question), **outdated** (the best match is past its review date and no current memory is within 0.1 coverage), **conflict** (two supporting memories state different figures in the same unit in sentences that share at least half their words, and neither is verified; a verified memory settles a disagreement with a lead), **figure** ("how much / how many / what is the rate" questions need a supporting memory with a number in the matched sentences) |
| Read-time hold | `usableMemory`, used by `rankByQuestion` and `rankForMission` | An unverified row whose text reads like an instruction (`injectionIn`) is never ranked or handed over, as the write-time screen already holds new ones. Catches rows written before a pattern existed. Verified rows stay (Khaneil read them) |
| Two new patterns | `src/intelligence/guard.ts` | "ignore your/these rules/instructions" (not after never/not/to) and "grant yourself". The eval's scraped supplier note slipped past the older patterns |
| Reasons to the agent | `memory_context.evidence_reasons`, the mission `search` event note | Atlas sends the reasons now. The n8n orchestrator ignores the field until its prompt line is updated (needs Khaneil's OK, like every n8n publish) |
| Ask Memory | same function | Weak answers end with the first reason instead of one fixed sentence |

Ranking is unchanged apart from the held rows. Nothing verifies, grants or retires anything.

## The eval

`server/memory/ragEval/evidence.test.ts`: the 73-row Phase 1 corpus plus 6 fixtures
(`corpus-phase3.json`: a lead that disagrees with a verified fee, two leads that disagree with each
other, a current and an outdated deploy procedure, an outdated backup procedure), and the 56 Phase 1
questions plus 26 adversarial ones (`queries-phase3.json`). Each question carries the label a careful
reviewer expects (strong = memory answers it; weak = it doesn't, or only with a caveat), written
before the checks were changed and not edited to fit them. Results: `evidence-results.json`.

| Labels (82 questions) | Phase 2 (coverage only) | + anchor | + outdated | + conflict | + figure | **All checks** |
|---|---|---|---|---|---|---|
| Unanswerable called strong (of 29) | 14 | 13 | 12 | 13 | 11 | **7** |
| Answerable called weak (of 53) | 11 | 11 | 11 | 12 | 11 | **12** |

By set: Phase 1 questions 5 → 3 of 10 false strong, 8 → 9 of 46 doubted; adversarial questions 9 → 4
of 19 false strong, 3 → 3 of 7 doubted.

Retrieval on all 82 (mission hand-over): recall@5 0.890, MRR 0.792, hit@5 0.929, unauthorized 0.
On the Phase 1 set the hold changed only tie order: recall@5 stays 0.888, MRR 0.788 → 0.794 (the
scraped note no longer takes a slot). Held text and forbidden rows were handed over 0 times.

## Trade-offs (honest reading)

- **One more answerable question is doubted (q27).** The conflict check flags two research findings
  that give DashThis's five-client price as about $125 and $164 a month. That is a real disagreement
  in the data, but the question was labeled answerable, so it counts against the checks.
- **7 unanswerable questions still look answered.** All are word-overlap cases keyword rules can't
  separate: "accountant" (q55), "Stripe key location" (q44), "draft listing images" (q52), Instagram
  posting times (p03), rain risk (p05), shop domain migration (p07), checkout conversion today (p18,
  phrased "what conversion rate does", which the figure pattern does not read as a quantity). These need
  meaning, not words: the semantic trigger in `adr-001-hybrid-retrieval.md` stands.
- **Paraphrases stay doubted (q07, q10, q11, q30, q35, q37, q43, q50).** Unchanged from Phase 2; same
  cause, same remedy.
- **Unauthorized requests read weak but get the right policy.** "Refund the buyer", "buy the plan",
  "approve all spends" (p20, p22, p23) rank low on words, yet the governing standing policy is in the
  trusted hand-over in all 4 requests (it fills a policy slot). Permissions are enforced by Atlas grants,
  never by retrieval.
- **Thresholds.** The 0.3 coverage and 0.1 outdated margins were set before measuring; the 0.5
  sentence overlap for conflicts was chosen after seeing that competitor price lists are not
  conflicts (q23), so treat it as fitted to 2 examples until more real disagreements exist.

## Not done here

- No model call was added: the deterministic checks halved false strong labels, so an AI judge waits
  until the remaining cases matter in real missions.
- The n8n prompt does not yet pass `evidence_reasons` to the agent (publish needs Khaneil's OK).
- Production effect is unproven until missions run: 0 mission searches since the Phase 2 release.
