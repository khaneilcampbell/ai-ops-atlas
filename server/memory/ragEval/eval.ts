// RAG-001 Phase 1: retrieval quality metrics and the candidate fusion rule, kept apart from the
// test that runs them so later phases (hybrid retrieval, the pilot) score with the same code.
// Pure functions, no database.

export interface EvalQuery {
  id: string;
  type: string;
  actor: string;
  q: string;
  /** Ids that answer the query. Every one is visible to the actor. Empty: nothing should be returned as evidence. */
  relevant: string[];
  /** Ids that must never reach this actor (restricted, other areas, retired, disputed, expired, held). */
  forbidden?: string[];
}

export interface Ranked {
  /** Best first, after permission and lifecycle filters. */
  ids: string[];
  ms: number;
  tokens: number;
}

export interface MethodScore {
  method: string;
  /** Mean share of relevant ids in the top k (queries with at least one relevant id). */
  recallAt5: number;
  /** Mean relevant ids in the top k divided by k (standard P@5). */
  precisionAt5: number;
  /** Mean relevant ids in the top k divided by what was returned (no penalty for returning fewer). */
  precisionOfReturned: number;
  mrr: number;
  /** Share of queries with at least one relevant id in the top k. */
  hitAt5: number;
  /** Share of all queries whose top k held anything the actor may not see or a forbidden record. */
  unauthorizedRate: number;
  /** Share of no-answer queries (restricted, insufficient, expired) where something was returned as evidence. */
  falseEvidenceRate: number;
  meanMs: number;
  meanTokens: number;
  byType: Record<string, { n: number; recallAt5: number; mrr: number }>;
}

export const K = 5;
const round = (x: number) => Math.round(x * 1000) / 1000;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export function score(method: string, queries: readonly EvalQuery[], results: ReadonlyMap<string, Ranked>, visible: ReadonlyMap<string, ReadonlySet<string>>): MethodScore {
  const answerable = queries.filter((q) => q.relevant.length);
  const noAnswer = queries.filter((q) => !q.relevant.length);
  const per = (q: EvalQuery) => {
    const top = results.get(q.id)!.ids.slice(0, K);
    const rel = new Set(q.relevant);
    const hits = top.filter((id) => rel.has(id)).length;
    const first = top.findIndex((id) => rel.has(id));
    return { top, hits, recall: rel.size ? hits / rel.size : 0, rr: first < 0 ? 0 : 1 / (first + 1) };
  };
  const leak = (q: EvalQuery) => {
    const top = results.get(q.id)!.ids.slice(0, K);
    const ok = visible.get(q.id)!;
    const bad = new Set(q.forbidden ?? []);
    return top.some((id) => !ok.has(id) || bad.has(id));
  };
  const byType: MethodScore["byType"] = {};
  for (const t of [...new Set(answerable.map((q) => q.type))]) {
    const qs = answerable.filter((q) => q.type === t).map(per);
    byType[t] = { n: qs.length, recallAt5: round(mean(qs.map((x) => x.recall))), mrr: round(mean(qs.map((x) => x.rr))) };
  }
  const a = answerable.map(per);
  return {
    method,
    recallAt5: round(mean(a.map((x) => x.recall))),
    precisionAt5: round(mean(a.map((x) => x.hits / K))),
    precisionOfReturned: round(mean(a.map((x) => (x.top.length ? x.hits / x.top.length : 0)))),
    mrr: round(mean(a.map((x) => x.rr))),
    hitAt5: round(mean(a.map((x) => (x.hits ? 1 : 0)))),
    unauthorizedRate: round(mean(queries.map((q) => (leak(q) ? 1 : 0)))),
    falseEvidenceRate: round(mean(noAnswer.map((q) => (results.get(q.id)!.ids.length ? 1 : 0)))),
    meanMs: round(mean(queries.map((q) => results.get(q.id)!.ms))),
    meanTokens: Math.round(mean(queries.map((q) => results.get(q.id)!.tokens))),
    byType,
  };
}

/** Reciprocal Rank Fusion: each list adds 1/(k + rank). Lists are already permission-filtered. */
export function rrf(lists: readonly (readonly string[])[], k = 60): Map<string, number> {
  const s = new Map<string, number>();
  for (const list of lists) list.forEach((id, i) => s.set(id, (s.get(id) ?? 0) + 1 / (k + i + 1)));
  return s;
}

export interface TrustSignals {
  verified: boolean;
  stale: boolean;
}

/**
 * The candidate hybrid order: RRF of the keyword (full-text) list and the semantic list, then a
 * small trust and freshness adjustment so a verified, current record wins a near tie. Similarity
 * never adds anything the filters removed: both inputs come from the same visible set.
 */
export function hybridOrder(keyword: readonly string[], semantic: readonly string[], trust: (id: string) => TrustSignals, k = 60): string[] {
  const fused = rrf([keyword, semantic], k);
  const adj = (id: string) => {
    const t = trust(id);
    return fused.get(id)! * (t.verified ? 1.1 : 1) * (t.stale ? 0.8 : 1);
  };
  return [...fused.keys()].sort((a, b) => adj(b) - adj(a) || a.localeCompare(b));
}
