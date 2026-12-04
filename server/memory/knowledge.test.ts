import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { forOwner, type DataEnv } from "../data/api";
import type { Db } from "../data/db";
import { AGENT_POLICIES, type Actor } from "../data/policy";
import { search } from "./service";

// Slice 6: verified knowledge shared between departments. Synthetic data in PGlite only.
const M = new URL("../../db/migrations/", import.meta.url);
const sql = (f: string) => readFileSync(new URL(f, M), "utf8");
const ENV: DataEnv = {};
let pg: PGlite;
let db: Db;
beforeAll(() => {
  pg = new PGlite();
  db = { query: async <T,>(t: string, p: unknown[] = []) => (await pg.query<T>(t, p)).rows, tx: (fn) => pg.transaction((t) => fn({ query: async <T,>(q: string, p: unknown[] = []) => (await t.query<T>(q, p)).rows, tx: (f) => f(db) } as Db)) } as Db;
});
afterAll(async () => pg.close());
const migrate = async (to: number) => {
  for (const f of ["0001_atlas_core", "0002_executive", "0003_agent_memory", "0004_engineering", "0005_missions", "0006_departments", "0007_life_strategy", "0008_run_provenance", "0009_knowledge_sharing"].slice(0, to)) await pg.exec(sql(`${f}.sql`));
};
beforeEach(async () => {
  await db.query("DROP SCHEMA IF EXISTS atlas CASCADE");
  await migrate(9);
});
const item = async (title: string, extra: { verified?: boolean; agent?: string; suspicious?: boolean; task?: string; content?: string } = {}) =>
  (
    await db.query<{ id: string }>(
      `INSERT INTO atlas.memory_items (category, kind, title, content, area, agent_id, task_key, source_kind, source_ref, origin, created_by, updated_by, verification, verified_by, verified_at, suspicious)
       VALUES ('operational', 'procedure', $1, $2, 'projects', $3, $4, 'run', 'r1', 'agent', 'site-builder', 'site-builder', $5, $6, $7, $8) RETURNING id`,
      [title, extra.content ?? "synthetic", extra.agent ?? "site-builder", extra.task ?? null, extra.verified === false ? "unverified" : "verified", extra.verified === false ? null : "owner", extra.verified === false ? null : new Date().toISOString(), extra.suspicious ? "instruction-like" : null],
    )
  )[0].id;
const owner = async (path: string, body?: unknown) => {
  const res = await forOwner(new Request(`https://atlas.test/api/data/${path}`, { method: body ? "POST" : "GET", body: body ? JSON.stringify(body) : undefined, headers: { "cf-access-authenticated-user-email": "k@example.com" } }), ENV, path, { db, sink: () => {} });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
};
// A key in the product department (no such live key yet; built here from task-writer's policy).
const productKey: Actor = { kind: "agent", id: "task-writer", name: "Task writer", policy: { ...AGENT_POLICIES["task-writer"], department: "product_growth" } };
const titles = async (actor: Actor) => (((await search({ db, actor, parts: ["memory", "search"], url: new URL("https://atlas.test/x?q=synthetic"), body: null })).body as { memory: { title: string }[] }).memory.map((m) => m.title)).sort();

describe("knowledge sharing", () => {
  it("shares only verified, clean memory, and only Khaneil can", async () => {
    const good = await item("deploy steps");
    const unverified = await item("guess", { verified: false });
    const held = await item("held", { suspicious: true });
    expect((await owner(`memory/${good}/share`, { department: "product_growth", note: "useful for launches" })).status).toBe(201);
    expect((await owner(`memory/${good}/share`, { department: "product_growth" })).json.result).toBe("already-shared");
    expect((await owner(`memory/${unverified}/share`, { department: "product_growth" })).status).toBe(409);
    expect((await owner(`memory/${held}/share`, { department: "product_growth" })).status).toBe(409);
    expect((await owner(`memory/${good}/share`, { department: "marketing" })).status).toBe(400);
    const events = await db.query("SELECT action, note FROM atlas.memory_events WHERE action = 'share'");
    expect(events).toEqual([{ action: "share", note: "product_growth: useful for launches" }]);
  });

  it("lets a department's key see knowledge shared with it, and nothing else of another agent's", async () => {
    const shared = await item("shared procedure synthetic");
    await item("private procedure synthetic");
    expect(await titles(productKey)).toEqual([]);
    await owner(`memory/${shared}/share`, { department: "product_growth" });
    expect(await titles(productKey)).toEqual(["shared procedure synthetic"]);
    // A key without a department, or in another department, still doesn't see it.
    expect(await titles({ ...productKey, policy: { ...productKey.policy, department: "ai_engineering" } } as Actor)).toEqual([]);
    expect(await titles({ ...productKey, policy: AGENT_POLICIES["task-writer"] } as Actor)).toEqual([]);
    // Disputed later: no longer visible, and counted as not verified.
    await db.query("UPDATE atlas.memory_items SET verification = 'disputed' WHERE id = $1", [shared]);
    expect(await titles(productKey)).toEqual([]);
    const d = ((await owner("knowledge/departments")).json.departments as { department: string; shared: number; notVerified: number }[]).find((x) => x.department === "product_growth");
    expect(d).toMatchObject({ shared: 1, notVerified: 1 });
  });

  it("unshares, and counts possible conflicts for the same task", async () => {
    const a = await item("a", { task: "site:deploy", content: "use blue-green" });
    const b = await item("b", { task: "site:deploy", content: "deploy in place" });
    for (const id of [a, b]) await owner(`memory/${id}/share`, { department: "ai_engineering" });
    let d = ((await owner("knowledge/departments")).json.departments as Record<string, unknown>[]).find((x) => x.department === "ai_engineering");
    expect(d).toMatchObject({ shared: 2, possibleConflicts: 1 });
    expect((await owner(`memory/${a}/unshare`, { department: "ai_engineering" })).json.result).toBe("unshared");
    d = ((await owner("knowledge/departments")).json.departments as Record<string, unknown>[]).find((x) => x.department === "ai_engineering");
    expect(d).toMatchObject({ shared: 1, possibleConflicts: 0 });
  });

  it("answers 503 before migration 0009, and the down migration removes it", async () => {
    await pg.exec(sql("0009_knowledge_sharing.down.sql"));
    expect((await owner("knowledge/departments")).status).toBe(503);
    const id = await item("x");
    expect((await owner(`memory/${id}/share`, { department: "product_growth" })).status).toBe(503);
    expect(await titles(productKey)).toEqual([]);
  });
});
