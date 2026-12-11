import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "./data/db";
import { LEDGER, ledgerCheck, ledgerExecutions, ledgerRows, ledgerWindow, reconcileRuns, runLedgerCheck, type LedgerExecution } from "./runLedger";

// Synthetic runs only. The PGlite part applies the real first migration; nothing touches production.
const NOW = Date.parse("2026-12-10T12:00:00Z");
const { start, end } = ledgerWindow(NOW);
const inWindow = (minutes: number) => new Date(start + minutes * 60_000).toISOString();
const exec = (id: string, workflowId = "wfA", status = "success", startedAt = inWindow(60)): LedgerExecution => ({ id, workflowId, status, startedAt });
const NAMES = new Map([["wfA", "Agent A daily"], ["wfB", "Agent B hourly"]]);

describe("reconcileRuns", () => {
  it("compares only finished runs of recorded workflows that started in the settled window", () => {
    const r = reconcileRuns({
      now: NOW,
      covered: ["wfA"],
      recorded: ["wfA:1"],
      executions: [
        exec("1"),
        exec("2"), // missing
        exec("3", "wfA", "running"), // not finished
        exec("4", "wfA", "waiting"),
        exec("5", "wfZ"), // no agent's workflow: never expected
        exec("6", "wfA", "success", new Date(end + 60_000).toISOString()), // too recent to be due
        exec("7", "wfA", "success", new Date(start - 60_000).toISOString()), // before the window
      ],
    });
    expect(r).toMatchObject({ expected: 2, recorded: 1, missing: 1, gap: 0.5, complete: true });
    expect(r.worst).toEqual([{ workflowId: "wfA", missing: 1, expected: 2 }]);
  });

  it("counts an execution once even if n8n lists it twice across pages", () => {
    const r = reconcileRuns({ now: NOW, covered: ["wfA"], recorded: [], executions: [exec("1"), exec("1")] });
    expect(r.expected).toBe(1);
  });

  it("treats error, crashed and canceled runs as finished, like the recorder does", () => {
    const r = reconcileRuns({ now: NOW, covered: ["wfA"], recorded: ["wfA:1", "wfA:2", "wfA:3"], executions: [exec("1", "wfA", "error"), exec("2", "wfA", "crashed"), exec("3", "wfA", "canceled")] });
    expect(r).toMatchObject({ expected: 3, missing: 0, gap: 0 });
  });

  it("lists the three workflows with the most missing runs, worst first", () => {
    const executions = [...["a1", "a2", "a3"].map((id) => exec(id, "wfA")), ...["b1"].map((id) => exec(id, "wfB")), exec("c1", "wfC"), exec("d1", "wfD"), exec("d2", "wfD")];
    const r = reconcileRuns({ now: NOW, covered: ["wfA", "wfB", "wfC", "wfD"], recorded: [], executions });
    expect(r.worst.map((w) => w.workflowId)).toEqual(["wfA", "wfD", "wfB"]);
  });
});

describe("ledgerCheck", () => {
  const result = (expected: number, missing: number) => reconcileRuns({ now: NOW, covered: ["wfA"], recorded: Array.from({ length: expected - missing }, (_, i) => `wfA:${i}`), executions: Array.from({ length: expected }, (_, i) => exec(String(i))) });

  it("is healthy when every due run is recorded, naming the window in New York time", () => {
    const c = ledgerCheck(result(40, 0), NAMES, "t");
    expect(c.state).toBe("healthy");
    expect(c.detail).toMatch(/^All 40 n8n runs that started Dec 8, \d+:\d\d (AM|PM) EST to Dec 9, \d+:\d\d (AM|PM) EST are recorded in Atlas\.$/);
  });

  it("stays healthy at exactly 2% missing and turns degraded above it", () => {
    expect(ledgerCheck(result(100, 2), NAMES, "t")).toMatchObject({ state: "healthy" });
    expect(ledgerCheck(result(100, 2), NAMES, "t").detail).toContain("2 of 100");
    const bad = ledgerCheck(result(100, 3), NAMES, "t");
    expect(bad.state).toBe("degraded");
    expect(bad.detail).toContain("3 of 100");
    expect(bad.detail).toContain("over the 2% limit");
    expect(bad.detail).toContain("Agent A daily 3 of 100");
    expect(bad.detail).toContain("2026-12-07-run-recorder.md");
  });

  it("is unknown, never healthy, with nothing to compare or a partial n8n list", () => {
    expect(ledgerCheck(result(0, 0), NAMES, "t").state).toBe("unknown");
    expect(ledgerCheck({ ...result(10, 0), complete: false }, NAMES, "t").state).toBe("unknown");
  });

  it("would have turned degraded on Dec 8: almost every goal-linked run refused", () => {
    // The incident: 240 runs a day expected, about 1 a day recorded.
    expect(ledgerCheck(result(240, 239), NAMES, "t")).toMatchObject({ state: "degraded" });
  });
});

describe("ledgerExecutions", () => {
  const page = (rows: { id: number; startedAt: string }[], nextCursor: string | null) => Response.json({ data: rows.map((r) => ({ ...r, workflowId: "wfA", status: "success" })), nextCursor });

  it("pages back until a run started before the window, then stops", async () => {
    const urls: string[] = [];
    const answers = [page([{ id: 9, startedAt: new Date(end).toISOString() }], "c1"), page([{ id: 8, startedAt: inWindow(5) }, { id: 7, startedAt: new Date(start - 1).toISOString() }], "c2")];
    const fetcher = (async (u: string) => (urls.push(u), answers.shift()!)) as typeof fetch;
    const r = await ledgerExecutions({ N8N_API_KEY: "k" }, fetcher, start);
    expect(r.complete).toBe(true);
    expect(r.executions.map((e) => e.id)).toEqual(["9", "8", "7"]);
    expect(urls).toHaveLength(2);
    expect(urls[1]).toContain("cursor=c1");
    expect(urls[0]).toContain("includeData=false");
  });

  it("says incomplete when the page limit runs out before the window start", async () => {
    const fetcher = (async () => page([{ id: 1, startedAt: new Date(end).toISOString() }], "more")) as typeof fetch;
    expect((await ledgerExecutions({ N8N_API_KEY: "k" }, fetcher, start)).complete).toBe(false);
  });
});

describe("runLedgerCheck", () => {
  const env = { N8N_API_KEY: "k" };
  const fetcher = (async () => Response.json({ data: [exec("1"), exec("2"), { ...exec("0"), startedAt: new Date(start - 1).toISOString() }], nextCursor: null })) as unknown as typeof fetch;

  it("is unknown without an n8n key or a database", async () => {
    expect((await runLedgerCheck({}, null, NAMES, fetcher, NOW)).state).toBe("unknown");
    expect((await runLedgerCheck(env, null, NAMES, fetcher, NOW)).state).toBe("unknown");
  });

  it("compares n8n with the database and caches the answer", async () => {
    const store = new Map<string, unknown>();
    const cache = { get: async (k: string) => store.get(k) ?? null, put: async (k: string, v: unknown, ttl: number) => void (expect(ttl).toBe(LEDGER.cacheSec), store.set(k, v)) };
    const c = await runLedgerCheck(env, cache, NAMES, fetcher, NOW, { rows: async () => ({ recorded: ["wfA:1"], covered: ["wfA"] }) });
    expect(c).toMatchObject({ id: "run-ledger", state: "degraded" });
    const again = await runLedgerCheck(env, cache, NAMES, (async () => { throw new Error("not called"); }) as typeof fetch, NOW, { rows: async () => ({ recorded: [], covered: [] }) });
    expect(again).toEqual(c);
  });

  it("is unavailable, not healthy, when a side can't be read", async () => {
    const c = await runLedgerCheck(env, null, NAMES, (async () => new Response("no", { status: 500 })) as typeof fetch, NOW, { rows: async () => ({ recorded: [], covered: [] }) });
    expect(c.state).toBe("unavailable");
    expect(c.detail).toContain("n8n answered 500");
  });
});

describe("ledgerRows (PGlite, real schema)", () => {
  const MIGRATIONS = new URL("../db/migrations/", import.meta.url);
  let pg: PGlite;
  let db: Db;
  beforeAll(() => {
    pg = new PGlite();
    db = { query: async <T,>(t: string, p: unknown[] = []) => (await pg.query<T>(t, p)).rows, tx: (fn) => fn(db) } as Db;
  });
  afterAll(async () => pg.close());
  beforeEach(async () => {
    await db.query("DROP SCHEMA IF EXISTS atlas CASCADE");
    await pg.exec(readFileSync(new URL("0001_atlas_core.sql", MIGRATIONS), "utf8"));
  });
  const row = (key: string, workflow: string | null, external: string | null, startedAt: string) =>
    db.query("INSERT INTO atlas.agent_runs (agent_id, idempotency_key, workflow_id, external_run_id, status, started_at) VALUES ('agent-a', $1, $2, $3, 'succeeded', $4)", [key, workflow, external, startedAt]);

  it("returns recorded pairs in the window (with an hour's slack) and the workflows Self-Reports records", async () => {
    await row("run:n8n:1:agent-a", "wfA", "1", inWindow(10));
    await row("run:n8n:2:agent-a", "wfA", "2", new Date(start - 30 * 60_000).toISOString()); // inside the slack
    await row("run:n8n:3:agent-a", "wfA", "3", new Date(start - 3 * 3_600_000).toISOString()); // outside the window
    await row("own-key-run", "wfB", "9", inWindow(20)); // recorded by an agent key: counts as recorded, not as coverage
    await row("run:github:5:agent-a", null, null, inWindow(30));
    const r = await ledgerRows(db, NOW);
    expect(r.recorded.sort()).toEqual(["wfA:1", "wfA:2", "wfB:9"]);
    expect(r.covered).toEqual(["wfA"]);
  });
});
