import type { Db } from "../data/db";
import { MEMORY_COLUMNS, memoryVisibility, rowOf } from "../memory/service";
import { missionMemoryActor } from "../memory/center";
import type { MemoryRow } from "../../src/data/memory";
import { assessEvidence, rankByQuestion } from "../../src/data/memoryIntel";
import SKILL_CARDS from "./skillCards.json";

// ATLAS-KNOW-001 step 4: the cloud read path for approved knowledge, so Yusuf (and any agent on the
// Oracle worker) can search it while Khaneil's Macs are off. Nothing new is stored: it reads
// atlas.memory_items, where the vault's raw/ and wiki/ notes arrive only through Knowledge review,
// with the same visibility SQL as every agent read (memoryVisibility via missionMemoryActor: the
// mission's areas, shared or internal sensitivity, the agent's own key limits, never restricted,
// disputed or held text) and the same ranking and evidence check as Ask Memory (RAG-001).
// SELECT only: it logs no event and counts no use, so a search never changes a record.
//
// data_class and outside_model_ok are a CEILING, not a permission. They say the most an item's data
// class would allow; the agent's own grant still decides what may leave Atlas. Yusuf's Gemini grant is
// aggregate only (counts and states), so no excerpt from here may reach Gemini for him whatever
// outside_model_ok says. Model selection (YUSUF-002A) maps shared to public and internal to private.

export const KNOWLEDGE_SEARCH_MAX = 8;
export const KNOWLEDGE_EXCERPT_MAX = 300;
const SCAN_ROWS = 300;

/** memory_items.sensitivity. This path can only ever return shared or internal (missionMemoryActor). */
export type DataClass = "shared" | "internal" | "private" | "restricted";
/** Highest class an outside model may ever see; a ceiling only (see the note above). */
export const OUTSIDE_MODEL_CEILING: readonly DataClass[] = ["shared", "internal"];

export interface KnowledgeItem {
  id: string;
  title: string;
  excerpt: string;
  verification: string;
  data_class: DataClass;
  outside_model_ok: boolean;
  updated_at: string;
  age_days: number;
  tags: string[];
  /** Stable: "memory:<id>" plus the row's own source reference. Skills copy it into their evidence list. */
  source: { memory: string; ref: string | null; url: string | null; kind: string | null };
}

export interface KnowledgeSearchResult {
  question: string;
  items: KnowledgeItem[];
  evidence: { enough: boolean; level: "strong" | "weak" | "none"; reasons: string[] };
}

export interface KnowledgeQuery {
  agentId: string;
  question: string;
  limit?: number;
  /** Exact tag every item must carry, e.g. "skill:incident-investigation" or "mission:ATLAS-022". */
  tag?: string;
  /** Skill domain: keeps items tagged domain:<id> (see src/skills/types.ts SKILL_DOMAINS). */
  domain?: string;
}

const TAG_RE = /^[a-z][a-z0-9_-]{0,30}:[A-Za-z0-9._@-]{1,80}$/;
const clean = (s: unknown, max: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Pure: rank visible rows, filter by tag/domain, shape the answer. Exported for tests. */
export function searchRows(rows: readonly (MemoryRow & { sensitivity?: string })[], q: Omit<KnowledgeQuery, "agentId">, now: number): KnowledgeSearchResult {
  const question = clean(q.question, 400);
  const limit = Math.max(1, Math.min(KNOWLEDGE_SEARCH_MAX, Math.floor(Number(q.limit) || KNOWLEDGE_SEARCH_MAX)));
  const want = [q.tag && TAG_RE.test(q.tag) ? q.tag : null, q.domain && /^[a-z-]{2,40}$/.test(q.domain) ? `domain:${q.domain}` : null].filter((t): t is string => !!t);
  const scoped = rows.filter((m) => want.every((t) => m.tags.includes(t)));
  const ranked = question ? rankByQuestion(question, scoped) : [];
  const check = assessEvidence(question, ranked, now);
  const classOf = new Map(scoped.map((m) => [m.id, String(m.sensitivity ?? "internal")]));
  const items = ranked.slice(0, limit).map(({ m }): KnowledgeItem => {
    const raw = classOf.get(m.id);
    const cls = (raw && ["shared", "internal", "private", "restricted"].includes(raw) ? raw : "internal") as DataClass;
    return {
      id: m.id,
      title: clean(m.title, 160),
      excerpt: clean(m.content, KNOWLEDGE_EXCERPT_MAX),
      verification: m.verification,
      data_class: cls,
      outside_model_ok: OUTSIDE_MODEL_CEILING.includes(cls),
      updated_at: m.updated_at,
      age_days: Math.max(0, Math.floor((now - Date.parse(m.updated_at)) / 86_400_000)),
      tags: m.tags.slice(0, 20),
      source: { memory: `memory:${m.id}`, ref: m.source_ref ?? null, url: m.source_url ?? null, kind: m.source_kind ?? null },
    };
  });
  return { question, items, evidence: { enough: check.evidence === "strong", level: check.evidence, reasons: check.reasons } };
}

/** knowledge_search: approved and screened knowledge the agent may read, ranked for one question. */
export async function knowledgeSearch(db: Db, q: KnowledgeQuery, now = Date.now()): Promise<KnowledgeSearchResult> {
  const actor = missionMemoryActor(q.agentId);
  if (actor.kind !== "agent" || !actor.policy.areas.length || !actor.policy.documents.length) return searchRows([], q, now);
  const params: unknown[] = [];
  const visible = memoryVisibility(actor, params);
  const rows = (await db.query(`SELECT ${MEMORY_COLUMNS}, m.sensitivity FROM atlas.memory_items m WHERE ${visible} ORDER BY m.updated_at DESC LIMIT ${SCAN_ROWS}`, params)).map((r) => ({
    ...rowOf(r),
    sensitivity: String((r as { sensitivity?: unknown }).sensitivity ?? "internal"),
  }));
  return searchRows(rows, q, now);
}

export type ServerSkillCard = (typeof SKILL_CARDS)[number];

/** skills_list: approved skill cards (src/skills/card.ts), generated into skillCards.json and checked by a test. */
export function skillsList(domain?: string): ServerSkillCard[] {
  return domain ? SKILL_CARDS.filter((c) => c.domain === domain) : [...SKILL_CARDS];
}
