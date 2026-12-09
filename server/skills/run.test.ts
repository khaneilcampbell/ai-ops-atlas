import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { proficiency } from "../../src/skills/proficiency";
import { forAgent, forOwner, type DataEnv } from "../data/api";
import type { Db } from "../data/db";

// Rules-only skill runs (Skills Engine step 3) against PGlite with migrations 0001, 0003 and 0005.
const MIG = (n: string) => readFileSync(new URL(`../../db/migrations/${n}.sql`, import.meta.url), "utf8");
const KEY = "k".repeat(40);
const ENV: DataEnv = { ATLAS_DATA_KEYS: `task-writer:${KEY}` };
const BASE = "https://atlas.test";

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
  await db.query("DROP SCHEMA IF EXISTS atlas CASCADE");
  await pg.exec(MIG("0001_atlas_core"));
  await db.query("INSERT INTO atlas.schema_migrations (version, name) VALUES (1, 'atlas_core')");
  await pg.exec(MIG("0003_agent_memory"));
  await db.query("INSERT INTO atlas.schema_migrations (version, name) VALUES (3, 'agent_memory')");
});

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const deps = () => ({ db, sink: (e: unknown) => { if (process.env.DBG) console.log(JSON.stringify(e)); } });
async function owner(method: string, path: string, body?: unknown) {
  const req = new Request(`${BASE}/api/data/${path}`, { method, headers: { "content-type": "application/json", "cf-access-authenticated-user-email": "khaneil@example.com" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const res = await forOwner(req, ENV, path, deps());
  return { status: res.status, json: (await res.json()) as J };
}
async function agent(method: string, path: string, body?: unknown) {
  const req = new Request(`${BASE}/api/data/${path}`, { method, headers: { "content-type": "application/json", authorization: `Bearer ${KEY}`, "idempotency-key": `t-${Math.random().toString(36).slice(2, 12)}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  const res = await forAgent(req, ENV, path, deps());
  return { status: res.status, json: (await res.json()) as J };
}

async function seed(title: string, content: string, extra: Partial<{ verification: string; sensitivity: string; source_url: string }> = {}) {
  await db.query(
    `INSERT INTO atlas.memory_items (category, kind, title, content, area, sensitivity, source_kind, source_ref, source_url, verification, origin, created_by, updated_by)
     VALUES ('operational', 'lesson', $1, $2, 'projects', $3, 'agent', 'seed', $4, $5, 'agent', 'seed', 'seed')`,
    [title, content, extra.sensitivity ?? "internal", extra.source_url ?? null, extra.verification ?? "unverified"],
  );
}

describe("POST skills/<id>/run", () => {
  beforeEach(async () => {
    for (let i = 0; i < 3; i++) await seed("n8n refused the task", "n8n answered 403 for the start call.");
    await seed("Secret", "Never handed over.", { sensitivity: "restricted" });
  });

  it("dry run grades the deliverable and writes nothing", async () => {
    const r = await owner("POST", "skills/knowledge-synthesis/run", { agentId: "documentation-lead" });
    expect(r.status).toBe(200);
    expect(r.json.result).toBe("dry_run");
    expect(r.json.skill).toBe("skill:knowledge-synthesis@1.1.0");
    expect(r.json.check.pass).toBe(true);
    expect(r.json.deliverable.retire).toHaveLength(2);
    expect(JSON.stringify(r.json.deliverable)).not.toContain("Never handed over");
    expect((await db.query("SELECT 1 FROM atlas.agent_runs")).length).toBe(0);
  });

  it("refuses an unknown skill, an unauthorized agent and agents calling it", async () => {
    expect((await owner("POST", "skills/deep-research/run", { agentId: "market-research" })).status).toBe(404);
    expect((await owner("POST", "skills/knowledge-synthesis/run", { agentId: "market-research" })).status).toBe(403);
    expect((await agent("POST", "skills/knowledge-synthesis/run", { agentId: "documentation-lead" })).status).toBe(403);
    expect((await agent("GET", "skills/evidence")).status).toBe(403);
  });

  it("submit records the run and one unverified review item; Khaneil's verdict becomes evidence", async () => {
    const r = await owner("POST", "skills/knowledge-synthesis/run", { agentId: "documentation-lead", submit: true });
    expect(r.status).toBe(201);
    const [run] = await db.query<J>("SELECT agent_id, input_ref, status, cost_usd::float AS cost FROM atlas.agent_runs WHERE id = $1", [r.json.runId]);
    expect(run).toMatchObject({ agent_id: "documentation-lead", input_ref: "skill:knowledge-synthesis@1.1.0", status: "succeeded", cost: 0 });
    const [mem] = await db.query<J>("SELECT verification, run_id, tags FROM atlas.memory_items WHERE id = $1", [r.json.memoryId]);
    expect(mem.verification).toBe("unverified");
    expect(mem.run_id).toBe(r.json.runId);
    // Nothing was retired automatically.
    expect((await db.query("SELECT 1 FROM atlas.memory_items WHERE retired_at IS NOT NULL")).length).toBe(0);

    // A later run doesn't read the report back in as memory to synthesize.
    const again = await owner("POST", "skills/knowledge-synthesis/run", { agentId: "documentation-lead" });
    expect(again.json.deliverable.items.length + again.json.deliverable.retire.length).toBe(3);

    let ev = await owner("GET", "skills/evidence");
    expect(ev.json.runs).toEqual([expect.objectContaining({ agentId: "documentation-lead", skillId: "knowledge-synthesis", version: "1.1.0", passedChecks: true, ownerVerdict: null, costUsd: 0 })]);

    expect((await owner("POST", `memory/${r.json.memoryId}/review`, { action: "verify" })).status).toBe(200);
    ev = await owner("GET", "skills/evidence");
    expect(ev.json.runs[0].ownerVerdict).toBe("keep");
    const p = proficiency(
      { assigned: true, controlled: { version: "1.1.0", passed: 4, total: 4 }, version: "1.1.0", runs: ev.json.runs },
      Date.now(),
    );
    expect(p.level).toBe(2); // one kept run; Level 3 needs three
  });
});
