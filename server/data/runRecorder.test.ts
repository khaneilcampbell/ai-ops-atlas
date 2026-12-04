import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { forAgent, forOwner, type DataEnv } from "./api";
import type { Db } from "./db";
import { MAX_RUNS_PER_CALL, parseRunRecord, recordAgentRun, recordAgentRuns, runKeyOf, runLinkOf } from "./runRecorder";

// POST runs/mirror and recordAgentRun: every agent's runs in atlas.agent_runs under its catalog id,
// written once, updated when they finish, never counted twice (Khaneil, 2026-12-04).
const CORE = readFileSync(new URL("../../db/migrations/0001_atlas_core.sql", import.meta.url), "utf8");
const MEMORY = readFileSync(new URL("../../db/migrations/0003_agent_memory.sql", import.meta.url), "utf8");
const WRITER = "w".repeat(40), REPORTS = "r".repeat(40);
const ENV: DataEnv = { ATLAS_DATA_KEYS: `task-writer:${WRITER}`, ATLAS_SELF_REPORTS_KEY: REPORTS };
let pg: PGlite;
let db: Db;
beforeAll(() => {
  pg = new PGlite();
  db = { query: async <T,>(t: string, p: unknown[] = []) => (await pg.query<T>(t, p)).rows, tx: (fn) => pg.transaction((t) => fn({ query: async <T,>(q: string, p: unknown[] = []) => (await t.query<T>(q, p)).rows, tx: (f) => f(db) } as Db)) } as Db;
});
afterAll(async () => pg.close());
beforeEach(async () => {
  await db.query("DROP SCHEMA IF EXISTS atlas CASCADE");
  await pg.exec(CORE);
  await db.query("INSERT INTO atlas.schema_migrations (version, name) VALUES (1, 'atlas_core')");
});
const deps = () => ({ db, sink: () => {} });
const post = async (key: string | null, body: unknown) => {
  const headers: Record<string, string> = key ? { authorization: `Bearer ${key}` } : { "cf-access-authenticated-user-email": "k@example.com" };
  const req = new Request("https://atlas.test/api/hooks/data/runs/mirror", { method: "POST", body: JSON.stringify(body), headers });
  const res = key ? await forAgent(req, ENV, "runs/mirror", deps()) : await forOwner(req, ENV, "runs/mirror", deps());
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
};
const NOW = Date.now();
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const n8n = (id: string, status: string, extra: Record<string, unknown> = {}) => ({ catalogId: "benjaire-product-lab", source: "n8n", externalId: id, workflowId: "Zkzfy1DfHeExIJ97", status, startedAt: ago(30), ...extra });
const rows = () => db.query<Record<string, unknown>>("SELECT agent_id, workflow_id, external_run_id, status, finished_at, input_ref, cost_usd::text AS cost, version FROM atlas.agent_runs ORDER BY external_run_id");

describe("runs/mirror", () => {
  it("is open only to the self-reports key (and Khaneil)", async () => {
    expect((await post(WRITER, { runs: [n8n("1", "succeeded")] })).status).toBe(403);
    expect((await post("x".repeat(40), { runs: [n8n("1", "succeeded")] })).status).toBe(401);
    expect((await post(null, { runs: [n8n("1", "succeeded", { finishedAt: ago(29) })] })).status).toBe(200);
    expect(await rows()).toHaveLength(1);
  });

  it("records each run once under its catalog id, then updates it when it finishes", async () => {
    const first = await post(REPORTS, { runs: [n8n("101", "running"), n8n("102", "failed", { finishedAt: ago(29) })] });
    expect(first.status).toBe(200);
    expect(first.json).toMatchObject({ result: "mirrored", recorded: 2, updated: 0, unchanged: 0, refused: [] });
    const again = await post(REPORTS, { runs: [n8n("101", "succeeded", { finishedAt: ago(25) }), n8n("102", "failed", { finishedAt: ago(29) })] });
    expect(again.json).toMatchObject({ recorded: 0, updated: 1, unchanged: 1 });
    const [a, b] = await rows();
    expect(a).toMatchObject({ agent_id: "benjaire-product-lab", workflow_id: "Zkzfy1DfHeExIJ97", external_run_id: "101", status: "succeeded", version: 2 });
    expect(a.finished_at).not.toBeNull();
    expect(b).toMatchObject({ status: "failed", version: 1, input_ref: null });
  });

  it("never moves a finished run back to running", async () => {
    await post(REPORTS, { runs: [n8n("201", "succeeded", { finishedAt: ago(20) })] });
    const back = await post(REPORTS, { runs: [n8n("201", "running")] });
    expect(back.json).toMatchObject({ updated: 0, unchanged: 1 });
    expect((await rows())[0].status).toBe("succeeded");
  });

  it("skips a run the agent's own key already recorded, so nothing counts twice", async () => {
    await db.query("INSERT INTO atlas.agent_runs (agent_id, idempotency_key, status, external_run_id, workflow_id) VALUES ('task-writer', 'own-run-0001', 'succeeded', '301', 'Wf1')");
    const r = await post(REPORTS, { runs: [{ ...n8n("301", "succeeded", { finishedAt: ago(29) }), catalogId: "atlas-task-writer", workflowId: "Wf1" }] });
    expect(r.json).toMatchObject({ recorded: 0, alreadyRecorded: 1 });
    expect(await rows()).toHaveLength(1);
  });

  it("refuses bad runs one by one and keeps the rest", async () => {
    const r = await post(REPORTS, {
      runs: [n8n("401", "succeeded"), { ...n8n("402", "succeeded"), prompt: "secret" }, n8n("403", "timed_out"), n8n("404", "running", { finishedAt: ago(1) }), { ...n8n("405", "failed"), startedAt: "soon" }, { ...n8n("406", "failed"), catalogId: "Not An Id" }],
    });
    expect(r.status).toBe(200);
    expect(r.json.recorded).toBe(1);
    expect((r.json.refused as { index: number }[]).map((x) => x.index)).toEqual([1, 2, 3, 4, 5]);
    expect(JSON.stringify(r.json)).not.toContain("secret\"");
  });

  it("refuses an empty, oversized or malformed body", async () => {
    expect((await post(REPORTS, { runs: [] })).status).toBe(400);
    expect((await post(REPORTS, [n8n("1", "succeeded")])).status).toBe(400);
    expect((await post(REPORTS, { runs: [n8n("1", "succeeded")], extra: 1 })).status).toBe(400);
    expect((await post(REPORTS, { runs: Array.from({ length: MAX_RUNS_PER_CALL + 1 }, (_, i) => n8n(String(i), "succeeded")) })).status).toBe(413);
  });

  it("records the same n8n run for each catalog entry that links its workflow, and GitHub runs too", async () => {
    const gh = { catalogId: "atlas-engineer", source: "github", externalId: "9001", workflowId: "khaneilcampbell/ai-ops-atlas/ci.yml", status: "cancelled", startedAt: ago(60), finishedAt: ago(50) };
    const r = await post(REPORTS, { runs: [n8n("501", "succeeded"), { ...n8n("501", "succeeded"), catalogId: "agent-factory" }, gh, gh] });
    expect(r.json).toMatchObject({ recorded: 3, refused: [] });
  });

  it("keeps mirrored running runs alive on the memory schema and counts them in agent reports", async () => {
    await pg.exec(MEMORY);
    await db.query("INSERT INTO atlas.schema_migrations (version, name) VALUES (3, 'agent_memory')");
    await post(REPORTS, { runs: [n8n("601", "running")] });
    const [run] = await db.query<{ heartbeat_at: string | null }>("SELECT heartbeat_at FROM atlas.agent_runs");
    expect(run.heartbeat_at).not.toBeNull();
    const res = await forAgent(new Request("https://atlas.test/api/hooks/data/reports/agents", { headers: { authorization: `Bearer ${REPORTS}` } }), ENV, "reports/agents", deps());
    const body = (await res.json()) as { agents: { catalogId: string; running: number }[] };
    expect(body.agents.find((a) => a.catalogId === "benjaire-product-lab")).toMatchObject({ running: 1 });
  });
});

describe("recordAgentRun (for the on-demand Run button)", () => {
  it("records a run with model, tokens and cost, and finishes it later by the same id", async () => {
    const start = await recordAgentRun(db, { catalogId: "benjaire-product-lab", source: "on-demand", externalId: "od-1", status: "running", startedAt: ago(2) }, { memoryReady: false });
    expect(start.outcome).toBe("recorded");
    const end = await recordAgentRun(db, { catalogId: "benjaire-product-lab", source: "on-demand", externalId: "od-1", status: "succeeded", startedAt: ago(2), finishedAt: ago(0), model: "claude-haiku", inputTokens: 1200, outputTokens: 300, costUsd: 0.0123, resultSummary: "Drafted 3 listings" }, { memoryReady: false });
    expect(end).toEqual({ runId: start.runId, outcome: "updated" });
    expect((await rows())[0]).toMatchObject({ status: "succeeded", cost: "0.0123" });
    await expect(recordAgentRun(db, { catalogId: "x", source: "on-demand", externalId: "od 2", status: "running", startedAt: ago(1) }, { memoryReady: false })).rejects.toThrow(/externalId/);
  });

  it("answers in one statement for a full batch", async () => {
    const runs = Array.from({ length: MAX_RUNS_PER_CALL }, (_, i) => n8n(String(1000 + i), "succeeded", { finishedAt: ago(1) }));
    const r = await recordAgentRuns(db, runs, { memoryReady: false });
    expect(r.recorded).toBe(MAX_RUNS_PER_CALL);
    expect(r.runIds.every(Boolean)).toBe(true);
  });
});

describe("helpers", () => {
  it("keys a run by source, run id and catalog id, hashing long ones", async () => {
    expect(await runKeyOf({ source: "n8n", externalId: "77", catalogId: "agent-factory" })).toBe("run:n8n:77:agent-factory");
    const long = await runKeyOf({ source: "on-demand", externalId: "e".repeat(120), catalogId: "c".repeat(60) });
    expect(long.length).toBeLessThanOrEqual(128);
    expect(long).toMatch(/^run:on-demand:[0-9a-f]{48}$/);
  });
  it("links runs back to where they ran", () => {
    expect(runLinkOf({ source: "n8n", workflowId: "Wf1", externalId: "5" })).toBe("https://khancam15.app.n8n.cloud/workflow/Wf1/executions/5");
    expect(runLinkOf({ source: "github", workflowId: "khaneilcampbell/ai-ops-atlas/ci.yml", externalId: "9" })).toBe("https://github.com/khaneilcampbell/ai-ops-atlas/actions/runs/9");
    expect(runLinkOf({ source: "on-demand", workflowId: null, externalId: "x" })).toBeNull();
  });
  it("refuses a future start", () => {
    expect(parseRunRecord({ catalogId: "a", source: "n8n", externalId: "1", status: "running", startedAt: new Date(Date.now() + 3_600_000).toISOString() })).toMatchObject({ ok: false });
  });
});

describe("run provenance (migration 0008)", () => {
  const MIGRATIONS = new URL("../../db/migrations/", import.meta.url);
  const all = ["0002_executive", "0003_agent_memory", "0004_engineering", "0005_missions", "0006_departments", "0007_life_strategy", "0008_run_provenance"];
  const migrate = async (upTo = all.length, from = 0) => {
    for (const f of all.slice(from, upTo)) await pg.exec(readFileSync(new URL(`${f}.sql`, MIGRATIONS), "utf8"));
  };
  const prov = (extra: Record<string, unknown> = {}) => n8n("701", "failed", { finishedAt: ago(29), triggerType: "schedule", workflowVersion: "v-3f2a", departmentId: "product_growth", correlationId: "op-42", outputRef: "library:reports/42", errorClass: "rate-limit", costUsd: 0.12, costBasis: "measured", ...extra });
  const one = async (key: string) => (await db.query<Record<string, unknown>>("SELECT source, trigger_type, workflow_version, department_id, parent_run_id::text AS parent, correlation_id, mission_id::text AS mission, output_ref, error_class, cost_basis FROM atlas.agent_runs WHERE external_run_id = $1", [key]))[0];

  it("checks provenance fields and refuses bad ones", () => {
    expect(parseRunRecord(prov()).ok).toBe(true);
    expect(parseRunRecord(prov({ triggerType: "cron" }))).toMatchObject({ ok: false, error: expect.stringContaining("triggerType") });
    expect(parseRunRecord(prov({ parentRunId: "not-a-uuid" }))).toMatchObject({ ok: false, error: expect.stringContaining("parentRunId") });
    expect(parseRunRecord(prov({ errorClass: "Rate Limit!" }))).toMatchObject({ ok: false, error: expect.stringContaining("errorClass") });
    expect(parseRunRecord(prov({ costUsd: null }))).toMatchObject({ ok: false, error: "costBasis needs costUsd." });
    expect(parseRunRecord(prov({ outputRef: "x".repeat(501) }))).toMatchObject({ ok: false });
  });

  it("before 0008, records the run and drops provenance, counting what it dropped", async () => {
    const r = await recordAgentRuns(db, [prov(), n8n("702", "running")], { memoryReady: false, provenanceReady: false });
    expect(r).toMatchObject({ recorded: 2, provenanceDropped: 1, refused: [] });
  });

  it("after 0008, stores source and provenance, and keeps them on later updates", async () => {
    await migrate();
    const parent = await recordAgentRun(db, { catalogId: "benjaire-product-lab", source: "on-demand", externalId: "run-1", status: "succeeded", startedAt: ago(40), finishedAt: ago(39) }, { memoryReady: true, provenanceReady: true });
    const r = await recordAgentRuns(db, [prov({ parentRunId: parent.runId })], { memoryReady: true, provenanceReady: true });
    expect(r).toMatchObject({ recorded: 1, provenanceDropped: 0 });
    expect(await one("701")).toEqual({ source: "n8n", trigger_type: "schedule", workflow_version: "v-3f2a", department_id: "product_growth", parent: parent.runId, correlation_id: "op-42", mission: null, output_ref: "library:reports/42", error_class: "rate-limit", cost_basis: "measured" });
    // Sent again without provenance: nothing changes and nothing is wiped.
    const again = await recordAgentRuns(db, [n8n("701", "failed", { finishedAt: ago(29) })], { memoryReady: true, provenanceReady: true });
    expect(again).toMatchObject({ unchanged: 1, updated: 0 });
    expect(await one("701")).toMatchObject({ trigger_type: "schedule", correlation_id: "op-42", cost_basis: "measured" });
  });

  it("drops a parent run or mission that doesn't exist instead of failing the call", async () => {
    await migrate();
    const r = await recordAgentRuns(db, [prov({ parentRunId: "00000000-0000-4000-8000-000000000000", missionId: "00000000-0000-4000-8000-000000000001" })], { memoryReady: true, provenanceReady: true });
    expect(r).toMatchObject({ recorded: 1, refused: [] });
    expect(await one("701")).toMatchObject({ parent: null, mission: null });
  });

  it("widens source coverage: earliest start, latest start, and new rows only", async () => {
    await migrate();
    await recordAgentRuns(db, [n8n("801", "succeeded", { startedAt: ago(60), finishedAt: ago(59) }), n8n("802", "running", { startedAt: ago(10) })], { memoryReady: true, provenanceReady: true });
    await recordAgentRuns(db, [n8n("802", "succeeded", { startedAt: ago(10), finishedAt: ago(5) }), n8n("800", "succeeded", { startedAt: ago(120), finishedAt: ago(119) })], { memoryReady: true, provenanceReady: true });
    const cov = await db.query<{ source: string; workflow_id: string; covered_from: Date; last_run_at: Date; runs_seen: number }>("SELECT source, workflow_id, covered_from, last_run_at, runs_seen FROM atlas.run_source_coverage ORDER BY workflow_id");
    expect(cov.map((c) => [c.source, c.workflow_id, c.runs_seen])).toEqual([
      ["n8n", "", 3],
      ["n8n", "Zkzfy1DfHeExIJ97", 3],
    ]);
    expect(new Date(cov[0].covered_from).toISOString()).toBe(ago(120));
    expect(new Date(cov[0].last_run_at).toISOString()).toBe(ago(10));
  });

  it("backfills source and coverage for runs recorded before 0008, and the down migration removes it all", async () => {
    await migrate(all.length - 1);
    await recordAgentRuns(db, [n8n("901", "succeeded", { finishedAt: ago(29) })], { memoryReady: true });
    await migrate(all.length, all.length - 1);
    expect(await one("901")).toMatchObject({ source: "n8n" });
    expect(await db.query("SELECT source, workflow_id, runs_seen FROM atlas.run_source_coverage ORDER BY workflow_id")).toEqual([
      { source: "n8n", workflow_id: "", runs_seen: 1 },
      { source: "n8n", workflow_id: "Zkzfy1DfHeExIJ97", runs_seen: 1 },
    ]);
    await pg.exec(readFileSync(new URL("0008_run_provenance.down.sql", MIGRATIONS), "utf8"));
    expect((await db.query<{ ok: boolean }>("SELECT to_regclass('atlas.run_source_coverage') IS NULL AS ok"))[0].ok).toBe(true);
    expect(await db.query("SELECT count(*)::int AS n FROM atlas.agent_runs")).toEqual([{ n: 1 }]);
  });
});
