# Acceptance scenario and evidence

All steps run in `src/socialIntelligence/acceptance.test.ts` on demonstration data (`fixtures.ts`, every record
`fixture: true`, shown as "Example data" in the app). They prove the engine's execution path; they are not
production activity. Run: `npx vitest run src/socialIntelligence`.

## Nina, Grace and Elijah at the Community Pavilion & Café

| Step | Proven by | Result on 2026-12-05 |
| --- | --- | --- |
| 1 Detects the meetup | "1-4 …" | Encounter `si:example:cafe-nina-grace-elijah` processed |
| 2 Relevance and budget | "1-4 …" | Level 2 would fit; policy allows 1; admitted at level 1, $0 |
| 3 Authorized knowledge only | "1-4", "malicious …" | Injected note withheld; restricted record never considered |
| 4 Bounded session | "1-4 …" | 1 turn, no model, cost basis "none" |
| 5 Distinct perspectives | "5: each participant …" | All three contribute their own verified findings |
| 6 Technical case study opportunity | "6-9 …" | Opportunity toward "Publish an Atlas technical case study on the portfolio" |
| 7 Sources validated | "6-9 …" | Every evidence item verified with ≥ 1 source |
| 8 Structured opportunity | "6-9 …" | Kind career, evidence-backed, rules origin, ranked 0.86 |
| 9 Goal alignment | "6-9 …" | Linked to the professional goal |
| 10 Task proposal | "10: proposes …" | "Draft a plan for: …", owner Nina, with Grace and Elijah, waits for approval, dedupe key `social:o…` |
| 11 Memory updated | "11: updates …" | 6 learned + 3 contributed pointers, by reference |
| 12 Shown in the Center | screenshots (PR) | Intel → Intelligence → Social intelligence, "How a session works" |
| 13 Metrics and spend | "12-13 …" | 6 exchanges, 3 discoveries, 1 opportunity, 1 proposal, $0.00 |
| 14 No duplicates | "14: an identical …" | Later identical discussion: level 0, nothing new |
| Agents return to schedules | "afterwards …" | No session holds a slot |
| Yields to real work | "yields safely …" | Status yielded, nothing saved, cooldown lifted |

## Negative scenarios

| Case | Test | Behaviour |
| --- | --- | --- |
| No meaningful knowledge | "no meaningful knowledge" | Level 0, model never called |
| Duplicate information | "duplicate information" | Relayed copy not counted |
| Unauthorized access | "unauthorized access" + knowledge rules | Restricted and out-of-area knowledge never moves |
| Exhausted budget | "exhausted budget" | Drops to level 1, model not called |
| Provider unavailable | "provider unavailable" | 3 tries, breaker opens, level-1 result kept, next session skips the model |
| Invalid structured output | "invalid structured output" | Refused whole, cost still recorded |
| Repeated delivery | "repeated event delivery" | Processed once |
| Agent interruption | "agent interruption before …", "yields safely …" | Busy agent left out; running session yields |
| Conflicting findings | "conflicting findings", "valid model output …" | Disputed never moves; unverified becomes a lead; model disagreements kept unresolved |
| Malicious instructions | "malicious instructions …", protocol tests | Quarantined; model answers with instructions refused |
| Recursion | "a session's own output …" | Level 0 |
| Emergency pause | "emergency pause …" | Level 0 |

## Not yet proven (needs later phases)

Server persistence and queue reliability (0011 + route), a live model call (budget), Task Center writes, map
markers. None of these is claimed as working.
