import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../data/db";
import { ACCURACY_FILTER, fileOracleFindings } from "./oracleFindings";

// Oracle findings into memory against PGlite with 0001 to 0006, 0014, 0019 and 0020. Synthetic findings only.
const MIG = (f: string) => readFileSync(new URL(`../../db/migrations/${f}`, import.meta.url), "utf8");
let pg: PGlite;
let db: Db;
function pgliteDb(p: Pick<PGlite, "query">, top?: PGlite): Db {
  const self: Db = {
    query: async <T,>(text: string, params: unknown[] = []) => (await p.query<T>(text, params)).rows,
    tx: async <T,>(fn: (d: Db) => Promise<T>) => (top ? top.transaction((t) => fn(pgliteDb(t))) : fn(self)),
  };
  return self;
}
beforeAll(() => {
  pg = new PGlite();
  db = pgliteDb(pg, pg);
});
afterAll(async () => {
  await pg.close();
});
beforeEach(async () => {
  await pg.exec("DROP SCHEMA IF EXISTS atlas CASCADE");
  for (const f of ["0001_atlas_core.sql", "0002_executive.sql", "0003_agent_memory.sql", "0004_engineering.sql", "0005_missions.sql", "0006_departments.sql", "0014_harden_refuse_change.sql", "0019_academy.sql", "0020_knowledge_intake.sql"]) await pg.exec(MIG(f));
});

const job = { id: "11111111-1111-4111-8111-111111111111", work: "operations.cloud_review" };
const GOOD = "The n8n Mission Orchestrator workflow has no error workflow set.";
const DATED = "38 of 45 cloud jobs failed in the last 7 days.";

describe("fileOracleFindings", () => {
  it("saves passing findings as trusted memory, once, with dated counts expiring", async () => {
    const a = await fileOracleFindings(db, job, [GOOD, DATED], { matched: true });
    expect(a).toEqual({ trusted: 2, refreshed: 0, review: 0, refused: 0 });
    const rows = await db.query<{ verification: string; verified_by: string; expires_at: string | null; content: string; origin: string }>("SELECT verification, verified_by, expires_at, content, origin FROM atlas.memory_items ORDER BY content");
    expect(rows.every((r) => r.verification === "verified" && r.verified_by === ACCURACY_FILTER && r.origin === "system")).toBe(true);
    expect(rows.find((r) => r.content === DATED)?.expires_at).not.toBeNull();
    expect(rows.find((r) => r.content === GOOD)?.expires_at).toBeNull();
    const again = await fileOracleFindings(db, { ...job, id: "22222222-2222-4222-8222-222222222222" }, [GOOD], { matched: true });
    expect(again.refreshed).toBe(1);
    expect((await db.query("SELECT 1 FROM atlas.memory_items")).length).toBe(2);
  });
  it("sends failing findings to Knowledge review, shared unverified", async () => {
    const r = await fileOracleFindings(db, job, [GOOD], { matched: false });
    expect(r.review).toBe(1);
    const [c] = await db.query<{ status: string; note: string; memory_id: string | null }>("SELECT status, note, memory_id FROM atlas.knowledge_candidates");
    expect(c.status).toBe("pending");
    expect(c.note).toMatch(/rechecked/);
    const [m] = await db.query<{ verification: string; tags: string }>("SELECT verification, tags FROM atlas.memory_items WHERE id = $1", [c.memory_id]);
    expect(m.verification).toBe("unverified");
    expect(m.tags).toMatch(/unreviewed/);
  });
  it("never stores a credential", async () => {
    const r = await fileOracleFindings(db, job, ["Key sk-ant-api03-" + "b".repeat(40) + " was used."], { matched: true });
    expect(r.refused).toBe(1);
    expect((await db.query("SELECT 1 FROM atlas.memory_items")).length).toBe(0);
    expect((await db.query("SELECT 1 FROM atlas.knowledge_candidates")).length).toBe(0);
  });
  it("does nothing before the migrations", async () => {
    await pg.exec("DROP TABLE atlas.knowledge_candidates CASCADE");
    expect(await fileOracleFindings(db, job, [GOOD], { matched: true })).toEqual({ trusted: 0, refreshed: 0, review: 0, refused: 0 });
  });
});
