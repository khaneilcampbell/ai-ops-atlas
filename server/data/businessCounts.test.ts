import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { businessCountsView, parseBusinessCounts } from "../../src/data/businessCounts";
import { forAgent, forOwner, type DataEnv } from "./api";
import type { Db } from "./db";

// Business counts against a real PostgreSQL in PGlite: the n8n key adds counts only, a retry writes
// nothing, rows can't change, other keys can't read or write, and free text never gets in as a status.

const MIG = (f: string) => readFileSync(new URL(`../../db/migrations/${f}`, import.meta.url), "utf8");
const COUNTER = "c".repeat(40);
const TASKS = "t".repeat(40);
const ENV: DataEnv = { ATLAS_DATA_KEYS: `business-counts:${COUNTER},task-writer:${TASKS}` };
let pg: PGlite;
let db: Db;
const pgliteDb = (p: PGlite): Db => ({ query: async <T,>(t: string, params: unknown[] = []) => (await p.query<T>(t, params)).rows, tx: async (fn) => p.transaction((t) => fn({ query: async <T,>(q: string, ps: unknown[] = []) => (await t.query<T>(q, ps)).rows, tx: async (f) => f(db) })) });

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let n = 0;
async function call(who: "owner" | "counter" | "tasks", method: string, body?: unknown): Promise<{ status: number; json: J }> {
  const headers: Record<string, string> = { "content-type": "application/json", "idempotency-key": `bc-test-${++n}` };
  if (who === "owner") headers["cf-access-authenticated-user-email"] = "khaneil@example.com";
  else headers.authorization = `Bearer ${who === "counter" ? COUNTER : TASKS}`;
  const req = new Request(`https://atlas.test/api/${who === "owner" ? "data" : "hooks/data"}/business-counts`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const res = await (who === "owner" ? forOwner : forAgent)(req, ENV, "business-counts", { db, sink: () => {} });
  return { status: res.status, json: (await res.json()) as J };
}

const batch = (run: string, countedAt = new Date().toISOString()) => ({
  countedAt,
  run,
  counts: [
    { source: "career_applications", total: 7, byStatus: { drafted: 6, submitted: 1 }, figures: { submitted: 1, submitted_7d: 0, drafted: 6 } },
    { source: "shop_orders", total: 0, byStatus: {}, figures: { paid: 0, paid_30d: 0, delivered: 0, revenue_cents_30d: 0 } },
  ],
});

beforeAll(async () => {
  pg = new PGlite();
  await pg.exec(MIG("0001_atlas_core.sql"));
  db = pgliteDb(pg);
  expect((await call("owner", "GET")).status).toBe(503);
  await pg.exec(MIG("0013_business_counts.sql"));
});
afterAll(async () => pg.close());

describe("business counts", () => {
  it("lets the n8n key add one row per table, and a retry of the same run writes nothing", async () => {
    const first = await call("counter", "POST", batch("n8n:100"));
    expect(first.status).toBe(201);
    expect(first.json).toMatchObject({ saved: 2, skipped: 0 });
    const again = await call("counter", "POST", batch("n8n:100"));
    expect(again.json).toMatchObject({ saved: 0, skipped: 2 });
  });
  it("shows Khaneil the latest count per table and marks tables never counted as stale", async () => {
    await call("counter", "POST", { ...batch("n8n:101"), counts: [{ source: "career_applications", total: 8, byStatus: { drafted: 6, submitted: 2 }, figures: { submitted: 2 } }] });
    const r = await call("owner", "GET");
    expect(r.status).toBe(200);
    expect(r.json.latest.map((x: J) => [x.source, x.total])).toEqual([["career_applications", 8], ["shop_orders", 0]]);
    expect(r.json.history.career_applications).toHaveLength(2);
    expect(r.json.stale).toEqual(["commerce_products", "flow_inquiries"]);
  });
  it("refuses other keys", async () => {
    expect((await call("tasks", "GET")).status).toBe(403);
    expect((await call("tasks", "POST", batch("n8n:102"))).status).toBe(403);
  });
  it("never lets a stored count change", async () => {
    await expect(pg.query("UPDATE atlas.business_counts SET total = 99")).rejects.toThrow(/append-only/);
    await expect(pg.query("DELETE FROM atlas.business_counts")).rejects.toThrow(/append-only/);
  });
  it("refuses free text, unknown tables and unknown figures", async () => {
    const bad = await call("counter", "POST", { countedAt: new Date().toISOString(), run: "n8n:103", counts: [{ source: "career_applications", total: 1, byStatus: { "jane@example.com": 1 }, figures: {} }, { source: "users", total: 1, byStatus: {}, figures: {} }] });
    expect(bad.status).toBe(400);
    expect(bad.json.problems.join(" ")).toMatch(/isn't a status name/);
    expect(bad.json.problems.join(" ")).toMatch(/source must be one of/);
  });
});

describe("parseBusinessCounts", () => {
  const now = new Date("2026-12-07T12:00:00Z");
  it("accepts a clean batch", () => {
    expect(parseBusinessCounts(batch("n8n:1", "2026-12-07T11:00:00Z"), now)).toMatchObject({ ok: true, batch: { run: "n8n:1" } });
  });
  it("refuses statuses adding up past the total, fractions, a future time and duplicates", () => {
    const r = parseBusinessCounts({ countedAt: "2026-12-08T00:00:00Z", run: "x", counts: [{ source: "shop_orders", total: 1, byStatus: { paid: 2 }, figures: { paid: 0.5 } }, { source: "shop_orders", total: 0, byStatus: {} }] }, now);
    expect(r.ok).toBe(false);
    const p = !r.ok ? r.problems.join(" ") : "";
    expect(p).toMatch(/future/);
    expect(p).toMatch(/whole number/);
    expect(p).toMatch(/more than total/);
    expect(p).toMatch(/listed twice/);
  });
  it("marks a table stale after two days", () => {
    const v = businessCountsView([{ source: "flow_inquiries", total: 3, byStatus: {}, figures: {}, countedAt: "2026-12-04T00:00:00Z", run: "r" }], now);
    expect(v.stale).toContain("flow_inquiries");
  });
});
