import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { forAgent, forOwner, type DataEnv } from "./api";
import type { D1, D1Statement } from "../live";
import type { Db } from "./db";
import { attributionOf, handoffKeyOf, handoffsDue, MAX_RUNS_PER_CALL, parseRunRecord, recordAgentRun, recordAgentRuns, runKeyOf, runLinkOf } from "./runRecorder";

// POST runs/mirror and recordAgentRun: every agent's runs in atlas.agent_runs under its catalog id,
// written once, updated when they finish, never counted twice (Khaneil, 2026-12-04).
const CORE = readFileSync(new URL("../../db/migrations/0001_atlas_core.sql", import.meta.url), "utf8");
const STRATEGY = readFileSync(new URL("../../db/migrations/0007_life_strategy.sql", import.meta.url), "utf8");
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

describe("runs/mirror result lines", () => {
  it("gives an n8n run the summary of what it filed in the Output Library", async () => {
    const rows = [{ execution_id: "n8n-701-report", summary: "Found 2 product ideas." }];
    const stmt: D1Statement = { bind: () => stmt, run: async () => ({}), all: async <T,>() => ({ results: rows as unknown as T[] }) };
    const live: D1 = { prepare: () => stmt, batch: async () => [] };
    const req = new Request("https://atlas.test/api/hooks/data/runs/mirror", { method: "POST", body: JSON.stringify({ runs: [n8n("701", "succeeded", { finishedAt: ago(29) }), n8n("702", "succeeded", { finishedAt: ago(29) })] }), headers: { authorization: `Bearer ${REPORTS}` } });
    const res = await forAgent(req, ENV, "runs/mirror", { db, sink: () => {}, live });
    expect(await res.json()).toMatchObject({ recorded: 2, resultLines: 1 });
    expect(await db.query("SELECT external_run_id, result_summary FROM atlas.agent_runs ORDER BY external_run_id")).toEqual([
      { external_run_id: "701", result_summary: "Found 2 product ideas." },
      { external_run_id: "702", result_summary: null },
    ]);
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

describe("run attribution to contract plays and goals", () => {
  const career = (id: string, extra: Record<string, unknown> = {}) => ({ catalogId: "career-execution", source: "n8n", externalId: id, workflowId: "careerExec01", status: "succeeded", startedAt: ago(30), finishedAt: ago(29), ...extra });
  const attributed = () => db.query<{ external_run_id: string; input_ref: string | null; goal_id: string | null }>("SELECT external_run_id, input_ref, goal_id::text FROM atlas.agent_runs ORDER BY external_run_id");

  it("tags a run with its play, and with no goal while atlas.goals has no codes", async () => {
    await post(REPORTS, { runs: [career("501"), n8n("502", "succeeded", { finishedAt: ago(29) })] });
    expect(await attributed()).toEqual([
      { external_run_id: "501", input_ref: "play:career-studio-lead/application-prep", goal_id: null },
      { external_run_id: "502", input_ref: null, goal_id: null }, // Product Lab runs two plays: never guessed
    ]);
  });

  it("links the goal once its row exists, and fills older runs without overwriting anything", async () => {
    await pg.exec(STRATEGY);
    await post(REPORTS, { runs: [career("601")] });
    await db.query("UPDATE atlas.agent_runs SET goal_id = NULL");
    const [g] = await db.query<{ id: string }>(
      "INSERT INTO atlas.goals (title, area, origin, created_by, updated_by, code) VALUES ('Move into AI engineering', 'career', 'owner', 'owner', 'owner', 'LS-001') RETURNING id::text AS id",
    );
    await post(REPORTS, { runs: [career("601"), career("602")] });
    expect(await attributed()).toEqual([
      { external_run_id: "601", input_ref: "play:career-studio-lead/application-prep", goal_id: g.id },
      { external_run_id: "602", input_ref: "play:career-studio-lead/application-prep", goal_id: g.id },
    ]);
    await db.query("UPDATE atlas.agent_runs SET input_ref = 'mission:x' WHERE external_run_id = '602'");
    await post(REPORTS, { runs: [career("602")] });
    expect((await attributed())[1].input_ref).toBe("mission:x");
  });

  it("leaves unknown automations unattributed", () => {
    expect(attributionOf("not-in-any-contract", new Map())).toEqual({ input_ref: null, goal_id: null });
    expect(attributionOf("career-execution", new Map([["LS-001", "g"]]))).toEqual({ input_ref: "play:career-studio-lead/application-prep", goal_id: "g" });
  });
});

describe("handoffs: a finished play queues the next play as a Task Center task", () => {
  const qualify = (id: string, extra: Record<string, unknown> = {}) => ({ catalogId: "career-opportunity-studio", source: "n8n", externalId: id, workflowId: "careerOpp01", status: "succeeded", startedAt: ago(30), finishedAt: ago(29), ...extra });
  const tasks = () => db.query<{ title: string; area: string; status: string; source: string; created_by: string; dedupe_key: string; goal_id: string | null }>(
    "SELECT title, area, status, source, created_by, dedupe_key, goal_id::text FROM atlas.tasks ORDER BY dedupe_key",
  );
  const memory = async () => {
    await pg.exec(MEMORY);
    await db.query("INSERT INTO atlas.schema_migrations (version, name) VALUES (3, 'agent_memory')");
  };

  it("queues Grace's application pack and Elijah's learning plan once after a qualified-roles run", async () => {
    await memory();
    await pg.exec(STRATEGY);
    const [g] = await db.query<{ id: string }>(
      "INSERT INTO atlas.goals (title, area, origin, created_by, updated_by, code) VALUES ('Move into AI engineering', 'career', 'owner', 'owner', 'owner', 'LS-001') RETURNING id::text AS id",
    );
    const r = await post(REPORTS, { runs: [qualify("701"), qualify("702")] });
    expect(r.json).toMatchObject({ recorded: 2, handoffsQueued: 2 });
    expect(await tasks()).toEqual([
      { title: "Prepare an application pack (handed over by career-studio-lead)", area: "career", status: "queued", source: "agent", created_by: "career-studio-lead", dedupe_key: "handoff:career-studio-lead.application-prep", goal_id: g.id },
      { title: "Monthly skill plan from target-role gaps (handed over by career-studio-lead)", area: "career", status: "queued", source: "agent", created_by: "career-studio-lead", dedupe_key: "handoff:development-hub-lead.learning-plan", goal_id: g.id },
    ]);
    // Still open: a later run adds nothing. Once done, the next run queues it again.
    expect((await post(REPORTS, { runs: [qualify("703")] })).json).toMatchObject({ handoffsQueued: 0 });
    await db.query("UPDATE atlas.tasks SET status = 'completed' WHERE dedupe_key = $1", [handoffKeyOf({ agentId: "career-studio-lead", play: "application-prep" })]);
    expect((await post(REPORTS, { runs: [qualify("704")] })).json).toMatchObject({ handoffsQueued: 1 });
    expect(await tasks()).toHaveLength(3);
  });

  it("hands nothing on for a failed, running, old or unattributed run, or before the memory schema", async () => {
    expect((await post(REPORTS, { runs: [qualify("801")] })).json).toMatchObject({ recorded: 1, handoffsQueued: 0 });
    await memory();
    const r = await post(REPORTS, {
      runs: [qualify("802", { status: "failed" }), qualify("803", { status: "running", finishedAt: undefined }), qualify("804", { startedAt: ago(4000), finishedAt: ago(3990) }), n8n("805", "succeeded", { finishedAt: ago(29) })],
    });
    expect(r.json).toMatchObject({ recorded: 4, handoffsQueued: 0 });
    expect(await tasks()).toEqual([]);
  });

  it("picks one handoff per next play from a batch", () => {
    const run = (id: string) => ({ catalogId: "career-opportunity-studio", source: "n8n" as const, externalId: id, status: "succeeded" as const, startedAt: ago(30), finishedAt: ago(29) });
    expect(handoffsDue([run("1"), run("2")], NOW).map((h) => `${h.to.agentId}/${h.to.play}`)).toEqual(["career-studio-lead/application-prep", "development-hub-lead/learning-plan"]);
  });
});
