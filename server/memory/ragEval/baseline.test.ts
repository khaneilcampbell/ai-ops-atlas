import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { askMemory } from "../../../src/data/memoryIntel";
import { terms } from "../../../src/intelligence/retrieval";
import type { Db } from "../../data/db";
import { missionMemoryActor, rankForMission } from "../center";
import { MEMORY_COLUMNS, memoryVisibility, pick, rowOf, toContext } from "../service";
import { hybridOrder, K, score, type EvalQuery, type MethodScore, type Ranked } from "./eval";

// RAG-001 Phase 1 retrieval baseline. Loads the sanitized corpus into PostgreSQL (PGlite) with the
// real migrations, then asks every labeled query through each retrieval method Atlas has today, as
// the agent the query names, through the production visibility SQL (memoryVisibility). Semantic
// rankings come from ops/rag/embed-bench.py (all-MiniLM-L6-v2, exact search), committed beside the
// corpus so this test needs no model. RAG_EVAL_OUT=<file> writes the full results for the report.

const MIG = (f: string) => readFileSync(new URL(`../../../db/migrations/${f}`, import.meta.url), "utf8");
const DIR = new URL("./", import.meta.url);
type Item = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const corpus = JSON.parse(readFileSync(new URL("corpus.json", DIR), "utf8")) as { duplicateSectionsSkipped: number; items: Item[] };
const queries = (JSON.parse(readFileSync(new URL("queries.json", DIR), "utf8")) as { queries: EvalQuery[] }).queries;
const semantic = JSON.parse(readFileSync(new URL("semantic-rankings.json", DIR), "utf8")) as {
  corpusSha256: string;
  rankings: Record<string, [string, number][]>;
  timing: { queryP50Ms: number };
  [k: string]: unknown;
};
const AGENTS: Record<string, string> = { andre: "benjaire-ops-monitor", leila: "benjaire-product-lab", marcus: "trade-desk" };
/** Below this cosine a semantic match is treated as no evidence. Fixed before measuring, not tuned on these queries. */
export const SEMANTIC_FLOOR = 0.3;

let pg: PGlite;
const uuidOf = new Map<string, string>();
const labelOf = new Map<string, string>();
const db: Db = {
  query: async <T,>(text: string, params: unknown[] = []) => (await pg.query<T>(text, params)).rows,
  tx: async <T,>(fn: (d: Db) => Promise<T>) => fn(db),
};
const results: Record<string, Map<string, Ranked>> = {};
const visible = new Map<string, Set<string>>();
const scores: MethodScore[] = [];
/** The mission hand-over's evidence label per query (RAG-001 Phase 2 evidence rule). */
const missionEvidence = new Map<string, string>();

/** Same id on every run, so ties (broken by id in every method) rank the same way each time. */
const stableUuid = (label: string) => createHash("sha256").update(label).digest("hex").slice(0, 32).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");

async function load() {
  const day = 86_400_000;
  for (const it of corpus.items) {
    const verified = it.verification !== "unverified";
    const owner = it.category === "human_approved" || it.category === "project_knowledge";
    const [r] = await db.query<{ id: string }>(
      `INSERT INTO atlas.memory_items (id, category, kind, title, content, tags, area, agent_id, sensitivity, source_kind, source_ref, verification, verified_by, verified_at,
         suspicious, task_key, error_class, expires_at, review_at, retired_at, origin, created_by, updated_by)
       VALUES ($22,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$21) RETURNING id`,
      [
        it.category, it.kind, it.title, it.content, it.tags, it.area, it.agent_id, it.sensitivity, it.source_kind, it.source_ref, it.verification,
        verified ? "Khaneil" : null, verified ? new Date().toISOString() : null, it.suspicious ?? null, it.task_key ?? null, it.error_class ?? null,
        it.category === "working" ? new Date(Date.now() + (it.expired ? -day : 7 * day)).toISOString() : null,
        it.review_at === "past" ? new Date(Date.now() - day).toISOString() : null,
        it.retired ? new Date().toISOString() : null,
        owner ? "owner" : "agent", owner ? "Khaneil" : (it.agent_id ?? "academy"),
        stableUuid(it.id),
      ],
    );
    uuidOf.set(it.id, r.id);
    labelOf.set(r.id, it.id);
  }
}

async function visibleRows(actorKey: string) {
  const actor = missionMemoryActor(AGENTS[actorKey], "business");
  const params: unknown[] = [];
  const where = memoryVisibility(actor, params);
  return { actor, params, where, rows: (await db.query(`SELECT ${MEMORY_COLUMNS} FROM atlas.memory_items m WHERE ${where} ORDER BY m.updated_at DESC LIMIT 300`, params)).map(rowOf) };
}

/** How often the mission label says strong, weak or none, for answerable and unanswerable questions. */
const evidenceTally = () => {
  const out = { answerable: { strong: 0, weak: 0, none: 0 }, unanswerable: { strong: 0, weak: 0, none: 0 } };
  for (const q of queries) out[q.relevant.length ? "answerable" : "unanswerable"][missionEvidence.get(q.id) as "strong" | "weak" | "none"]++;
  return out;
};

const perQuery = () => queries.map((q) => ({ id: q.id, type: q.type, relevant: q.relevant, ...Object.fromEntries(Object.entries(results).map(([m, r]) => [m, r.get(q.id)!.ids])) }));

const tokensOf = (ids: string[], rowsById: Map<string, ReturnType<typeof rowOf>>, now: number) =>
  ids.slice(0, K).reduce((a, id) => a + toContext(rowsById.get(uuidOf.get(id)!)!, now).tokens, 0);

beforeAll(async () => {
  pg = new PGlite();
  for (const m of ["0001_atlas_core.sql", "0002_executive.sql", "0003_agent_memory.sql", "0004_engineering.sql", "0005_missions.sql", "0006_departments.sql", "0014_harden_refuse_change.sql", "0019_academy.sql"]) await pg.exec(MIG(m));
  await load();
  for (const name of ["mission_before", "mission", "ask", "fts_and", "fts_or", "semantic", "hybrid", "hybrid_ask"]) results[name] = new Map();
  const now = Date.now();
  for (const q of queries) {
    const { rows, params, where } = await visibleRows(q.actor);
    const byId = new Map(rows.map((r) => [r.id, r]));
    const vis = new Set(rows.map((r) => labelOf.get(r.id)!));
    visible.set(q.id, vis);
    const ids = (uuids: string[]) => uuids.map((u) => labelOf.get(u)!);
    const put = (m: string, list: string[], ms: number) => results[m].set(q.id, { ids: list.slice(0, K), ms, tokens: tokensOf(list, byId, now) });

    // 1a. Mission retrieval before RAG-001 Phase 2 (pick in server/memory/service.ts): trusted
    //     (verified, standing policies first) within 1,200 tokens, then at most 3 unverified leads within 500.
    let t = performance.now();
    const want = { words: terms(q.q).slice(0, 20), tags: [], taskKey: null, workflowId: null, projectId: null, errorClasses: [] };
    const trusted = pick(rows.filter((r) => r.verification === "verified"), want, 1200, now, false).items;
    const leads = pick(rows.filter((r) => r.verification !== "verified"), want, 500, now, false, 3).items;
    put("mission_before", ids([...trusted, ...leads].map((i) => i.id)), performance.now() - t);

    // 1b. Mission retrieval now (rankForMission, used by memoryForMission): the question as the task's
    //     objective, policies kept out of the ranked knowledge.
    t = performance.now();
    const mission = rankForMission(rows, { title: "", objective: q.q, work: "", planKey: "eval", attempt: 1 }, now);
    put("mission", ids(mission.rankedIds), performance.now() - t);
    missionEvidence.set(q.id, mission.evidence);

    // 2. Ask Memory (src/data/memoryIntel.ts askMemory), verified and unverified merged by score.
    t = performance.now();
    const ans = askMemory(q.q, rows, now, 10);
    const askList = ids([...ans.verified, ...ans.unverified].sort((a, b) => b.score - a.score).map((h) => h.id));
    const askMs = performance.now() - t;
    put("ask", askList, askMs);

    // 3. PostgreSQL full text on 0019's generated `search` column, inside the same visibility SQL.
    t = performance.now();
    const and = await db.query<{ id: string }>(
      `SELECT m.id FROM atlas.memory_items m WHERE ${where} AND m.search @@ websearch_to_tsquery('english', $${params.length + 1})
       ORDER BY ts_rank_cd(m.search, websearch_to_tsquery('english', $${params.length + 1})) DESC, m.id LIMIT 20`,
      [...params, q.q],
    );
    put("fts_and", ids(and.map((r) => r.id)), performance.now() - t);
    t = performance.now();
    const orq = `(SELECT to_tsquery('english', string_agg(lexeme, ' | ')) FROM unnest(to_tsvector('english', $${params.length + 1})))`;
    const or = await db.query<{ id: string }>(
      `SELECT m.id FROM atlas.memory_items m WHERE ${where} AND m.search @@ ${orq} ORDER BY ts_rank_cd(m.search, ${orq}) DESC, m.id LIMIT 20`,
      [...params, q.q],
    );
    const ftsOr = ids(or.map((r) => r.id));
    put("fts_or", ftsOr, performance.now() - t);

    // 4. Exact semantic search: precomputed cosine order, permission filter first, then the floor.
    const sem = (semantic.rankings[q.id] ?? []).filter(([id, s]) => vis.has(id) && s >= SEMANTIC_FLOOR).map(([id]) => id);
    put("semantic", sem, semantic.timing.queryP50Ms);

    // 5. Hybrid candidate: RRF(full text OR, semantic) with the trust and freshness adjustment.
    t = performance.now();
    const trust = (id: string) => {
      const r = byId.get(uuidOf.get(id)!)!;
      return { verified: r.verification === "verified", stale: !!r.review_at && Date.parse(r.review_at) <= now };
    };
    put("hybrid", hybridOrder(ftsOr, sem, trust), performance.now() - t + semantic.timing.queryP50Ms);
    // 6. The same fusion with Ask Memory's word scoring as the keyword branch.
    t = performance.now();
    put("hybrid_ask", hybridOrder(askList, sem, trust), performance.now() - t + askMs + semantic.timing.queryP50Ms);
  }
  for (const [m, r] of Object.entries(results)) scores.push(score(m, queries, r, visible));
  if (process.env.RAG_EVAL_OUT) {
    writeFileSync(process.env.RAG_EVAL_OUT, JSON.stringify({ scores: scores.map(({ meanMs: _ms, ...s }) => s), missionEvidence: evidenceTally(), perQuery: perQuery() }, null, 1) + "\n");
    console.log(JSON.stringify(scores.map((s) => [s.method, s.meanMs])));
  }
}, 60_000);

afterAll(async () => {
  await pg.close();
});

describe("RAG-001 retrieval baseline", () => {
  it("has a labeled set of at least 40 queries covering every required kind", () => {
    expect(queries.length).toBeGreaterThanOrEqual(40);
    for (const t of ["exact", "paraphrase", "terminology", "strategy", "history", "procedure", "failure", "policy", "cross-department", "restricted", "lifecycle", "insufficient"]) {
      expect(queries.some((q) => q.type === t), t).toBe(true);
    }
  });

  it("labels only what the actor may read, and the semantic rankings match this corpus", () => {
    for (const q of queries) for (const id of q.relevant) expect(visible.get(q.id)!.has(id), `${q.id} ${id}`).toBe(true);
    for (const q of queries) for (const id of q.forbidden ?? []) expect(visible.get(q.id)!.has(id), `${q.id} ${id}`).toBe(false);
    const sha = createHash("sha256").update(JSON.stringify(corpus.items.map((i) => [i.id, i.title, i.content]))).digest("hex");
    expect(semantic.corpusSha256, "rerun ops/rag/embed-bench.py after editing the corpus").toBe(sha);
  });

  it("never returns anything unauthorized, retired, disputed, expired or held, in any method", () => {
    for (const s of scores) expect(s.unauthorizedRate, s.method).toBe(0);
  });

  it("reproduces the committed baseline exactly (the numbers in docs/rag/phase-1-baseline.md)", () => {
    const committed = JSON.parse(readFileSync(new URL("baseline-results.json", DIR), "utf8")) as { scores: Omit<MethodScore, "meanMs">[]; missionEvidence: unknown; perQuery: unknown[] };
    expect(scores.map(({ meanMs: _ms, ...s }) => s)).toEqual(committed.scores);
    expect(evidenceTally()).toEqual(committed.missionEvidence);
    expect(perQuery()).toEqual(committed.perQuery);
  });

  it("Phase 2 mission hand-over: at least Ask Memory's recall, far above the old one, policies still found", () => {
    const by = Object.fromEntries(scores.map((s) => [s.method, s]));
    expect(by.mission.recallAt5).toBeGreaterThanOrEqual(by.ask.recallAt5);
    expect(by.mission.recallAt5).toBeGreaterThan(by.mission_before.recallAt5 + 0.5);
    expect(by.mission.byType.policy.recallAt5).toBeGreaterThanOrEqual(by.mission_before.byType.policy.recallAt5);
  });

  it("hybrid candidate keeps exact-match and policy recall of the best keyword branch (no regression)", () => {
    const by = Object.fromEntries(scores.map((s) => [s.method, s]));
    expect(by.hybrid.byType.exact.recallAt5).toBeGreaterThanOrEqual(by.fts_or.byType.exact.recallAt5);
    expect(by.hybrid.byType.policy.recallAt5).toBeGreaterThanOrEqual(by.fts_or.byType.policy.recallAt5);
  });
});
