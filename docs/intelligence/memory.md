# Organizational memory for objectives (Atlas Intelligence 2.0, Phase 3)

Atlas keeps one memory: `atlas.memory_items` (migration 0003) with categories (working, operational,
project_knowledge, human_approved), provenance (`source_kind`, `source_ref`, `source_url`, agent,
mission) and verification (unverified, verified, disputed, only Khaneil verifies). Phase 3 adds no
second store. `src/objectives/memory.ts` sets the rules an objective follows when it reads memory:

- Verified, unflagged, current items are facts; everything else is a lead and is labelled as one.
- Every item carries its provenance line.
- A retrieval budget (6 items, 3,000 characters by default), facts first.
- Objectives in personal domains (wellbeing, lifestyle, impact, finance) read nothing from
  organizational memory.

## Proposed, not added: a relationship table

Linking a memory item to the objectives and missions it informed needs a table. It is **not** in
`db/migrations` and won't be until Khaneil approves it. Proposed as the next free number after the
agent mission contracts work claims its own:

```sql
CREATE TABLE atlas.memory_links (
  memory_id uuid NOT NULL REFERENCES atlas.memory_items (id) ON DELETE CASCADE,
  goal_id uuid REFERENCES atlas.goals (id) ON DELETE CASCADE,
  mission_id uuid REFERENCES atlas.missions (id) ON DELETE CASCADE,
  relation text NOT NULL CHECK (relation IN ('informed', 'evidence_for', 'contradicts', 'lesson_from')),
  created_by text NOT NULL CHECK (char_length(created_by) <= 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (goal_id IS NOT NULL OR mission_id IS NOT NULL),
  UNIQUE (memory_id, goal_id, mission_id, relation)
);
```
