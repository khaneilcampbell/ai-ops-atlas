import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { forAgent, forOwner, type DataEnv } from "./api";
import type { Db } from "./db";

// GET reports/agents: counts only, read by the self-reports key; other agent keys are refused.
const CORE = readFileSync(new URL("../../db/migrations/0001_atlas_core.sql", import.meta.url), "utf8");
const MEMORY = readFileSync(new URL("../../db/migrations/0003_agent_memory.sql", import.meta.url), "utf8");
const MISSIONS = readFileSync(new URL("../../db/migrations/0005_missions.sql", import.meta.url), "utf8");
const PAYMENTS = readFileSync(new URL("../../db/migrations/0018_commerce_payments.sql", import.meta.url), "utf8");
const WRITER = "w".repeat(40), REPORTS = "r".repeat(40);
const ENV: DataEnv = { ATLAS_DATA_KEYS: `task-writer:${WRITER},self-reports:${REPORTS}` };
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
const get = async (key: string | null) => {
  const req = new Request("https://atlas.test/api/hooks/data/reports/agents", { headers: key ? { authorization: `Bearer ${key}` } : { "cf-access-authenticated-user-email": "k@example.com" } });
  const res = key ? await forAgent(req, ENV, "reports/agents", deps()) : await forOwner(req, ENV, "reports/agents", deps());
  return { status: res.status, json: (await res.json()) as { message?: string; windowDays?: number; agents?: Record<string, unknown>[] } };
};
const run = (agent: string, status: string, cost: number | null, key: string) =>
  db.query("INSERT INTO atlas.agent_runs (agent_id, idempotency_key, status, cost_usd, input_tokens, output_tokens, result_summary) VALUES ($1, $2, $3, $4, 10, 5, 'secret summary')", [agent, key, status, cost]);

describe("reports/agents", () => {
  it("accepts the self-reports key from its own secret, next to the other agent keys", async () => {
    const env: DataEnv = { ATLAS_DATA_KEYS: `task-writer:${WRITER}`, ATLAS_SELF_REPORTS_KEY: ` ${REPORTS}\n` };
    const ask = (key: string) => forAgent(new Request("https://atlas.test/api/hooks/data/reports/agents", { headers: { authorization: `Bearer ${key}` } }), env, "reports/agents", deps());
    expect((await ask(REPORTS)).status).toBe(200);
    expect((await ask(WRITER)).status).toBe(403);
    expect((await ask("x".repeat(40))).status).toBe(401);
    const short: DataEnv = { ATLAS_SELF_REPORTS_KEY: "too-short" };
    expect((await forAgent(new Request("https://atlas.test/api/hooks/data/reports/agents", { headers: { authorization: "Bearer too-short" } }), short, "reports/agents", deps())).status).toBe(401);
  });
  it("counts runs per catalog agent and maps an agent key to its catalog entry", async () => {
    await run("task-writer", "succeeded", 0.02, "run-key-0001");
    await run("task-writer", "failed", null, "run-key-0002");
    await run("dataset-census", "succeeded", null, "run-key-0003");
    const { status, json } = await get(REPORTS);
    expect(status).toBe(200);
    expect(json.windowDays).toBe(30);
    const writer = json.agents!.find((a) => a.catalogId === "atlas-task-writer")!;
    expect(writer).toMatchObject({ runs: 2, succeeded: 1, failed: 1, inputTokens: 20, outputTokens: 10, costUsd: 0.02, memoryItems: 0 });
    expect(json.agents!.find((a) => a.catalogId === "dataset-census")).toMatchObject({ runs: 1, succeeded: 1 });
    expect(JSON.stringify(json)).not.toContain("secret summary");
  });

  it("counts memory items and feedback once the memory migration is applied", async () => {
    await pg.exec(MEMORY);
    await db.query("INSERT INTO atlas.schema_migrations (version, name) VALUES (3, 'agent_memory')");
    await run("task-writer", "succeeded", null, "run-key-0004");
    await db.query("INSERT INTO atlas.memory_items (category, title, content, area, agent_id, source_kind, source_ref, origin, created_by, updated_by) VALUES ('operational', 'Lesson', 'Do X first', 'projects', 'task-writer', 'run', 'run-1', 'agent', 'task-writer', 'task-writer')");
    await db.query("INSERT INTO atlas.memory_items (category, kind, title, content, area, agent_id, source_kind, source_ref, origin, created_by, updated_by, verification, verified_by, verified_at) VALUES ('operational', 'procedure', 'Method', 'Check Y', 'projects', 'task-writer', 'run', 'run-2', 'owner', 'owner', 'owner', 'verified', 'owner', now())");
    const { json } = await get(REPORTS);
    const r = json.agents!.find((a) => a.catalogId === "atlas-task-writer");
    expect(r).toMatchObject({ runs: 1, memoryItems: 2, memoryVerified: 1, memoryToCheck: 1, memoryProcedures: 1, memoryLessons: 0 });
    expect(Number.isFinite(Date.parse(String(r!.memoryUpdatedAt)))).toBe(true);
  });

  it("leaves work counts unknown until the mission tables exist, then counts tasks, deliverables, goals and pending approvals", async () => {
    let { json } = await get(REPORTS);
    expect((json as { workRecorded?: boolean }).workRecorded).toBe(false);
    await pg.exec(MEMORY);
    await pg.exec(MISSIONS);
    const [goal] = await db.query<{ id: string }>("INSERT INTO atlas.goals (title, area, origin, created_by, updated_by) VALUES ('Grow the site', 'career', 'owner', 'owner', 'owner') RETURNING id");
    const [m] = await db.query<{ id: string }>("INSERT INTO atlas.missions (title, objective, sponsor, budget_usd, goal_id, correlation_id, created_by) VALUES ('Site refresh', 'Refresh the portfolio site copy', 'owner', 1, $1, 'corr-site-0001', 'owner') RETURNING id", [goal.id]);
    const task = (key: string, state: string) => db.query<{ id: string }>("INSERT INTO atlas.mission_tasks (mission_id, plan_key, title, kind, department, work, agent_id, state) VALUES ($1, $2, 'Draft copy', 'work', 'product_growth', 'copy', 'site-builder', $3) RETURNING id", [m.id, key, state]);
    const [done] = await task("draft", "completed");
    await task("review", "blocked");
    await db.query("INSERT INTO atlas.mission_tasks (mission_id, plan_key, title, kind, department, work, agent_id) VALUES ($1, 'gate', 'Approve', 'approval_gate', 'command_center', 'approve', 'owner')", [m.id]);
    await db.query("INSERT INTO atlas.mission_deliverables (mission_id, task_id, deliverable_key, version, title, format, verified, created_by) VALUES ($1, $2, 'copy', 1, 'Copy', 'md', true, 'site-builder')", [m.id, done.id]);
    await db.query("INSERT INTO atlas.mission_deliverables (mission_id, task_id, deliverable_key, version, title, format, dry_run, created_by) VALUES ($1, $2, 'copy-dry', 1, 'Copy', 'md', true, 'site-builder')", [m.id, done.id]);
    await db.query("INSERT INTO atlas.agent_runs (agent_id, idempotency_key, status, goal_id) VALUES ('site-builder', 'run-key-0009', 'succeeded', $1)", [goal.id]);
    const [r] = await db.query<{ id: string }>("SELECT id FROM atlas.agent_runs WHERE idempotency_key = 'run-key-0009'");
    await db.query("INSERT INTO atlas.approvals (kind, proposed_action, area, requested_by, run_id) VALUES ('other', 'Publish copy', 'career', 'site-builder', $1)", [r.id]);
    ({ json } = await get(REPORTS));
    expect((json as { workRecorded?: boolean }).workRecorded).toBe(true);
    expect(json.agents!.find((a) => a.catalogId === "owner")).toBeUndefined();
    expect(json.agents!.find((a) => a.catalogId === "site-builder")).toMatchObject({ tasksAssigned: 2, tasksCompleted: 1, tasksBlocked: 1, tasksFailed: 0, goalTasks: 2, deliverables: 1, deliverablesVerified: 1, goalRuns: 1, approvalsPending: 1 });
    // Deliverables by identifier only: mission code, key, goal area. Never a title or the goal's wording.
    const listed = json.agents!.find((a) => a.catalogId === "site-builder")!.recentDeliverables as Record<string, unknown>[];
    expect(listed).toEqual([expect.objectContaining({ mission: "ATLAS-001", key: "copy", version: 1, format: "md", verified: true, goalArea: "career", goalPriority: "medium" })]);
    expect(JSON.stringify(json)).not.toMatch(/Grow the site|Site refresh|Copy"/);
  });

  it("reports verified sales from the Stripe ledger: unknown without the table, counted with it, never buyer details", async () => {
    let { json } = await get(REPORTS);
    expect((json as { commerce?: unknown }).commerce).toBeNull();
    await pg.exec(PAYMENTS);
    ({ json } = await get(REPORTS));
    expect((json as { commerce?: unknown }).commerce).toMatchObject({ ledger: true, rowsEver: 0, liveOrders: 0, netCents: 0, lastPaidOn: null });
    const pay = (ref: string, live: boolean, gross: number, refund: number) =>
      db.query("INSERT INTO atlas.commerce_payments (provider, order_ref, paid_on, currency, gross_cents, refund_cents, livemode, verified_by, verified_at) VALUES ('stripe', $1, current_date, 'usd', $2, $3, $4, 'stripe-sales-feed', now())", [ref, gross, refund, live]);
    await pay("cs_live_a1", true, 5000, 0);
    await pay("cs_live_a2", true, 700, 700);
    await pay("cs_test_a3", false, 9900, 0);
    ({ json } = await get(REPORTS));
    expect((json as { commerce?: unknown }).commerce).toMatchObject({ rowsEver: 3, liveOrders: 1, netCents: 5000, currencies: ["usd"] });
    expect(JSON.stringify(json)).not.toMatch(/cs_live|cs_test/);
  });

  it("works with the live server's client, which returns arrays as text (postgres.js with fetch_types off)", async () => {
    await pg.exec(PAYMENTS);
    await db.query("INSERT INTO atlas.commerce_payments (provider, order_ref, paid_on, currency, gross_cents, refund_cents, livemode, verified_by, verified_at) VALUES ('stripe', 'cs_live_b1', current_date, 'usd', 1200, 0, true, 'stripe-sales-feed', now())");
    const asText = (v: unknown) => (Array.isArray(v) ? `{${v.join(",")}}` : typeof v === "bigint" ? String(v) : v);
    const textRows = async <T,>(t: string, p: unknown[] = []) =>
      (await db.query<Record<string, unknown>>(t, p)).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, asText(v)]))) as T[];
    const live: Db = { query: textRows, tx: (fn) => fn(live) };
    const req = new Request("https://atlas.test/api/hooks/data/reports/agents", { headers: { authorization: `Bearer ${REPORTS}` } });
    const res = await forAgent(req, ENV, "reports/agents", { db: live, sink: () => {} });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { commerce?: unknown }).commerce).toMatchObject({ rowsEver: 1, liveOrders: 1, netCents: 1200, currencies: ["usd"] });
  });

  it("refuses agent keys without agent reports, and lets Khaneil read it", async () => {
    expect((await get(WRITER)).status).toBe(403);
    expect((await get(null)).status).toBe(200);
  });
});
