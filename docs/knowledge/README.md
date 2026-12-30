# Knowledge vault and skill library (ATLAS-KNOW-001)

Khaneil's brief (2026-12-30): turn the Atlas Obsidian vault into a raw → wiki → outputs knowledge base and a
reusable skill library that agents can use, including on Oracle Cloud with the Mac off. Phase 1 report:
project files `ai-ops-atlas/know-001/Atlas-KNOW-001-Phase-1.pdf`.

## Design: the vault is the human view, Atlas is the record

| Layer | In the vault (`~/Documents/Atlas Engineering Vault/`) | The record agents read |
|---|---|---|
| Raw sources | `raw/` (research, documentation, agent-reports, business, engineering, meeting-notes, external-sources) | Approved passages in `atlas.memory_items`, after the Intelligence Feeder screening and Khaneil's review |
| Wiki | `wiki/` topic notes that cite raw notes; `wiki/index.md` and `wiki/skills/` are generated | Same review path; skills from `catalog/skills/skills.yaml` (git) |
| Outputs | `outputs/` index notes, generated | Intelligence Library (D1/R2) and mission tasks |

The 14 numbered vault folders stay where they are (decided 2026-12-30). Private vault text never goes into this
public repository; only skill definitions (already public) live here.

## Decisions

- 2026-12-30: raw/, wiki/ and outputs/ sit beside the numbered folders; nothing moves.
- 2026-12-30: the Atlas Mac app reads `raw/` and `wiki/` and sends changed notes to the knowledge review queue
  with its existing key (no new key).

## Plan

1. Skill standard (this pull request): domains, kinds, safety, review dates, the skill card.
2. Vault sync v2 in `ops/vault-sync/` (see its README) creates and indexes raw/, wiki/, outputs/, generates the
   skill notes and a Knowledge Health report. Goes live after merge: copy the script into the vault and re-run the
   setup once (the daily job runs a pinned copy).
3. Populate the wiki from existing docs and verified lessons.
4. Read-only runtime tools `knowledge.search` (role scoped, cites ids, data class, freshness) and `skills.list`
   for the Oracle worker and Yusuf; the Mac app sends vault notes for review.
5. Knowledge & Skills inside existing pages (mockups first).
6. One real objective end to end.

## Cloud read path (step 4)

`server/knowledge/search.ts` serves approved knowledge to agents on the Oracle worker while the Macs are
off. There is no new store: it reads `atlas.memory_items` (vault notes arrive there only through
Knowledge review) with the existing visibility SQL (`memoryVisibility` through `missionMemoryActor`)
and the RAG-001 ranking and evidence check, using SELECT only.

- `knowledgeSearch(db, {agentId, question, limit ≤ 8, tag?, domain?})` returns items `{id, title, excerpt ≤ 300,
  verification, data_class, outside_model_ok, updated_at, age_days, tags, source}` plus `evidence {enough, level, reasons}`.
  `source.memory` is always `memory:<id>`, and skills copy it into their evidence list. `tag` filters on an exact tag
  (`skill:incident-investigation`), and `domain` filters on `domain:<skill domain>`.
- `data_class` is `memory_items.sensitivity`. `outside_model_ok` is a ceiling, not a permission: the agent's own grant
  still decides. Yusuf's Gemini grant is aggregate only, so no excerpt reaches Gemini for him.
- `skillsList(domain?)` serves the approved skill cards from `server/knowledge/skillCards.json`, generated from
  `src/skills/card.ts` and checked by `src/skills/serverCards.test.ts`.
- Wiring it into Yusuf's skills (#875) is the Yusuf thread's separate PR.
