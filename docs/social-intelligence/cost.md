# Model usage and cost optimization

## Billing facts (checked 2026-12-05)

- Atlas's deployed services can't use Claude subscription (Claude Code) usage. Runtime model calls are billed to an
  Anthropic API key per token. Today only the Mac app holds an Anthropic key (Keychain, `src-tauri/src/intel/claude.rs`);
  the Cloudflare site has none and reaches models through n8n workflows that hold their own credentials
  (`server/missions/directorPlanner.ts` pattern).
- The Anthropic atlas-agents workspace spend limit is reached (paused until Jan 1 unless Khaneil raises it).

So levels 2 and 3 are **off in code** (`policy.ts` `SERVER_CEILING`: mode passive, $0 a day, 0 model sessions). No
device setting can switch them on.

## Turning levels 2-3 on later (Khaneil's steps, each needs his OK)

1. Raise the atlas-agents workspace limit in the Claude Console.
2. Approve an n8n draft "Atlas · Social Reasoner" (pins Haiku for level 2, Sonnet for level 3, output ≤ the session
   cap), called with the bridge key like the Director Planner.
3. Merge a one-line change raising `SERVER_CEILING` to `REASONING_LIMITS` ($0.50 a day, $0.05 a session, 6,000
   tokens, 10 model sessions a day).

## Where the savings come from

| Technique | Where |
| --- | --- |
| Event-driven, no loops or timers | `engine.ts` processes delivered events only |
| Deterministic relevance filtering first | `relevance.ts`: most encounters end at level 0 |
| Incremental, permission-filtered retrieval | only the participants' own items, filtered per receiver |
| Context deduplication and fingerprints | `knowledge.ts` `fingerprintOf`; `known` per agent |
| Duplicate insight and opportunity detection | `serendipity.ts` fingerprints; proposal `dedupeKey` |
| Cooldowns, concurrency, per-agent limits | `budget.ts` `admit` |
| Token and money budgets, daily caps | `budget.ts`; money limits lower the level to 1, never refuse useful level-1 work |
| Model routing | `modelFor`: Haiku for 2, Sonnet for 3, Opus only under Capable |
| One orchestrated call | `protocol.ts`; separate calls only for level-3 peer review |
| Retries with limits, circuit breaker | 2 retries (2 s, 8 s); 3 failures open the breaker 15 min, doubling to 6 h |
| Graceful degradation | provider down or answer invalid: the level-1 result stands |
| Work first | busy agents excluded; running sessions yield |
| No recursion | events from sessions never start sessions |

## Metrics tracked

Per session: input/output tokens, USD, basis (none / estimated / measured), model. Overview: spend today, model
sessions, cost per session, per insight and per accepted proposal (null until there is one). All from recorded
sessions (`metrics.ts`). Today every cost is $0 with basis "none", because only levels 0-1 run.

## Batch processing

The weekly arena review is the natural batch: one level-3 session over the week's opportunities instead of one per
encounter (Phase 8).
