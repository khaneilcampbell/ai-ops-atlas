import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { forAgent, type DataEnv } from "./api";
import type { Db } from "./db";
import { classifyError, gradeUngradedRuns, RULES_GRADER, ruleGradeOf } from "./runGrader";
import { recordAgentRuns } from "./runRecorder";

// Atlas Learning Cycle step 1 (Khaneil, 2026-12-15): every finished run gets a grade from fixed
// rules, no AI. The agent's own feedback goes first; the rules never add a second grade.
const CORE = readFileSync(new URL("../../db/migrations/0001_atlas_core.sql", import.meta.url), "utf8");
const MEMORY = readFileSync(new URL("../../db/migrations/0003_agent_memory.sql", import.meta.url), "utf8");
const WRITER = "w".repeat(40);
const ENV: DataEnv = { ATLAS_DATA_KEYS: `task-writer:${WRITER}` };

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
afterAll(async () => pg.close());
beforeEach(async () => {
  await db.query("DROP SCHEMA IF EXISTS atlas CASCADE");
  await pg.exec(CORE);
  await db.query("INSERT INTO atlas.schema_migrations (version, name) VALUES (1, 'atlas_core')");
  await pg.exec(MEMORY);
  await db.query("INSERT INTO atlas.schema_migrations (version, name) VALUES (3, 'agent_memory')");
});

const NOW = Date.now();
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const n8n = (id: string, status: string, extra: Record<string, unknown> = {}) => ({ catalogId: "benjaire-product-lab", source: "n8n", externalId: id, workflowId: "Zkzfy1DfHeExIJ97", status, startedAt: ago(180), ...extra });
const grades = () =>
  db.query<Record<string, unknown>>(
    "SELECT r.external_run_id AS ext, f.verdict, f.quality_score, f.error_class, f.retryable, f.created_by, f.checks FROM atlas.run_feedback f JOIN atlas.agent_runs r ON r.id = f.run_id ORDER BY r.external_run_id",
  );

describe("ruleGradeOf", () => {
  const base = { status: "succeeded", resultSummary: "Filed 2 tasks.", error: null, durationMs: 20_000, usualMs: 15_000 };

  it("passes a succeeded run that reported what it did, with no error, in its usual time", () => {
    const g = ruleGradeOf(base);
    expect(g).toMatchObject({ verdict: "passed", qualityScore: 100, errorClass: null });
    expect(g.checks.map((c) => c.name)).toEqual(["finished", "no error", "reported", "usual time"]);
  });

  it("counts a GitHub Actions run's conclusion as its result", () => {
    expect(ruleGradeOf({ ...base, resultSummary: null, github: true })).toMatchObject({ verdict: "passed", qualityScore: 100 });
  });

  it("calls a silent success unverified, never passed or failed", () => {
    expect(ruleGradeOf({ ...base, resultSummary: null })).toMatchObject({ verdict: "unverified", qualityScore: 75 });
    expect(ruleGradeOf({ ...base, resultSummary: "  ", usualMs: null })).toMatchObject({ verdict: "unverified", qualityScore: 67 });
  });

  it("marks a slow or error-carrying success partial", () => {
    expect(ruleGradeOf({ ...base, durationMs: 15_000 * 3 + 61_000 })).toMatchObject({ verdict: "partial" });
    expect(ruleGradeOf({ ...base, durationMs: 15_000 * 3 + 60_000 }).verdict).toBe("passed");
    expect(ruleGradeOf({ ...base, error: "2 task writes were refused" })).toMatchObject({ verdict: "partial" });
  });

  it("fails failed and timed-out runs with an error class, and leaves cancelled ones unverified", () => {
    expect(ruleGradeOf({ ...base, status: "failed", error: "Request failed with status 429" })).toMatchObject({ verdict: "failed", qualityScore: 0, errorClass: "rate-limit", retryable: true });
    expect(ruleGradeOf({ ...base, status: "timed_out" })).toMatchObject({ verdict: "failed", errorClass: "timeout", retryable: true });
    expect(ruleGradeOf({ ...base, status: "cancelled" })).toMatchObject({ verdict: "unverified", qualityScore: null });
  });

  it("sorts error text into a few classes", () => {
    expect(classifyError("failed", "401 Unauthorized")).toEqual({ errorClass: "auth", retryable: false });
    expect(classifyError("failed", "Claude did not return JSON")).toEqual({ errorClass: "model-output", retryable: true });
    expect(classifyError("failed", "getaddrinfo ENOTFOUND api.example.com")).toEqual({ errorClass: "network", retryable: true });
    expect(classifyError("failed", "something odd")).toEqual({ errorClass: "other", retryable: null });
    expect(classifyError("failed", null)).toEqual({ errorClass: "unknown", retryable: null });
  });
});

describe("grading recorded runs", () => {
  it("grades each finished run once when runs are mirrored, and leaves running ones alone", async () => {
    const r = await recordAgentRuns(db, [n8n("1", "succeeded", { finishedAt: ago(170), resultSummary: "Found 3 ideas." }), n8n("2", "succeeded", { startedAt: ago(1600), finishedAt: ago(1500) }), n8n("3", "failed", { finishedAt: ago(170), error: "timeout after 300s" }), n8n("4", "running")], { memoryReady: true });
    expect(r.graded).toBe(3);
    const g = await grades();
    expect(g.map((x) => [x.ext, x.verdict, x.created_by])).toEqual([
      ["1", "passed", RULES_GRADER],
      ["2", "unverified", RULES_GRADER],
      ["3", "failed", RULES_GRADER],
    ]);
    expect(g[2]).toMatchObject({ error_class: "timeout", retryable: true });
    // Run 4 finishes later: only it is graded, nothing twice.
    const again = await recordAgentRuns(db, [n8n("4", "cancelled", { finishedAt: ago(100) }), n8n("1", "succeeded", { finishedAt: ago(170) })], { memoryReady: true });
    expect(again.graded).toBe(1);
    expect((await grades()).map((x) => x.verdict)).toEqual(["passed", "unverified", "failed", "unverified"]);
    expect(await gradeUngradedRuns(db)).toBe(0);
  });

  it("gives a silent success a day for its result line, and counts a GitHub run's own conclusion", async () => {
    const gh = { catalogId: "atlas-ci", source: "github", externalId: "9001", workflowId: "khaneilcampbell/ai-ops-atlas/ci.yml", status: "succeeded", startedAt: ago(180), finishedAt: ago(170) };
    await recordAgentRuns(db, [n8n("50", "succeeded", { finishedAt: ago(170) }), gh], { memoryReady: true });
    expect((await grades()).map((x) => [x.ext, x.verdict])).toEqual([["9001", "passed"]]);
    // Its Library summary arrives with a later mirror call: now it passes.
    const later = await recordAgentRuns(db, [n8n("50", "succeeded", { finishedAt: ago(170), resultSummary: "Site healthy." })], { memoryReady: true });
    expect(later.graded).toBe(1);
    expect((await grades()).map((x) => [x.ext, x.verdict])).toEqual([["50", "passed"], ["9001", "passed"]]);
  });

  it("backfills older ungraded runs inside the window, and skips older ones", async () => {
    await recordAgentRuns(db, [n8n("10", "failed", { finishedAt: ago(170) }), n8n("11", "failed", { finishedAt: ago(170) })], { memoryReady: false });
    await db.query("UPDATE atlas.agent_runs SET started_at = now() - interval '20 days', finished_at = now() - interval '20 days' WHERE external_run_id = '11'");
    expect(await gradeUngradedRuns(db)).toBe(1);
    expect((await grades()).map((x) => x.ext)).toEqual(["10"]);
    expect(await gradeUngradedRuns(db, { windowDays: 30 })).toBe(1);
  });

  it("checks time against the agent's usual run once it has 5 recent successes", async () => {
    const quick = Array.from({ length: 5 }, (_, i) => n8n(`2${i}`, "succeeded", { startedAt: ago(600), finishedAt: new Date(NOW - 600 * 60_000 + 10_000).toISOString(), resultSummary: "ok" }));
    const slow = n8n("29", "succeeded", { startedAt: ago(300), finishedAt: ago(290), resultSummary: "ok" });
    await recordAgentRuns(db, [...quick, slow], { memoryReady: true });
    const g = await grades();
    expect(g.find((x) => x.ext === "29")).toMatchObject({ verdict: "partial" });
    expect(g.find((x) => x.ext === "20")).toMatchObject({ verdict: "passed" });
  });

  it("waits an hour so the agent's own feedback comes first, and never adds a second grade", async () => {
    const res = await forAgent(
      new Request("https://atlas.test/api/hooks/data/runs", { method: "POST", headers: { authorization: `Bearer ${WRITER}`, "content-type": "application/json" }, body: JSON.stringify({ agentId: "task-writer", idempotencyKey: "grade-run-0001", status: "succeeded", taskKey: "job-grade" }) }),
      ENV,
      "runs",
      { db, sink: () => {} },
    );
    const runId = ((await res.json()) as { run: { id: string } }).run.id;
    expect(await gradeUngradedRuns(db)).toBe(0); // finished just now: the agent has an hour
    const fb = await forAgent(
      new Request("https://atlas.test/api/hooks/data/feedback", { method: "POST", headers: { authorization: `Bearer ${WRITER}`, "content-type": "application/json", "idempotency-key": "fb-grade-0001" }, body: JSON.stringify({ runId, verdict: "passed", checks: [{ name: "task filed", passed: true }], qualityScore: 90 }) }),
      ENV,
      "feedback",
      { db, sink: () => {} },
    );
    expect(fb.status).toBe(201);
    await db.query("UPDATE atlas.agent_runs SET started_at = now() - interval '3 hours', finished_at = now() - interval '3 hours' WHERE id = $1", [runId]);
    expect(await gradeUngradedRuns(db)).toBe(0);
    const all = await db.query<Record<string, unknown>>("SELECT verdict, quality_score, created_by FROM atlas.run_feedback");
    expect(all).toEqual([{ verdict: "passed", quality_score: 90, created_by: "task-writer" }]);
  });

  it("leaves runs that finished less than an hour ago for a later pass, and silent successes for a day", async () => {
    const r = await recordAgentRuns(db, [n8n("40", "succeeded", { startedAt: ago(30), finishedAt: ago(20), resultSummary: "ok" }), n8n("41", "succeeded", { startedAt: ago(30), finishedAt: ago(20) })], { memoryReady: true });
    expect(r.graded).toBe(0);
    await db.query("UPDATE atlas.agent_runs SET finished_at = now() - interval '61 minutes'");
    expect(await gradeUngradedRuns(db)).toBe(1);
    await db.query("UPDATE atlas.agent_runs SET finished_at = now() - interval '25 hours'");
    expect(await gradeUngradedRuns(db)).toBe(1);
    expect((await grades()).map((x) => [x.ext, x.verdict])).toEqual([["40", "passed"], ["41", "unverified"]]);
  });
});
