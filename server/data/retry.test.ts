import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { forOwner, type DataEnv } from "./api";
import { RETRY_DELAYS_MS, retryKindOf, withRetry, type Db } from "./db";

// Bounded retry (slice 3). Synthetic failures only.
const fail = (code: string) => Object.assign(new Error(code), { code });
const noWait = async () => {};

describe("withRetry", () => {
  it("retries a rolled-back transaction at most twice, with jittered 100/400 ms waits", async () => {
    const waits: number[] = [];
    let calls = 0;
    await expect(withRetry(async () => { calls++; throw fail("40001"); }, { safeToRepeat: false, sleep: async (ms) => void waits.push(ms), random: () => 0.5 })).rejects.toThrow("40001");
    expect(calls).toBe(RETRY_DELAYS_MS.length + 1);
    expect(waits).toEqual([100, 400]);
  });
  it("succeeds once the failure clears", async () => {
    let calls = 0;
    expect(await withRetry(async () => (++calls < 2 ? Promise.reject(fail("40P01")) : "ok"), { safeToRepeat: false, sleep: noWait })).toBe("ok");
    expect(calls).toBe(2);
  });
  it("retries a lost connection only when repeating is safe", async () => {
    let calls = 0;
    await expect(withRetry(async () => { calls++; throw fail("CONNECTION_CLOSED"); }, { safeToRepeat: false, sleep: noWait })).rejects.toThrow();
    expect(calls).toBe(1);
    calls = 0;
    expect(await withRetry(async () => (++calls < 3 ? Promise.reject(fail("08006")) : "ok"), { safeToRepeat: true, sleep: noWait })).toBe("ok");
  });
  it("never retries other errors", async () => {
    let calls = 0;
    await expect(withRetry(async () => { calls++; throw fail("23505"); }, { safeToRepeat: true, sleep: noWait })).rejects.toThrow();
    expect(calls).toBe(1);
    expect(retryKindOf(new Error("x"))).toBeNull();
    expect(retryKindOf(fail("57P01"))).toBe("connection");
  });
});

describe("data API retry", () => {
  let pg: PGlite;
  let db: Db;
  let failNext = 0;
  beforeAll(async () => {
    pg = new PGlite();
    await pg.exec(readFileSync(new URL("../../db/migrations/0001_atlas_core.sql", import.meta.url), "utf8"));
    const q = async <T,>(t: string, p: unknown[] = []) => (await pg.query<T>(t, p)).rows;
    db = {
      query: q,
      tx: async (fn) => {
        if (failNext > 0) {
          failNext--;
          throw fail("40001");
        }
        return pg.transaction((t) => fn({ query: async <T,>(x: string, p: unknown[] = []) => (await t.query<T>(x, p)).rows, tx: (f) => f(db) } as Db));
      },
    } as Db;
  });
  afterAll(async () => pg.close());
  const ENV: DataEnv = {};
  const owner = (path: string) => new Request(`https://atlas.test/api/data/${path}`, { headers: { "cf-access-authenticated-user-email": "k@example.com" } });

  it("answers after a serialization failure clears, and fails after three tries", async () => {
    failNext = 1;
    expect((await forOwner(owner("health"), ENV, "health", { db, sink: () => {}, sleep: noWait })).status).toBe(200);
    failNext = 3;
    expect((await forOwner(owner("health"), ENV, "health", { db, sink: () => {}, sleep: noWait })).status).toBeGreaterThanOrEqual(500);
    failNext = 0;
  });
});
