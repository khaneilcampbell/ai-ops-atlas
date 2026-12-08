# Atlas Social Intelligence

Khaneil's brief (2026-12-05): turn the Living City from a lifestyle simulation into an organization that learns
when agents meet, without making a model call every time they do. This folder is the architecture, the audit and
the plan. Code: `src/socialIntelligence/` (engine), `src/views/SocialIntelligence.tsx` (the section in
Intel → Intelligence), `src/views/map3d/CityIntelligenceSettings.tsx` (City life → City intelligence).

> Work → Discover → Socialize → Exchange knowledge → Reason collectively → Validate → Generate opportunities →
> Execute approved work → Learn → Repeat. Agents communicate intelligently, not constantly.

| Document | What it covers |
| --- | --- |
| [audit.md](audit.md) | Current state, what is reused, gaps, overlaps, security and performance risks |
| [data-model.md](data-model.md) | Domain model, how it maps onto existing tables, the proposed migration 0011, event and database diagrams |
| [protocol.md](protocol.md) | Levels 0 to 3, the relevance gate, the session lifecycle and the structured output contract |
| [governance.md](governance.md) | Permissions, sensitivity, quarantine, approval gates, audit and revocation |
| [cost.md](cost.md) | Model routing, budgets, the code ceiling, billing facts and what each level costs |
| [acceptance.md](acceptance.md) | The Nina, Grace and Elijah scenario and the negative cases, with the test that proves each |

## Architecture in one picture

```mermaid
flowchart LR
  subgraph Sources["Encounters (no map needed)"]
    M[Living City meetups<br/>lifestyle/social.ts]
    E[City events<br/>lifestyle/events.ts]
    W[Work finished / discoveries<br/>agent_runs, memory_items]
  end
  M & E --> C[city.ts<br/>encountersFromCity]
  W -.Phase 3.-> C
  C --> G{Relevance gate<br/>relevance.ts}
  G -- nothing new --> L0[Level 0: socialize<br/>no model, nothing moves]
  G -- verified, authorized, new --> B{Budget gate<br/>budget.ts}
  B -- refused --> L0
  B -- admitted --> S[Session<br/>engine.ts]
  S --> L1[Level 1: move verified<br/>references]
  S -. levels 2-3 off .-> R[Reasoner<br/>protocol.ts]
  L1 & R --> X[Serendipity<br/>serendipity.ts]
  X --> O[Opportunity] --> P[Task proposal<br/>waits for Khaneil]
  S --> MU[Memory pointers<br/>by reference]
  S --> UI[Social intelligence section<br/>+ City intelligence settings]
```

## Phased tracker

Status words: **Implemented** (code and tests on this PR), **Simulated** (works on this device or on example data,
not yet on the server), **Planned**.

| Phase | Scope | Status |
| --- | --- | --- |
| 1 Foundation | Audit; domain model (`types.ts`); event integration from the Living City (`city.ts`); feature flags and the code ceiling (`policy.ts`); budget gate and circuit breaker (`budget.ts`); baseline metrics from recorded sessions (`metrics.ts`) | Implemented |
| 2 Knowledge | Permission-aware access, quarantine, fingerprints, fixed-rule confidence, `memory_items` mapping (`knowledge.ts`) | Implemented (rules). Proposed migration 0011 in [data-model.md](data-model.md): Planned, needs Khaneil's OK and #631/#636 merged first |
| 3 Communication | Level 1 exchange, bounded session lifecycle, yield to real work, structured output contract for levels 2-3 (`engine.ts`, `protocol.ts`) | Implemented on device. Server route + persisted ledger: Planned |
| 4 Collective | Professional relationship graph, introductions, Serendipity Engine, opportunity ranking (`relationships.ts`, `serendipity.ts`) | Implemented (rules) |
| 5 Operations | Goal alignment, task proposals (`proposals.ts`) | Proposals Implemented as records; writing them into the Task Center (`atlas.tasks` with `dedupe_key`) and reading `atlas.goals`: Planned |
| 6 Experience | Social intelligence section (overview, feed, network, opportunities, learning) and City intelligence settings | Implemented. Map conversation markers and hover lines: Planned |
| 7 Hardening | Perf, security, permission, cost and failure tests | Unit and scenario tests Implemented; server load and queue tests Planned |
| 8 Improvement | Quality evaluation, utilization, acceptance rates | Planned (needs persisted sessions) |

## Acceptance criteria (each phase)

1. No model call unless the policy ceiling allows the level, the budget gate admits it, and the knowledge involved is
   verified, authorized and new. Levels 2 and 3 are off in code until Khaneil raises the Anthropic budget.
2. Every number on screen comes from a recorded session; demonstration data says "Example data"; nothing is called
   operational until its execution path has run (see [acceptance.md](acceptance.md)).
3. A social session can only propose; it never authorizes a deployment, purchase, message, trade or publish.
4. Repeated events, relayed copies and identical discussions add nothing new.
5. Real work always wins: a busy agent stays out and a running session yields, saving nothing.
6. Lint, typecheck, tests green; desktop and iPhone screenshots; no change to tabs, navigation or buildings.
