import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { metricLimits, percent, seconds } from "../../src/data/metrics";
import { forAgent, forOwner, type DataEnv } from "./api";
import type { Db } from "./db";
import { agentMetrics, METRICS_WINDOW_DAYS, METRICS_WINDOW_MAX_DAYS, quantile, windowDaysOf } from "./metrics";

// Slice 5: agent metrics from recorded runs. Synthetic data in PGlite only.
const M = new URL("../../db/migrations/", import.meta.url);
const sql = (f: string) => readFileSync(new URL(f, M), "utf8");
const WRITER = "w".repeat(40);
const ENV: DataEnv = { ATLAS_DATA_KEYS: `task-writer:${WRITER}` };
const NOW = new Date("2026-12-04T12:00:00Z");
let pg: PGlite;
let db: Db;
beforeAll(() => {
  pg = new PGlite();
  db = { query: async <T,>(t: string, p: unknown[] = []) => (await pg.query<T>(t, p)).rows, tx: (fn) => pg.transaction((t) => fn({ query: async <T,>(q: string, p: unknown[] = []) => (await t.query<T>(q, p)).rows, tx: (f) => f(db) } as Db)) } as Db;
});
afterAll(async () => pg.close());
beforeEach(async () => {
  await db.query("DROP SCHEMA IF EXISTS atlas CASCADE");
  await pg.exec(sql("0001_atlas_core.sql"));
});
const run = async (agent: string, status: string, start: string, secs: number | null, cost: number | null = null) =>
  (
    await db.query<{ id: string }>("INSERT INTO atlas.agent_runs (agent_id, idempotency_key, status, started_at, finished_at, cost_usd) VALUES ($1, $2, $3, $4::timestamptz, CASE WHEN $5::float8 IS NULL THEN NULL ELSE $4::timestamptz + make_interval(secs => $5::float8) END, $6) RETURNING id", [
      agent,
      `t-${Math.random().toString(36).slice(2, 12)}`,
      status,
      start,
      secs,
      cost,
    ])
  )[0].id;

describe("agentMetrics", () => {
  it("computes success rate, lengths and cost only from what was recorded", async () => {
    await run("site-builder", "succeeded", "2026-12-04T10:00:00Z", 60, 0.1);
    await run("site-builder", "succeeded", "2026-12-03T10:00:00Z", 120, 0.3);
    await run("site-builder", "failed", "2026-12-02T10:00:00Z", 30, 0.2);
    await run("site-builder", "running", "2026-12-04T11:50:00Z", null);
    await run("site-builder", "succeeded", "2026-10-01T10:00:00Z", 10, 9); // outside 30 days
    const a = await agentMetrics(db, { now: NOW });
    expect(a.windowDays).toBe(METRICS_WINDOW_DAYS);
    const m = a.agents.find((x) => x.catalogId === "site-builder")!;
    expect(m).toMatchObject({ runs: 4, succeeded: 2, failed: 1, live: 1, timedRuns: 3, medianSeconds: 60, costReportedRuns: 3, costUsd: 0.6, costPerSuccessUsd: null, feedback: null });
    expect(m.successRate).toBeCloseTo(2 / 3);
    expect(metricLimits(m)).toContain("Cost reported on 3 of 4 runs; cost per success is not shown.");
  });

  it("gives cost per success only when every run reported a cost, and folds agent keys into their catalog entry", async () => {
    await run("task-writer", "succeeded", "2026-12-04T10:00:00Z", 5, 0.02);
    await run("task-writer", "failed", "2026-12-04T09:00:00Z", 5, 0.02);
    const m = (await agentMetrics(db, { now: NOW })).agents[0];
    expect(m).toMatchObject({ catalogId: "atlas-task-writer", costUsd: 0.04, costPerSuccessUsd: 0.04, successRate: 0.5 });
  });

  it("leaves unknowns unknown: no finished runs means no success rate, no cost means null", async () => {
    await run("dataset-census", "running", "2026-12-04T11:00:00Z", null);
    const m = (await agentMetrics(db, { now: NOW })).agents[0];
    expect(m).toMatchObject({ successRate: null, medianSeconds: null, costUsd: null, costPerSuccessUsd: null });
    expect(percent(m.successRate)).toBe("Not measured");
    expect(metricLimits(m)).toContain("No run reported a cost; cost is unknown, not free.");
  });

  it("counts validation results and approvals once migration 0003 is applied", async () => {
    await pg.exec(sql("0003_agent_memory.sql"));
    const id = await run("site-builder", "succeeded", "2026-12-04T10:00:00Z", 60);
    await db.query("INSERT INTO atlas.run_feedback (run_id, agent_id, verdict, created_by) VALUES ($1, 'site-builder', 'partial', 'site-builder')", [id]);
    await db.query("INSERT INTO atlas.approvals (kind, proposed_action, area, requested_by, run_id, status, decided_at) VALUES ('external_write', 'publish page', 'business', 'site-builder', $1, 'approved', now()), ('external_write', 'publish again', 'business', 'site-builder', $1, 'pending', NULL)", [id]);
    const m = (await agentMetrics(db, { now: NOW })).agents[0];
    expect(m.feedback).toEqual({ total: 1, passed: 0, partial: 1, failed: 0 });
    expect(m.approvals).toEqual({ requested: 2, approved: 1, rejected: 0, pending: 1 });
  });

  it("is owner-only", async () => {
    const deps = { db, sink: () => {} };
    expect((await forOwner(new Request("https://atlas.test/api/data/metrics/agents?days=7", { headers: { "cf-access-authenticated-user-email": "k@example.com" } }), ENV, "metrics/agents", deps)).status).toBe(200);
    expect((await forAgent(new Request("https://atlas.test/api/hooks/data/metrics/agents", { headers: { authorization: `Bearer ${WRITER}` } }), ENV, "metrics/agents", deps)).status).toBe(403);
  });
});

describe("helpers", () => {
  it("interpolates quantiles and clamps the window", () => {
    expect(quantile([], 0.5)).toBeNull();
    expect(quantile([10, 20, 30, 40], 0.5)).toBe(25);
    expect(quantile([10, 20, 30, 40], 0.9)).toBe(37);
    expect(windowDaysOf("7")).toBe(7);
    expect(windowDaysOf("x")).toBe(METRICS_WINDOW_DAYS);
    expect(windowDaysOf("1000")).toBe(METRICS_WINDOW_MAX_DAYS);
    expect(seconds(45)).toBe("45 s");
    expect(seconds(600)).toBe("10 min");
  });
});
