// Knowledge synthesis, rules only (skills/knowledge-synthesis/SKILL.md). Follows the method's steps
// with no model: keep provenance, drop duplicates (best-sourced copy kept), find items that disagree
// and flag them unresolved, classify each item, grade confidence from its evidence. It changes
// nothing: duplicates to retire are proposals for Khaneil's memory review queue.

export interface MemoryInput {
  id: string;
  title: string;
  content: string;
  /** Postgres memory_items.sensitivity. */
  sensitivity: "shared" | "internal" | "private" | "restricted";
  verification: "unverified" | "verified" | "disputed";
  sourceKind: string;
  sourceRef: string;
  sourceUrl?: string | null;
  missionId?: string | null;
  createdAt: string;
}

export interface SynthesisItem {
  statement: string;
  provenance: { source: string; mission_id?: string; memory_id: string };
  confidence: "high" | "medium" | "low";
  classification: "public" | "internal" | "private";
}

export interface Synthesis {
  items: SynthesisItem[];
  conflicts: { a: string; b: string; resolution: string }[];
  /** Duplicate memory ids Khaneil could retire, each with the id that is kept. */
  retire: { id: string; keep: string }[];
  /** Items left out: restricted, disputed or without provenance. */
  skipped: { id: string; why: string }[];
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
const MONEY = /\$\s?(\d[\d,]*(?:\.\d+)?)/g;
// Capitalized words that are not product or company names (sentence starters, plan tiers, sources).
const STOP = new Set(["The", "This", "That", "These", "Those", "Another", "Same", "One", "Two", "Its", "Their", "Finding", "Price", "Prices", "Plan", "Plans", "Per", "Month", "Monthly", "Annual", "Research", "Competitor", "Competitors", "Core", "Professional", "Agency", "Pro", "Freelancer", "Starter", "Business", "Enterprise", "Premium", "Basic", "Plus", "Team", "White"]);

const statementOf = (m: MemoryInput) => {
  const body = m.content.replace(/\s+/g, " ").trim();
  return (body.length > 280 ? `${body.slice(0, 277)}...` : body) || m.title.trim();
};
const sourceOf = (m: MemoryInput) => (m.sourceUrl && /^https:\/\//.test(m.sourceUrl) ? m.sourceUrl : m.sourceRef ? `${m.sourceKind} ${m.sourceRef}` : "");
const rank = (m: MemoryInput) => (m.verification === "verified" ? 4 : 0) + (m.sourceUrl ? 2 : 0) + (m.missionId ? 1 : 0);
const brands = (s: string) => new Set((s.match(/\b[A-Z][A-Za-z0-9]{2,}\b/g) ?? []).filter((w) => !STOP.has(w)));
const amounts = (s: string) => [...s.matchAll(MONEY)].map((m) => Number(m[1].replace(/,/g, "")));

/**
 * Prices said about each product, sentence by sentence. A sentence naming exactly one product gives it
 * that sentence's prices; a sentence naming none continues the last product; a sentence naming several
 * is skipped (its prices can't be attributed) and ends the run.
 */
export function pricesByBrand(text: string): Map<string, Set<number>> {
  const out = new Map<string, Set<number>>();
  let current: string | null = null;
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    const names = [...brands(sentence)];
    if (names.length > 1) {
      current = null;
      continue;
    }
    if (names.length === 1) current = names[0];
    if (!current) continue;
    for (const a of amounts(sentence)) out.set(current, new Set([...(out.get(current) ?? []), a]));
  }
  return out;
}

export function synthesize(rows: readonly MemoryInput[]): Synthesis {
  const skipped: Synthesis["skipped"] = [];
  const usable: MemoryInput[] = [];
  for (const m of rows) {
    const why = m.sensitivity === "restricted" ? "restricted memory is never read by a skill" : m.verification === "disputed" ? "disputed; Khaneil settles it first" : !sourceOf(m) ? "no provenance" : null;
    if (why) skipped.push({ id: m.id, why });
    else usable.push(m);
  }

  // Step 2: duplicates by normalized statement; keep the best-sourced, then the oldest.
  const groups = new Map<string, MemoryInput[]>();
  for (const m of usable) {
    const k = norm(statementOf(m));
    groups.set(k, [...(groups.get(k) ?? []), m]);
  }
  const kept: MemoryInput[] = [];
  const retire: Synthesis["retire"] = [];
  for (const g of groups.values()) {
    const [best, ...rest] = [...g].sort((a, b) => rank(b) - rank(a) || a.createdAt.localeCompare(b.createdAt));
    kept.push(best);
    for (const r of rest) retire.push({ id: r.id, keep: best.id });
  }

  // Step 3: two items that give the same product prices with nothing in common disagree. They are
  // flagged for Khaneil and never merged.
  const conflicts: Synthesis["conflicts"] = [];
  const prices = kept.map((m) => pricesByBrand(m.content));
  for (let i = 0; i < kept.length; i++)
    for (let j = i + 1; j < kept.length; j++)
      for (const [brand, pa] of prices[i]) {
        const pb = prices[j].get(brand);
        if (pb && ![...pa].some((x) => pb.has(x)))
          conflicts.push({
            a: `${brand}: ${[...pa].map((x) => `$${x}`).join(", ")} (memory ${kept[i].id})`,
            b: `${brand}: ${[...pb].map((x) => `$${x}`).join(", ")} (memory ${kept[j].id})`,
            resolution: "unresolved",
          });
      }

  const items = kept.map(
    (m): SynthesisItem => ({
      statement: statementOf(m),
      provenance: { source: sourceOf(m), memory_id: m.id, ...(m.missionId ? { mission_id: m.missionId } : {}) },
      confidence: m.verification === "verified" ? "high" : m.sourceUrl ? "medium" : "low",
      classification: m.sensitivity === "private" ? "private" : "internal",
    }),
  );
  return { items, conflicts, retire, skipped };
}
