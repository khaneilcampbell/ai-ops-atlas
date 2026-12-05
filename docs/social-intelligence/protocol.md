# Agent communication protocol

## Levels

| Level | What happens | Model | Cost | Status |
| --- | --- | --- | --- | --- |
| 0 Lifestyle | Greetings, walking, sitting together. Recorded as "Socialized only" with the reason. | none | 0 | On |
| 1 Knowledge exchange | Verified, sourced items move by reference to agents allowed to see them who don't hold them yet. Unverified items are listed as leads to verify. Serendipity runs on the pooled items. | none | 0 | On (default, Passive) |
| 2 Intelligent discussion | One orchestrated call synthesizes the pooled findings. | economical (Haiku) | ≤ $0.05 a session | Off until budget raised |
| 3 Deep collaboration | Independent perspectives (peer review) on high-value problems, opportunities or the weekly review, 3+ agents. | capable (Sonnet; Opus only under the Capable policy) | ≤ session cap | Off until budget raised |

The engine picks the level; settings only cap it. Choosing (`relevance.ts` `assess`):

- Level 0 when: the event came from a session; fewer than two free agents; no verified, authorized, relevant knowledge
  is new to someone present.
- Level 1 when at least one transfer exists.
- Level 2 wanted when knowledge comes from 2+ departments, serves a goal 2+ agents share, opportunity discovery is on
  and the relevance score is ≥ 0.6 (score = 0.35 transfers + 0.2 complementary departments + 0.2 shared goal + 0.15
  unresolved problem + 0.1 cross-department knowledge).
- Level 3 wanted when Level 2 applies, 3+ agents, the trigger is a problem, opportunity or review, and score ≥ 0.85.

## Interaction types

Knowledge sharing, research discussion, problem-solving, brainstorming, technical collaboration, opportunity
discovery, mentorship, peer review, strategic discussion, lessons learned, request for assistance, knowledge
validation. Chosen from the trigger first, then whether the knowledge crosses departments toward a shared goal,
then the place (`city.ts` `LOCATION_PURPOSE`: café = sharing, Commons = problem-solving, Marketplace = Benjaire
opportunities, Marina = strategy, Residence Towers = consolidation, Arena = organization-wide review). Places are
guidance, never a rule, and urgent knowledge needs no meetup (`location: "anywhere"`).

## Session lifecycle

`planned → running → completed`, or `skipped` (level 0 or refused by the budget gate), `yielded` (real work arrived;
nothing is saved and the cooldown is lifted), `cancelled` (emergency pause), `failed`.

Every session has: an objective, participants, source-backed context (the only ids outputs may cite), `maxTurns`
(1 at level 1; policy `maxTurns` at 2-3), a token and USD budget, completion conditions (all transfers recorded;
model answer parsed or refused) and structured outputs: insights, transfers, opportunities, problems,
recommendations, proposals, goals, disagreements, follow-ups. Transcripts are never stored or re-injected; agents get
pointers to items (`MemoryUpdate`).

Checkpoints before reasoning, before synthesis and before commit ask whether any participant now has real work.

## Model request and answer (levels 2-3)

`protocol.ts` `buildRequest` sends: objective, interaction type, turn and output limits, each participant's role and
item ids, the items (title, summary, claim, verification, sources) inside a data envelope, and the goals. Items with
secrets or instruction-like text are dropped again here.

The answer must be exactly:

```json
{ "insights": [{ "text": "…", "evidence": ["<item id>"] }],
  "opportunities": [{ "title": "…", "summary": "…", "kind": "career", "evidence": ["<item id>", "…"] }],
  "problems": ["…"], "recommendations": ["…"], "disagreements": ["…"], "followUps": ["…"] }
```

`parseSessionOutput` refuses the whole answer on: unknown fields, more than 5 entries in a list, an id not in the
context, an opportunity without evidence, a secret, instruction-like text, or a level below 2. A refused answer
leaves the level-1 result and records why; it is never repaired. Model insights are prefixed "Hypothesis:", model
opportunities are always `hypothesis` with `origin: "model"`.

## Serendipity

`serendipity.ts`: for each goal, items from 2+ departments that serve it (listed goal id, or every word of one of the
goal's keywords present); the strongest item per department (at most 3); a fingerprint of goal + items; skipped if
Atlas already has that fingerprint in any status. Ranked by alignment 0.25, evidence 0.25, impact 0.15, feasibility
0.15, novelty 0.1, low cost 0.05, low risk 0.05; shown only at rank ≥ 0.6 with evidence ≥ 0.5; at most one per
session. `evidence_backed` needs 2+ verified, sourced items from 2+ departments; otherwise `hypothesis`.
