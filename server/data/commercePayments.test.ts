import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { forAgent, forOwner, type DataEnv } from "./api";
import type { Db } from "./db";
import { paidOrders } from "./commercePayments";

// The payment ledger against a real PostgreSQL in PGlite: only the server's own read of the Stripe sales
// feed adds rows, a repeat adds nothing, refunds only go up, test mode never counts, and agent keys
// without the commercePayments grant can't read or write.

const MIG = (f: string) => readFileSync(new URL(`../../db/migrations/${f}`, import.meta.url), "utf8");
const TASKS = "t".repeat(40);
const BRIDGE = "b".repeat(40);
const ENV: DataEnv = { ATLAS_DATA_KEYS: `task-writer:${TASKS}`, N8N_BASE_URL: "https://n8n.test", N8N_BRIDGE_TOKEN: BRIDGE };
let pg: PGlite;
let db: Db;
const pgliteDb = (p: PGlite): Db => ({ query: async <T,>(t: string, params: unknown[] = []) => (await p.query<T>(t, params)).rows, tx: async (fn) => p.transaction((t) => fn({ query: async <T,>(q: string, ps: unknown[] = []) => (await t.query<T>(q, ps)).rows, tx: async (f) => f(db) })) });

const sale = (n: number, over: Record<string, unknown> = {}) => ({
  orderRef: `cs_live_${n}`, paymentRef: `pi_${n}xx`, productRef: "prod_scene", date: `2026-12-0${n}`, currency: "USD",
  grossCents: 800, refundCents: 0, feeCents: 53, chargeStatus: "succeeded", livemode: true, ...over,
});
let feed: unknown[] = [];
let calls = 0;
const fakeN8n = (async () => {
  calls++;
  return new Response(JSON.stringify({ ok: true, fetchedAt: "2026-12-11T00:00:00.000Z", since: "2026-12-01T00:00:00.000Z", until: "2026-12-11T00:00:00.000Z", sales: feed }), { status: 200 });
}) as unknown as typeof fetch;

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let n = 0;
async function call(who: "owner" | "tasks", method: string, path: string, body?: unknown): Promise<{ status: number; json: J }> {
  const headers: Record<string, string> = { "content-type": "application/json", "idempotency-key": `cp-test-${++n}` };
  if (who === "owner") headers["cf-access-authenticated-user-email"] = "khaneil@example.com";
  else headers.authorization = `Bearer ${TASKS}`;
  const req = new Request(`https://atlas.test/api/data/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const res = await (who === "owner" ? forOwner : forAgent)(req, ENV, path.split("?")[0], { db, sink: () => {}, fetch: fakeN8n });
  return { status: res.status, json: (await res.json()) as J };
}
const reconcile = () => call("owner", "POST", "commerce-payments/reconcile", { since: "2026-12-01T00:00:00Z", until: "2026-12-10T00:00:00Z" });

beforeAll(async () => {
  pg = new PGlite();
  await pg.exec(MIG("0001_atlas_core.sql"));
  db = pgliteDb(pg);
  expect((await call("owner", "GET", "commerce-payments")).status).toBe(503);
  await pg.exec(MIG("0018_commerce_payments.sql"));
});
afterAll(async () => pg.close());

describe("commerce payment ledger", () => {
  it("copies Stripe payments from the sales feed, and a repeat adds nothing", async () => {
    feed = [sale(1), sale(2, { feeCents: null }), sale(3, { livemode: false })];
    const first = await reconcile();
    expect(first.status).toBe(201);
    expect(first.json).toMatchObject({ inserted: 3, refreshed: 0, testMode: 1 });
    const again = await reconcile();
    expect(again.json).toMatchObject({ inserted: 0, refreshed: 3 });
  });

  it("raises refunds and fills settled fees, but never lowers a refund", async () => {
    feed = [sale(1, { refundCents: 800 }), sale(2, { feeCents: 53 })];
    await reconcile();
    feed = [sale(1, { refundCents: 0 })];
    await reconcile();
    const r = await paidOrders(db, { since: "2026-12-01T00:00:00Z", until: "2026-12-10T00:00:00Z" });
    const one = r.rows.find((x) => x.paymentRef === "pi_1xx")!;
    expect(one.refundCents).toBe(800);
    expect(r.rows.find((x) => x.paymentRef === "pi_2xx")!.feeCents).toBe(53);
  });

  it("totals live payments only and labels customers as a proxy", async () => {
    const r = await call("owner", "GET", "commerce-payments?since=2026-12-01T00:00:00Z&until=2026-12-10T00:00:00Z");
    expect(r.status).toBe(200);
    expect(r.json.totals.testModeLeftOut).toBe(0);
    expect(r.json.totals.byCurrency[0]).toMatchObject({ currency: "usd", orders: 2, refundedOrders: 1, customersProxy: 1, grossCents: 1600, refundCents: 800, feeCents: 106, netCents: 694 });
    expect(r.json.rows.every((x: J) => x.livemode)).toBe(true);
    expect(r.json.customersAre).toMatch(/proxy/);
    expect(JSON.stringify(r.json)).not.toMatch(/email|name"/);
  });

  it("refuses deletes and changed amounts at the database", async () => {
    await expect(pg.query("DELETE FROM atlas.commerce_payments")).rejects.toThrow(/never deleted/);
    await expect(pg.query("UPDATE atlas.commerce_payments SET gross_cents = 1 WHERE order_ref = 'cs_live_1'")).rejects.toThrow(/never change/);
  });

  it("keeps agent keys without the grant out, and never stores what a caller sends", async () => {
    expect((await call("tasks", "GET", "commerce-payments")).status).toBe(403);
    const before = calls;
    expect((await call("tasks", "POST", "commerce-payments/reconcile", { since: "2026-12-01T00:00:00Z" })).status).toBe(403);
    expect(calls).toBe(before);
  });

  it("says plainly when the feed isn't reachable, and stores nothing", async () => {
    const bad = (async () => new Response("", { status: 404 })) as unknown as typeof fetch;
    const req = new Request("https://atlas.test/api/data/commerce-payments/reconcile", { method: "POST", headers: { "content-type": "application/json", "cf-access-authenticated-user-email": "k@example.com" }, body: JSON.stringify({ since: "2026-12-01T00:00:00Z" }) });
    const res = await forOwner(req, ENV, "commerce-payments/reconcile", { db, sink: () => {}, fetch: bad });
    expect(res.status).toBe(503);
  });

  it("records one payment_event verification per new live payment once migration 0017 exists", async () => {
    const dir = new URL("../../db/migrations/", import.meta.url);
    const all = new PGlite();
    for (const f of readdirSync(dir).filter((f) => /^\d{4}_.*\.sql$/.test(f) && !f.endsWith(".down.sql")).sort()) await all.exec(readFileSync(new URL(f, dir), "utf8"));
    const before = db;
    db = pgliteDb(all);
    try {
      feed = [sale(1), sale(2, { livemode: false })];
      expect((await reconcile()).json).toMatchObject({ inserted: 2, verified: 1 });
      expect((await reconcile()).json).toMatchObject({ inserted: 0, verified: 0 });
      const rows = await db.query<J>("SELECT level, passed, evidence_kind, source_table, source_id, evidence, checker FROM atlas.action_verifications");
      expect(rows).toEqual([{ level: "state_confirmed", passed: true, evidence_kind: "payment_event", source_table: "commerce_payments", source_id: "stripe:cs_live_1", evidence: { provider: "stripe", orderRef: "cs_live_1", paidOn: "2026-12-01", currency: "usd", grossCents: 800, refundCents: 0 }, checker: "stripe-sales-feed" }]);
    } finally {
      db = before;
      await all.close();
    }
  });
});
