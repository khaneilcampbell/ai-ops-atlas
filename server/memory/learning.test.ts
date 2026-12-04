import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { suggestionsOf, type MemoryOutcome } from "../../src/data/learning";
import { forAgent, forOwner, type DataEnv } from "../data/api";
import type { Db } from "../data/db";

// Slice 7: the learning loop. Synthetic data in PGlite only.
const M = new URL("../../db/migrations/", import.meta.url);
const sql = (f: string) => readFileSync(new URL(f, M), "utf8");
const WRITER = "w".repeat(40);
const ENV: DataEnv = { ATLAS_DATA_KEYS: `task-writer:${WRITER}` };
let pg: PGlite;
let db: Db;
beforeAll(() => {
  pg = new PGlite();
  db = { query: async <T,>(t: string, p: unknown[] = []) => (await pg.query<T>(t, p)).rows, tx: (fn) => pg.transaction((t) => fn({ query: async <T,>(q: string, p: unknown[] = []) => (await t.query<T>(q, p)).rows, tx: (f) => f(db) } as Db)) } as Db;
});
afterAll(async () => pg.close());
beforeEach(async () => {
  await db.query("DROP SCHEMA IF EXISTS atlas CASCADE");
  await pg.exec(sql("0001_atlas_core.sql"));
  await pg.exec(sql("0003_agent_memory.sql"));
});
const memory = async (title: string, kind: string, verified: boolean) =>
  (
    await db.query<{ id: string }>(
      `INSERT INTO atlas.memory_items (category, kind, title, content, area, agent_id, source_kind, source_ref, origin, created_by, updated_by, verification, verified_by, verified_at, use_count)
       VALUES ('operational', $2, $1, 'secret content', 'projects', 'site-builder', 'run', 'r', 'agent', 'site-builder', 'site-builder', $3, $4, $5, 4) RETURNING id`,
      [title, kind, verified ? "verified" : "unverified", verified ? "owner" : null, verified ? new Date().toISOString() : null],
    )
  )[0].id;
const judged = async (verdict: string, memoryIds: string[]) => {
  const [r] = await db.query<{ id: string }>("INSERT INTO atlas.agent_runs (agent_id, idempotency_key, status) VALUES ('site-builder', $1, $2) RETURNING id", [`k-${Math.random().toString(36).slice(2, 12)}`, verdict === "failed" ? "failed" : "succeeded"]);
  await db.query("INSERT INTO atlas.run_feedback (run_id, agent_id, verdict, memory_ids, created_by) VALUES ($1, 'site-builder', $2, $3, 'site-builder')", [r.id, verdict, memoryIds.join(",")]);
};
const get = (key: string | null) =>
  key
    ? forAgent(new Request("https://atlas.test/api/hooks/data/memory/learning", { headers: { authorization: `Bearer ${key}` } }), ENV, "memory/learning", { db, sink: () => {} })
    : forOwner(new Request("https://atlas.test/api/data/memory/learning", { headers: { "cf-access-authenticated-user-email": "k@example.com" } }), ENV, "memory/learning", { db, sink: () => {} });

describe("memory/learning", () => {
  it("joins memory to judged runs and suggests verify or review, with evidence and no content", async () => {
    const lesson = await memory("retry after rate limit", "lesson", false);
    const stale = await memory("old deploy steps", "procedure", true);
    for (const v of ["passed", "passed", "passed", "passed", "partial"]) await judged(v, [lesson]);
    for (const v of ["failed", "failed", "passed"]) await judged(v, [stale]);
    const res = await get(null);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { outcomes: MemoryOutcome[]; suggestions: { memoryId: string; action: string }[]; evidence: Record<string, number> };
    expect(body.outcomes.find((o) => o.memoryId === lesson)).toMatchObject({ judged: 5, passed: 4, partial: 1, failed: 0, given: 4 });
    expect(body.suggestions.map((s) => [s.memoryId, s.action])).toEqual([
      [lesson, "verify"],
      [stale, "review"],
    ]);
    expect(body.evidence).toEqual({ feedback: 8, feedbackWithMemory: 8 });
    expect(JSON.stringify(body)).not.toContain("secret content");
  });
  it("is owner-only", async () => {
    expect((await get(WRITER)).status).toBe(403);
  });
});

describe("suggestionsOf", () => {
  const o = (x: Partial<MemoryOutcome>): MemoryOutcome => ({ memoryId: "m", title: "t", kind: "lesson", verification: "unverified", agentId: null, given: 0, judged: 0, passed: 0, partial: 0, failed: 0, lastUsedAt: null, ...x });
  it("needs enough evidence and the right kind", () => {
    expect(suggestionsOf([o({ judged: 2, passed: 2 })])).toEqual([]);
    expect(suggestionsOf([o({ kind: "fact", judged: 5, passed: 5 })])).toEqual([]);
    expect(suggestionsOf([o({ judged: 5, passed: 3 })])).toEqual([]);
    expect(suggestionsOf([o({ judged: 5, passed: 4 })])[0].action).toBe("verify");
  });
});
