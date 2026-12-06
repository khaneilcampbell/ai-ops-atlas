import type { KnowledgeHit } from "../intelligenceCore/knowledge";
import { searchTerms } from "../intelligenceCore/knowledge";
import type { ObjectiveRecord } from "./goalEngine";

// Atlas Intelligence 2.0, Phase 3: what an objective may draw from organizational memory. Atlas
// already keeps one memory with categories, provenance and verification (atlas.memory_items, 0003)
// and one search across it, this device and the Output Library (intelligenceCore/knowledge.ts).
// This adds the rules an objective follows when it reads them:
//
// - Only verified, unflagged, current items are handed on as facts. Everything else is a lead,
//   labelled as one, and never presented as fact.
// - Every item keeps its provenance line (where it came from, who verified it).
// - A retrieval budget: at most `items` hits and `chars` characters, facts first, so an objective
//   can't pull the whole memory into a plan.
// - An objective in a personal domain (wellbeing, lifestyle, impact, finance) reads nothing from
//   organizational memory: those areas stay with Khaneil.
//
// The relationship table between memories, objectives and missions needs a migration; it is
// proposed in docs/intelligence/memory.md and not added until Khaneil approves it.

export interface MemoryBudget {
  items: number;
  chars: number;
}
export const MEMORY_BUDGET: MemoryBudget = { items: 6, chars: 3000 };

export type MemoryRole = "fact" | "lead";
export interface ObjectiveMemoryItem {
  key: string;
  role: MemoryRole;
  title: string;
  snippet: string;
  provenance: string;
  link: string | null;
}

export interface ObjectiveMemory {
  terms: string[];
  facts: ObjectiveMemoryItem[];
  leads: ObjectiveMemoryItem[];
  /** Hits left out to stay inside the budget. */
  left: number;
  /** Why nothing was read, when nothing was. */
  closed: string | null;
}

const PRIVATE_DOMAINS = new Set(["wellbeing", "lifestyle", "impact", "finance"]);

/** The search words for an objective (title, outcome and criteria). */
export const objectiveTerms = (o: Pick<ObjectiveRecord, "title" | "targetOutcome" | "successCriteria">): string[] =>
  searchTerms([o.title, o.targetOutcome, ...o.successCriteria].join(" "));

/** A hit an agent may rely on: verified (or an approved output), not flagged, not stale, not an example. */
export const isFact = (h: KnowledgeHit): boolean =>
  (h.trust === "verified" || h.trust === "approved") && !h.flags.length && !h.stale && !h.sample;

const provenanceOf = (h: KnowledgeHit): string =>
  `${h.trustLabel} · ${h.source}${h.at ? ` · ${h.at.slice(0, 10)}` : ""}`;

/** What the objective may use from the merged knowledge hits, inside the budget. */
export function memoryForObjective(o: Pick<ObjectiveRecord, "title" | "targetOutcome" | "successCriteria" | "domain">, hits: readonly KnowledgeHit[], budget: MemoryBudget = MEMORY_BUDGET): ObjectiveMemory {
  const terms = objectiveTerms(o);
  if (o.domain && PRIVATE_DOMAINS.has(o.domain))
    return { terms, facts: [], leads: [], left: hits.length, closed: "Personal objectives don't read organizational memory." };
  const ranked = [...hits].filter((h) => h.matches > 0).sort((a, b) => Number(isFact(b)) - Number(isFact(a)) || b.matches - a.matches);
  const facts: ObjectiveMemoryItem[] = [];
  const leads: ObjectiveMemoryItem[] = [];
  let chars = 0;
  for (const h of ranked) {
    const snippet = h.snippet.slice(0, 400);
    if (facts.length + leads.length >= budget.items || chars + snippet.length > budget.chars) break;
    chars += snippet.length;
    const item: ObjectiveMemoryItem = { key: h.key, role: isFact(h) ? "fact" : "lead", title: h.title, snippet, provenance: provenanceOf(h), link: h.link };
    (item.role === "fact" ? facts : leads).push(item);
  }
  return { terms, facts, leads, left: hits.length - facts.length - leads.length, closed: null };
}
