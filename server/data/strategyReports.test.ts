import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildReport } from "../../src/strategy/reports";
import { LIFE_STRATEGY_SEEDS } from "../../src/strategy/seeds";
import { withStoredGoals } from "../../src/strategy/stored";
import type { Db } from "./db";
import { forReportHook } from "./strategyReports";

// Life Strategy Phase 5: the report hook n8n calls on a schedule. Only the callback key works, it
// builds from the database, keeps one private document per report and period, and never writes a
// money figure.

const MIG = (f: string) => readFileSync(new URL(`../../db/migrations/${f}`, import.meta.url), "utf8");
const TOKEN = "c".repeat(40);
const NOW = new Date("2026-12-07T12:00:00Z");
let pg: PGlite;
let db: Db;

function pgliteDb(p: Pick<PGlite, "query">, top?: PGlite): Db {
  const self: Db = {
    query: async <T,>(text: string, params: unknown[] = []) => (await p.query<T>(text, params)).rows,
    tx: async <T,>(fn: (d: Db) => Promise<T>) => (top ? top.transaction((t) => fn(pgliteDb(t))) : fn(self)),
  };
  return self;
}

beforeAll(async () => {
  pg = new PGlite();
  await pg.exec(MIG("0001_atlas_core.sql"));
  await pg.exec(MIG("0007_life_strategy.sql"));
  await pg.exec(MIG("0010_decision_journal.sql"));
  db = pgliteDb(pg, pg);
  // A confirmed personal goal with a private figure, and one business goal.
  const [v] = (await pg.query<{ id: string }>("INSERT INTO atlas.goals (code, title, area, level, status, origin, created_by, updated_by, owner_confirmed_at) VALUES ('LSV-001', 'Vision', 'life', 'vision', 'active', 'owner', 'owner', 'owner', now()) RETURNING id")).rows;
  const [d] = (await pg.query<{ id: string }>("INSERT INTO atlas.goals (code, title, area, level, domain, parent_id, status, origin, created_by, updated_by, owner_confirmed_at) VALUES ('LSD-003', 'Finance', 'finance', 'domain', 'finance', $1, 'active', 'owner', 'owner', 'owner', now()) RETURNING id", [v.id])).rows;
  const [g] = (await pg.query<{ id: string }>(
    "INSERT INTO atlas.goals (code, title, area, level, domain, parent_id, status, metric_unit, baseline_value, target_value, progress_method, sensitivity, origin, created_by, updated_by, owner_confirmed_at, target_date) VALUES ('LS-005', 'Debt', 'finance', 'annual', 'finance', $1, 'active', 'usd', 20000, 0, 'verified_measurement', 'personal', 'owner', 'owner', 'owner', now(), '2027-12-31') RETURNING id",
    [d.id],
  )).rows;
  await pg.query("INSERT INTO atlas.goal_measurements (goal_id, value, unit, measured_at, source, origin, created_by, owner_verified_at) VALUES ($1, 15000, 'usd', '2026-12-03T12:00:00Z', 'Statement', 'owner', 'owner', now())", [g.id]);
});
afterAll(async () => pg.close());

const call = async (body: unknown, key = TOKEN) => {
  const req = new Request("https://atlas.test/api/hooks/strategy-report", { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(body) });
  const res = await forReportHook(req, { N8N_BRIDGE_CALLBACK_TOKEN: TOKEN }, { db, now: NOW });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
};
const BODY = { contract: "ATLAS_LIFE_STRATEGY_REPORT", version: 1, kind: "weekly" };

describe("Life Strategy report hook", () => {
  it("needs the callback key and the contract", async () => {
    expect((await call(BODY, "x".repeat(40))).status).toBe(401);
    expect((await call({ ...BODY, contract: "OTHER" })).status).toBe(400);
    expect((await call({ ...BODY, kind: "hourly" })).status).toBe(400);
  });

  it("keeps one private life document per report and period, and a repeat updates it", async () => {
    expect((await call(BODY)).json).toMatchObject({ result: "created", title: "Atlas Compass weekly review · 2026-12-07" });
    expect((await call(BODY)).json).toMatchObject({ result: "updated" });
    const docs = await db.query<{ area: string; access_category: string; summary: string }>("SELECT area, access_category, summary FROM atlas.documents");
    expect(docs).toHaveLength(1);
    expect(docs[0]).toMatchObject({ area: "life", access_category: "private" });
    expect(docs[0].summary).toMatch(/LS-005: 25% of the way to target/);
    expect(docs[0].summary).not.toMatch(/15,?000|20,?000/);
    expect(docs[0].summary).toMatch(/Your verified entry \(private\)/);
  });

  it("builds the daily, weekly and monthly reports with sources and no amounts", () => {
    const seeds = withStoredGoals(LIFE_STRATEGY_SEEDS, []);
    for (const kind of ["daily", "weekly", "monthly"] as const) {
      const r = buildReport(kind, { seeds, measurements: [], approvals: [], decisions: null, work: { open: 2, completed: 1, failed: 0, unaligned: 2 }, now: NOW });
      expect(r.facts.every((f) => f.source.length > 0)).toBe(true);
      expect(r.facts.map((f) => f.text).join(" ")).not.toMatch(/\$/);
    }
  });
});
