import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { coverageOf, healthFindings, hoursSince, windowLabel } from "../../src/data/health";
import { forAgent, forOwner, type DataEnv } from "./api";
import type { Db } from "./db";
import { dataHealth, EXPECTED_SCHEMA_VERSION, HEALTH_TABLES, MIGRATION_VERSIONS, HEALTH_WINDOW_HOURS, HEALTH_WINDOW_MAX_HOURS, windowHoursOf } from "./health";

// Synthetic test data only, in an in-memory PGlite database. Nothing here touches production.
const MIGRATIONS = new URL("../../db/migrations/", import.meta.url);
const sql = (f: string) => readFileSync(new URL(f, MIGRATIONS), "utf8");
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
  await db.query("INSERT INTO atlas.schema_migrations (version, name) VALUES (1, 'atlas_core')");
});
const run = (agent: string, status: string, startedAt: string, extra: { cost?: number; tokens?: number; external?: string } = {}) =>
  db.query("INSERT INTO atlas.agent_runs (agent_id, idempotency_key, status, started_at, cost_usd, input_tokens, external_run_id, result_summary) VALUES ($1, $2, $3, $4, $5, $6, $7, 'private summary')", [
    agent,
    `test-${Math.random().toString(36).slice(2, 12)}`,
    status,
    startedAt,
    extra.cost ?? null,
    extra.tokens ?? null,
    extra.external ?? null,
  ]);

describe("schema version", () => {
  it("matches the highest migration in db/migrations, so a new migration must bump it", () => {
    const versions = readdirSync(MIGRATIONS).filter((f) => /^\d{4}_.*(?<!\.down)\.sql$/.test(f)).map((f) => Number(f.slice(0, 4)));
    expect(Math.max(...versions)).toBe(EXPECTED_SCHEMA_VERSION);
    expect([...versions].sort((a, b) => a - b)).toEqual(MIGRATION_VERSIONS);
  });

  it("reports which migrations are missing", async () => {
    const h = await dataHealth(db, { now: NOW });
    expect(h.schema).toEqual({ applied: [1], expected: EXPECTED_SCHEMA_VERSION, missing: MIGRATION_VERSIONS.filter((v) => v !== 1), ahead: [] });
  });
});

describe("dataHealth", () => {
  it("lists every table, marking ones a migration hasn't created yet as absent", async () => {
    const h = await dataHealth(db, { now: NOW });
    expect(h.tables.map((t) => t.table)).toEqual(HEALTH_TABLES.map(([t]) => t));
    expect(h.tables.find((t) => t.table === "agent_runs")).toMatchObject({ present: true, rows: 0, lastWriteAt: null });
    expect(h.tables.find((t) => t.table === "memory_items")).toEqual({ table: "memory_items", present: false, rows: null, lastWriteAt: null });
    expect(h.memory).toBeNull();
    expect(h.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("counts runs in the window per catalog agent, keeping unknown cost unknown", async () => {
    await run("task-writer", "succeeded", "2026-12-04T10:00:00Z", { cost: 0.02, tokens: 100, external: "842" });
    await run("task-writer", "failed", "2026-12-03T10:00:00Z");
    await run("dataset-census", "succeeded", "2026-12-02T10:00:00Z");
    await run("dataset-census", "succeeded", "2026-10-01T10:00:00Z"); // outside a 7-day window
    const h = await dataHealth(db, { now: NOW });
    expect(h.runs).toMatchObject({ windowHours: HEALTH_WINDOW_HOURS, total: 3, succeeded: 2, failed: 1, live: 0, firstEverAt: "2026-10-01T10:00:00.000Z", lastEverAt: "2026-12-04T10:00:00.000Z" });
    const writer = h.runs.agents.find((a) => a.catalogId === "atlas-task-writer")!;
    expect(writer).toMatchObject({ runs: 2, succeeded: 1, failed: 1, costReportedRuns: 1, costUsd: 0.02, tokensReportedRuns: 1, externalIdRuns: 1 });
    const census = h.runs.agents.find((a) => a.catalogId === "dataset-census")!;
    expect(census).toMatchObject({ runs: 1, costReportedRuns: 0, costUsd: null, tokensReportedRuns: 0 });
    expect(JSON.stringify(h)).not.toContain("private summary");
  });

  it("sorts memory into lifecycle stages once migration 0003 is applied", async () => {
    await pg.exec(sql("0003_agent_memory.sql"));
    await db.query("INSERT INTO atlas.schema_migrations (version, name) VALUES (3, 'agent_memory')");
    const mem = (title: string, kind: string, extra = "", values = "") =>
      db.query(
        `INSERT INTO atlas.memory_items (category, kind, title, content, area, agent_id, source_kind, source_ref, origin, created_by, updated_by${extra}) VALUES ('operational', $1, $2, 'synthetic', 'projects', 'task-writer', 'run', 'run-1', 'agent', 'task-writer', 'task-writer'${values}) RETURNING id`,
        [kind, title],
      );
    await mem("pending lesson", "lesson");
    await mem("held", "fact", ", suspicious", ", 'instruction-like'");
    await mem("retired", "fact", ", retired_at, retired_by", ", '2026-12-01T00:00:00Z', 'owner'");
    await mem("expired", "context", ", expires_at", ", '2026-12-01T00:00:00Z'");
    await db.query(
      "INSERT INTO atlas.memory_items (category, kind, title, content, area, source_kind, source_ref, origin, created_by, updated_by, verification, verified_by, verified_at) VALUES ('project_knowledge', 'procedure', 'trusted', 'synthetic', 'projects', 'person', 'k', 'owner', 'owner', 'owner', 'verified', 'owner', $1)",
      [NOW.toISOString()],
    );
    const h = await dataHealth(db, { now: NOW });
    expect(h.schema.applied).toEqual([1, 3]);
    expect(h.memory).toEqual({ pendingReview: 1, held: 1, verified: 1, disputed: 0, superseded: 0, archived: 2, trustedProcedures: 1, lessons: 1 });
    expect(h.tables.find((t) => t.table === "memory_items")).toMatchObject({ present: true, rows: 5 });
  });

  it("clamps the window from the query string", () => {
    expect(windowHoursOf(null)).toBe(HEALTH_WINDOW_HOURS);
    expect(windowHoursOf("abc")).toBe(HEALTH_WINDOW_HOURS);
    expect(windowHoursOf("0")).toBe(HEALTH_WINDOW_HOURS);
    expect(windowHoursOf("24")).toBe(24);
    expect(windowHoursOf("999999")).toBe(HEALTH_WINDOW_MAX_HOURS);
  });
});

describe("source coverage (migration 0008)", () => {
  const all = ["0002_executive", "0003_agent_memory", "0004_engineering", "0005_missions", "0006_departments", "0007_life_strategy", "0008_run_provenance"];
  it("is null before 0008, then shows from when each source was mirrored, as findings too", async () => {
    expect((await dataHealth(db, { now: NOW })).sources).toBeNull();
    for (const f of all) await pg.exec(sql(`${f}.sql`));
    expect((await dataHealth(db, { now: NOW })).sources).toEqual([]);
    expect(healthFindings(await dataHealth(db, { now: NOW }), coverageOf([], [])).map((f) => f.text)).toContain("No n8n or GitHub run history has been mirrored yet, so those runs are not in Atlas.");
    await db.query(
      "INSERT INTO atlas.run_source_coverage (source, workflow_id, covered_from, last_run_at, last_synced_at, runs_seen) VALUES ('n8n', '', '2026-12-01T15:00:00Z', '2026-12-04T10:00:00Z', '2026-12-04T11:00:00Z', 12), ('n8n', 'Zkzfy1DfHeExIJ97', '2026-12-01T15:00:00Z', '2026-12-04T10:00:00Z', '2026-12-04T11:00:00Z', 12), ('on-demand', '', '2026-12-04T09:00:00Z', '2026-12-04T09:00:00Z', '2026-12-04T09:00:00Z', 1)",
    );
    const h = await dataHealth(db, { now: NOW });
    expect(h.sources).toEqual([
      { source: "n8n", coveredFrom: "2026-12-01T15:00:00.000Z", lastRunAt: "2026-12-04T10:00:00.000Z", lastSyncedAt: "2026-12-04T11:00:00.000Z", runsSeen: 12, workflows: 1 },
      { source: "on-demand", coveredFrom: "2026-12-04T09:00:00.000Z", lastRunAt: "2026-12-04T09:00:00.000Z", lastSyncedAt: "2026-12-04T09:00:00.000Z", runsSeen: 1, workflows: 0 },
    ]);
    const texts = healthFindings(h, coverageOf([], [])).map((f) => f.text);
    expect(texts).toContain("n8n runs are in Atlas from 12/1/2026; anything earlier is not recorded.");
    expect(texts.some((t) => t.startsWith("Run button"))).toBe(false);
  });
});

describe("GET health route", () => {
  const deps = () => ({ db, sink: () => {} });
  it("answers Khaneil and refuses agent keys", async () => {
    const owner = await forOwner(new Request("https://atlas.test/api/data/health?hours=24", { headers: { "cf-access-authenticated-user-email": "k@example.com" } }), ENV, "health", deps());
    expect(owner.status).toBe(200);
    expect(((await owner.json()) as { runs: { windowHours: number } }).runs.windowHours).toBe(24);
    const agent = await forAgent(new Request("https://atlas.test/api/hooks/data/health", { headers: { authorization: `Bearer ${WRITER}` } }), ENV, "health", deps());
    expect(agent.status).toBe(403);
  });
});

describe("coverageOf", () => {
  const a = (catalogId: string, runs: number) => ({ catalogId, runs, succeeded: runs, failed: 0, live: 0, timedOut: 0, firstRunAt: null, lastRunAt: runs ? "2026-12-04T10:00:00.000Z" : null, costReportedRuns: 0, costUsd: null, tokensReportedRuns: 0, externalIdRuns: 0 });
  it("marks catalog agents without runs as having no recorded runs, and lists unmapped ids", () => {
    const c = coverageOf(["atlas-task-writer", "dataset-census", "site-builder"], [a("atlas-task-writer", 3), a("mystery-agent", 1)]);
    expect(c).toMatchObject({ covered: 1, total: 3, unmapped: ["mystery-agent"] });
    expect(c.ratio).toBeCloseTo(1 / 3);
    expect(c.rows.map((r) => [r.catalogId, r.state])).toEqual([
      ["atlas-task-writer", "recorded"],
      ["dataset-census", "no-recorded-runs"],
      ["site-builder", "no-recorded-runs"],
    ]);
  });
  it("has no ratio for an empty catalog", () => {
    expect(coverageOf([], []).ratio).toBeNull();
  });
  it("counts whole hours since a write", () => {
    expect(hoursSince("2026-12-04T09:30:00Z", NOW)).toBe(2);
    expect(hoursSince(null, NOW)).toBeNull();
    expect(hoursSince("nope", NOW)).toBeNull();
  });
});

describe("healthFindings", () => {
  it("states gaps from the answer, worst first, with unknown cost never read as free", async () => {
    await run("task-writer", "succeeded", "2026-12-04T10:00:00Z", { external: "1" });
    await run("task-writer", "failed", "2026-12-03T10:00:00Z", { cost: 0.01 });
    const h = await dataHealth(db, { now: NOW });
    const f = healthFindings(h, coverageOf(["atlas-task-writer", "site-builder"], h.runs.agents));
    expect(f.map((x) => x.tone)).toEqual(["bad", "bad", "warn", "warn", "warn"]);
    expect(f.map((x) => x.text)).toEqual([
      "Migrations 2, 3, 4, 5, 6, 7, 8, 9, 10 not applied yet.",
      "1 of 2 runs failed.",
      "1 of 2 catalog agents have recorded runs in the last 7 days. The rest have no evidence in Atlas yet.",
      "1 of 2 runs reported a cost; the rest are unknown, not free.",
      "0 of 2 runs reported token use.",
    ]);
  });
  it("labels windows in days or hours", () => {
    expect(windowLabel(24)).toBe("1 day");
    expect(windowLabel(168)).toBe("7 days");
    expect(windowLabel(6)).toBe("6 hours");
  });
});
