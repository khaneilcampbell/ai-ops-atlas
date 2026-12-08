# Security and governance

Social exchange is a new path for information, so it gets the same limits as every other path and is checked on
every hop, not only when something is stored.

## Who may receive what (`knowledge.ts` `accessDenied`)

An item never moves to an agent when any of these holds:

- it is revoked or retired;
- it is `restricted` (never served to an agent, as in `server/data/policy.ts`);
- the receiver is not cleared for its sensitivity;
- it is private to its owning agent (`agent_id` set) and the receiver is someone else;
- the receiver's key has no access to its area (finance and life only for the departments that need them:
  `participants.ts` `DEPT_SCOPE`);
- cross-department sharing is off and the departments differ;
- it is `private` and the receiver is in another department (even with cross-department sharing on).

Personal (life, career) and Benjaire (business, finance) data stay apart through areas.

## What may never move (`quarantined`)

Text holding a secret (API keys, tokens, private keys, credentials: `intelligence/guard.ts` patterns), text that
reads like an instruction to a model, and disputed items. Quarantined items are listed as "withheld" on the session
with no content shown.

## Facts versus talk

- Level 1 moves only `verified` facts or observations with at least one source. Only Khaneil verifies memory (0003).
- Unverified items are follow-ups ("Verify before sharing"), never transfers.
- Model output is a hypothesis, always, and may cite only the ids it was given.
- Claims are typed: fact, observation, hypothesis, recommendation, simulated. Simulated (Living City) content never
  counts as evidence.

## Approval gates

- A session can only create a proposal. Every proposal has `requiresApproval: true` and goes to the Task Center as
  `awaiting_approval` (Phase 5). Proposals that mention publishing, launching, paying, messaging or trading say so in
  `approvalReasons`.
- Accepting an opportunity is Khaneil's decision (`decided_by` required in 0011).
- Autonomy levels are unchanged: a social session never grants a tool, capability or level. Agents can't approve
  their own requests (ARCHITECTURE.md rule 6).

## Prompt injection

Retrieved knowledge, external documents and other agents' messages are untrusted. Defences: quarantine before
retrieval, again before a model request, a data envelope in the request, strict output parsing that refuses
instructions and unknown ids, and no tools offered to the model.

## Recursion and abuse

Events raised by a session never start a session. One session per agent at a time, a global limit, cooldowns per
group and knowledge fingerprint, and an emergency pause that cancels running sessions.

## Audit, retention, correction

Each session keeps its reasons, context sources, transfers and cost (0011 `social_sessions`, `social_exchanges`).
Memory changes stay in `memory_events`. Revoking a memory item (retire) stops it moving immediately; exchanges keep
the history. Retention in data-model.md.

## Row-level security

Atlas reaches Postgres through one role (`atlas_app`) behind the data API, which applies `server/data/policy.ts` per
agent key. 0011 grants that role only what the server needs; RLS per agent is not used today and isn't added here,
because no agent connects to the database directly.
