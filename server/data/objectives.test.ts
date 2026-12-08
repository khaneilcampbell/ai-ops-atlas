import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { forAgent, forOwner, type DataEnv } from "./api";
import type { Db } from "./db";
import { activateObjective, todayIn } from "./objectives";

// Activating a Benjaire objective against a real PostgreSQL (PGlite) with migrations 0001 and 0007:
// Khaneil only, the row built from the objective's definition, one row per code, dependencies
// linked both ways, and a clear answer before migration 0007.

const MIG = (f: string) => readFileSync(new URL(`../../db/migrations/${f}`, import.meta.url), "utf8");
const KEY = "k".repeat(40);
const ENV: DataEnv = { ATLAS_DATA_KEYS: `task-writer:${KEY}` };
let pg: PGlite;
let db: Db;

const pgliteDb = (p: Pick<PGlite, "query">, top?: PGlite): Db => {
  const self: Db = {
    query: async <T,>(text: string, params: unknown[] = []) => (await p.query<T>(text, params)).rows,
    tx: async <T,>(fn: (d: Db) => Promise<T>) => (top ? top.transaction((t) => fn(pgliteDb(t))) : fn(self)),
  };
  return self;
};

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const deps = () => ({ db, sink: () => {} });
const later = "2099-06-30";

async function owner(method: string, path: string, body?: unknown): Promise<{ status: number; json: J }> {
  const req = new Request(`https://atlas.test/api/data/${path}`, { method, headers: { "content-type": "application/json", "cf-access-authenticated-user-email": "khaneil@example.com" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const res = await forOwner(req, ENV, path, deps());
  return { status: res.status, json: (await res.json()) as J };
}

beforeAll(async () => {
  pg = new PGlite();
  db = pgliteDb(pg, pg);
});
afterAll(async () => pg.close());
beforeEach(async () => {
  await pg.exec("DROP SCHEMA IF EXISTS atlas CASCADE");
  await pg.exec(MIG("0001_atlas_core.sql"));
  await pg.exec(MIG("0007_life_strategy.sql"));
});

describe("objectives routes", () => {
  it("activates an objective as an owner-confirmed Business goal built from its definition", async () => {
    const r = await owner("POST", "objectives/BJR-001/activate", { targetDate: later, budgetUsd: 50 });
    expect(r.status).toBe(201);
    expect(r.json.goal).toMatchObject({ code: "BJR-001", status: "active", target_date: later, budget_limit_usd: "50.00", activated_on: todayIn() });
    const [row] = await db.query<J>("SELECT area, domain, level, metric_unit, target_value::text AS t, owner_agent_id, origin, owner_confirmed_at, progress_method FROM atlas.goals WHERE code = 'BJR-001'");
    expect(row).toMatchObject({ area: "business", domain: "business", level: "annual", metric_unit: "usd", t: "1000.00", owner_agent_id: "benjaire-ops-monitor", origin: "owner", progress_method: "verified_measurement" });
    expect(row.owner_confirmed_at).not.toBeNull();
    expect((await owner("GET", "objectives")).json.goals.map((g: J) => g.code)).toEqual(["BJR-001"]);
  });

  it("won't activate twice, and resumes a paused one in place", async () => {
    await owner("POST", "objectives/BJR-003/activate", { targetDate: later, budgetUsd: 0 });
    expect((await owner("POST", "objectives/BJR-003/activate", { targetDate: later, budgetUsd: 0 })).status).toBe(409);
    await db.query("UPDATE atlas.goals SET status = 'paused' WHERE code = 'BJR-003'");
    const r = await owner("POST", "objectives/BJR-003/activate", { targetDate: later, budgetUsd: 10 });
    expect(r.status).toBe(200);
    expect(r.json.result).toBe("resumed");
    expect((await db.query<J>("SELECT count(*)::int AS n FROM atlas.goals WHERE code = 'BJR-003'"))[0].n).toBe(1);
  });

  it("links dependencies whichever objective is activated first", async () => {
    await owner("POST", "objectives/BJR-001/activate", { targetDate: later, budgetUsd: 0 }); // needs BJR-006
    await owner("POST", "objectives/BJR-006/activate", { targetDate: later, budgetUsd: 0 });
    const links = await db.query<J>("SELECT g.code AS goal, d.code AS needs FROM atlas.goal_dependencies x JOIN atlas.goals g ON g.id = x.goal_id JOIN atlas.goals d ON d.id = x.depends_on_id");
    expect(links).toEqual([{ goal: "BJR-001", needs: "BJR-006" }]);
  });

  it("files it under the Business domain once that goal exists", async () => {
    await db.query("INSERT INTO atlas.goals (code, title, area, level, domain, origin, created_by, updated_by) VALUES ('LSD-002', 'Business', 'business', 'domain', 'business', 'system', 't', 't')");
    await owner("POST", "objectives/BJR-002/activate", { targetDate: later, budgetUsd: 0 });
    const [row] = await db.query<J>("SELECT p.code FROM atlas.goals g JOIN atlas.goals p ON p.id = g.parent_id WHERE g.code = 'BJR-002'");
    expect(row.code).toBe("LSD-002");
  });

  it("refuses an unknown objective, a past date, extra fields and agent keys", async () => {
    expect((await owner("POST", "objectives/BJR-999/activate", { targetDate: later, budgetUsd: 0 })).status).toBe(404);
    expect((await owner("POST", "objectives/BJR-001/activate", { targetDate: "2020-01-01", budgetUsd: 0 })).status).toBe(400);
    expect((await owner("POST", "objectives/BJR-001/activate", { targetDate: later, budgetUsd: 0, target_value: 1 })).status).toBe(400);
    const req = new Request("https://atlas.test/api/hooks/data/objectives/BJR-001/activate", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${KEY}`, "idempotency-key": "test-agent-activate" }, body: JSON.stringify({ targetDate: later, budgetUsd: 0 }) });
    expect((await forAgent(req, ENV, "objectives/BJR-001/activate", deps())).status).toBe(403);
    expect((await db.query<J>("SELECT count(*)::int AS n FROM atlas.goals"))[0].n).toBe(0);
  });

  it("says migration 0007 is needed before it's applied", async () => {
    await pg.exec(MIG("0007_life_strategy.down.sql"));
    expect((await owner("GET", "objectives")).status).toBe(503);
    expect((await activateObjective(db, "BJR-001", { targetDate: later, budgetUsd: 0 })).status).toBe(503);
  });

  it("works out today in New York", () => {
    expect(todayIn(new Date("2026-12-05T03:00:00Z"))).toBe("2026-12-04");
  });
});
