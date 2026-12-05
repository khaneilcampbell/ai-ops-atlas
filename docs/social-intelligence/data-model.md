# Data model, migration 0011 (proposed) and flows

## Entities and where they live

The brief suggested fifteen tables. Most already exist under another name; 0011 adds only four.

| Suggested entity | Atlas has | Decision |
| --- | --- | --- |
| knowledge_items, agent_memories | `atlas.memory_items` (0003) | Reuse; add `claim`, `confidence`, `goal_ids`, `related_ids` |
| knowledge_provenance | `memory_items.source_kind/source_ref/source_url/run_id` + `memory_events` | Reuse |
| agent_knowledge_access | `server/data/policy.ts` (areas, documents) + `knowledge_shares` (0009) | Reuse; checked again on every transfer |
| social_intelligence_sessions + participants + intelligence_messages | none | **New** `social_sessions` (participants as an array; no transcripts: outcomes only) |
| knowledge_exchanges | none | **New** `social_exchanges` (one row per reference moved) |
| opportunity_candidates, intelligence_insights | none | **New** `social_opportunities` |
| collaboration_proposals | `atlas.tasks` with `dedupe_key` (0003) | Reuse: proposals become tasks in `awaiting_approval` |
| intelligence_budget_usage, execution_metrics | none | **New** `social_budget` (one row per day: spend, model sessions, breaker) |
| intelligence_policies | code (`SERVER_CEILING`) + device settings | Code, so a change is reviewed |
| agent_relationships | derived from `social_exchanges` | View, not a table |

## Proposed migration 0011 (not in `db/migrations/` yet)

It becomes `db/migrations/0011_social_intelligence.sql` with a `.down.sql` once #631 and #636 have merged (so
versions stay contiguous for `server/data/health.ts`) and Khaneil says to apply it.

```sql
ALTER TABLE atlas.memory_items
  ADD COLUMN claim text CHECK (claim IN ('fact','observation','hypothesis','recommendation','simulated')),
  ADD COLUMN confidence numeric(3,2) CHECK (confidence BETWEEN 0 AND 1),
  ADD COLUMN goal_ids uuid[] NOT NULL DEFAULT '{}',
  ADD COLUMN related_ids uuid[] NOT NULL DEFAULT '{}';

CREATE TABLE atlas.social_sessions (
  id text PRIMARY KEY CHECK (id ~ '^si-[A-Za-z0-9._:-]{3,160}$'),
  event_id text NOT NULL UNIQUE,                      -- idempotency: one session per event
  fingerprint text NOT NULL,
  level smallint NOT NULL CHECK (level BETWEEN 0 AND 3),
  interaction text NOT NULL,
  status text NOT NULL CHECK (status IN ('skipped','planned','running','completed','yielded','cancelled','failed')),
  participants text[] NOT NULL,
  location text NOT NULL,
  objective text NOT NULL CHECK (char_length(objective) <= 300),
  reasons text[] NOT NULL DEFAULT '{}',
  goal_ids uuid[] NOT NULL DEFAULT '{}',
  outcome jsonb NOT NULL DEFAULT '{}',                -- insights, follow-ups, disagreements: no transcript
  input_tokens integer NOT NULL DEFAULT 0, output_tokens integer NOT NULL DEFAULT 0,
  cost_usd numeric(10,6) NOT NULL DEFAULT 0,
  cost_basis text NOT NULL DEFAULT 'none' CHECK (cost_basis IN ('none','estimated','measured')),
  model text, stop_reason text,
  started_at timestamptz NOT NULL DEFAULT now(), ended_at timestamptz,
  CHECK (level >= 2 OR cost_usd = 0)
);
CREATE INDEX social_sessions_recent ON atlas.social_sessions (started_at DESC);
CREATE INDEX social_sessions_fingerprint ON atlas.social_sessions (fingerprint, started_at DESC);

CREATE TABLE atlas.social_exchanges (
  session_id text NOT NULL REFERENCES atlas.social_sessions (id) ON DELETE CASCADE,
  memory_id uuid NOT NULL REFERENCES atlas.memory_items (id) ON DELETE CASCADE,
  from_agent text NOT NULL, to_agent text NOT NULL,
  fingerprint text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, memory_id, to_agent)
);
CREATE UNIQUE INDEX social_exchanges_known ON atlas.social_exchanges (to_agent, fingerprint);  -- never "new" twice

CREATE TABLE atlas.social_opportunities (
  id text PRIMARY KEY, fingerprint text NOT NULL UNIQUE,     -- never proposed twice, dismissed included
  kind text NOT NULL, title text NOT NULL, summary text NOT NULL,
  evidence uuid[] NOT NULL, contributors text[] NOT NULL, goal_ids uuid[] NOT NULL DEFAULT '{}',
  status text NOT NULL CHECK (status IN ('hypothesis','evidence_backed','accepted','dismissed','archived')),
  origin text NOT NULL CHECK (origin IN ('rules','model')),
  score jsonb NOT NULL, session_id text REFERENCES atlas.social_sessions (id) ON DELETE SET NULL,
  task_id uuid REFERENCES atlas.tasks (id) ON DELETE SET NULL,
  decided_by text, decided_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (origin = 'rules' OR status <> 'evidence_backed'),
  CHECK (status <> 'accepted' OR decided_by IS NOT NULL)
);

CREATE TABLE atlas.social_budget (
  day date PRIMARY KEY, usd_spent numeric(10,6) NOT NULL DEFAULT 0, model_sessions integer NOT NULL DEFAULT 0,
  breaker_failures integer NOT NULL DEFAULT 0, breaker_open_until timestamptz
);
```

Retention: `social_sessions` with level 0 deleted after 14 days, others after 180; exchanges and opportunities kept
(they are small and are the learning record). Rollback: `0011_social_intelligence.down.sql` drops the four tables
and the four columns; nothing else reads them.

## Event flow

```mermaid
sequenceDiagram
  participant LC as Living City timetable
  participant E as Engine (processEvent)
  participant G as Relevance gate
  participant B as Budget gate
  participant K as Knowledge (memory_items)
  participant R as Reasoner (n8n, off)
  participant T as Task Center
  LC->>E: encounter si:meetup:… (at least once)
  E->>E: seen before? stop
  E->>G: participants, knowledge, goals, known
  G->>K: authorized, verified, new for the receiver
  G-->>E: level 0 (socialize) or level 1-3 wanted
  E->>B: concurrency, cooldown, money, breaker
  B-->>E: admitted level (money/breaker lower it, never raise)
  E->>E: checkpoint (real work? yield, save nothing)
  opt level 2-3 and budget raised
    E->>R: one bounded request, data envelope
    R-->>E: JSON, strictly parsed or refused
  end
  E->>E: serendipity, at most one opportunity
  E->>T: proposal (awaiting approval, dedupe key)
  E->>K: memory pointers (learned / contributed)
```

## Database relationships

```mermaid
erDiagram
  memory_items ||--o{ social_exchanges : "moved as"
  social_sessions ||--o{ social_exchanges : records
  social_sessions ||--o{ social_opportunities : found
  social_opportunities |o--o| tasks : "proposed as"
  agent_runs ||--o{ memory_items : "source of"
  goals ||--o{ memory_items : "goal_ids"
```
