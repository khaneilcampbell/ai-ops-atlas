import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { forAgent, forOwner, type DataEnv } from "./api";
import type { Db } from "./db";
import { CHARTER_VERSION } from "../../src/strategy/charter";
import { LIFE_STRATEGY_SEEDS, toGoalRow } from "../../src/strategy/seeds";

// Strategic foundation routes (migration 0016) against PGlite: owner-only, private charter wording
// once per charter version, goal registry fields with "needs input" gaps, programs with goal codes.

const MIG = (f: string) => readFileSync(new URL(`../../db/migrations/${f}`, import.meta.url), "utf8");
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

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let n = 0;
async function owner(method: string, path: string, body?: unknown): Promise<{ status: number; json: J }> {
  const req = new Request(`${BASE}/api/data/${path}`, { method, headers: { "content-type": "application/json", "cf-access-authenticated-user-email": "khaneil@example.com", "idempotency-key": `foundation-test-${++n}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  const res = await forOwner(req, ENV, path, { db, sink: () => {} });
  return { status: res.status, json: (await res.json()) as J };
}
async function agent(method: string, path: string, body?: unknown): Promise<number> {
  const req = new Request(`${BASE}/api/hooks/data/${path}`, { method, headers: { "content-type": "application/json", authorization: `Bearer ${KEY}`, "idempotency-key": `foundation-agent-${++n}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  return (await forAgent(req, ENV, path, { db, sink: () => {} })).status;
}

beforeAll(async () => {
  pg = new PGlite();
  for (const m of ["0001_atlas_core.sql", "0002_executive.sql", "0003_agent_memory.sql", "0004_engineering.sql", "0005_missions.sql", "0006_departments.sql", "0007_life_strategy.sql"]) await pg.exec(MIG(m));
  db = pgliteDb(pg, pg);
  for (const s of LIFE_STRATEGY_SEEDS) {
    const row = toGoalRow(s) as Record<string, unknown>;
    const cols = Object.keys(row).filter((c) => c !== "parent_code");
    await pg.query(`INSERT INTO atlas.goals (${cols.join(", ")}, origin, created_by, updated_by) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}, 'system', 'test', 'test')`, cols.map((c) => row[c]));
  }
  // Before 0016 every route answers 503.
  expect((await owner("GET", "strategy/foundation")).status).toBe(503);
  await pg.exec(MIG("0016_strategic_foundation.sql"));
});
afterAll(async () => pg.close());

describe("strategic foundation routes", () => {
  it("refuse agent keys", async () => {
    expect(await agent("GET", "strategy/foundation")).toBe(403);
    expect(await agent("POST", "strategy/charter", { mission: "x" })).toBe(403);
    expect(await agent("POST", "strategy/LS-001/registry", { rationale: "x" })).toBe(403);
  });

  it("list programs with their goals and what each annual goal still needs", async () => {
    const r = await owner("GET", "strategy/foundation");
    expect(r.status).toBe(200);
    expect(r.json.programs.map((p: J) => [p.code, p.goals[0]])).toEqual([["PRG-001", "LSD-001"], ["PRG-002", "LSD-002"], ["PRG-003", "LS-008"]]);
    expect(r.json.charter).toMatchObject({ fileVersion: CHARTER_VERSION, wording: null });
    const ls3 = r.json.goals.find((g: J) => g.code === "LS-003");
    expect(ls3.needsInput).toEqual(expect.arrayContaining(["target date", "rationale", "responsible department", "review cadence"]));
  });

  it("store private charter wording once per charter version", async () => {
    expect((await owner("POST", "strategy/charter", { mission: "" })).status).toBe(400);
    expect((await owner("POST", "strategy/charter", { mission: "m", pillarDetails: { "world-peace": "x" } })).status).toBe(400);
    const saved = await owner("POST", "strategy/charter", { mission: "Private mission words", pillarDetails: { entrepreneurship: "Private details" } });
    expect(saved.status).toBe(201);
    expect((await owner("POST", "strategy/charter", { mission: "Again" })).status).toBe(409);
    const r = await owner("GET", "strategy/foundation");
    expect(r.json.charter.wording).toMatchObject({ version: CHARTER_VERSION, mission: "Private mission words", current: true });
  });

  it("save registry fields, keep history, and close the gaps", async () => {
    const bad = await owner("POST", "strategy/LS-003/registry", { responsibleDepartment: "Sales" });
    expect(bad.status).toBe(400);
    const r = await owner("POST", "strategy/LS-003/registry", { rationale: "Why it matters", responsibleDepartment: "commerce-operations-manager", reviewCadence: "monthly", risks: [{ risk: "Spend before demand is shown" }] });
    expect(r.status).toBe(200);
    const g = (await owner("GET", "strategy/foundation")).json.goals.find((x: J) => x.code === "LS-003");
    expect(g).toMatchObject({ rationale: "Why it matters", responsible_department: "commerce-operations-manager", review_cadence: "monthly", risks: [{ risk: "Spend before demand is shown", mitigation: null }] });
    expect(g.needsInput).not.toContain("rationale");
    const hist = await pg.query<{ changed_by: string }>("SELECT v.changed_by FROM atlas.goal_versions v JOIN atlas.goals g ON g.id = v.goal_id WHERE g.code = 'LS-003' ORDER BY v.version");
    expect(hist.rows.at(-1)?.changed_by).toBe("owner");
    expect((await owner("POST", "strategy/XX-999/registry", { rationale: "x" })).status).toBe(404);
  });
});
