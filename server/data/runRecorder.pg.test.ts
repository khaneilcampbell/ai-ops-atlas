import { readdirSync, readFileSync } from "node:fs";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { forAgent, type DataEnv } from "./api";
import { withDb } from "./db";
import { ledgerRows } from "../runLedger";

// POST runs/mirror against a real PostgreSQL through the same postgres.js client and settings the
// site uses (server/data/db.ts withDb: fetch_types off, prepared statements, JSON as text).
//
// Why this exists: from Dec 7 to Dec 10 every mirror call that carried a run for a goal-linked play
// was refused with HTTP 400 "A value has the wrong format." The goal lookup passed a JS array, which
// postgres.js can't encode with fetch_types off, and Postgres refused it as a malformed array literal
// (22P02). The PGlite unit tests accept JS arrays, so they stayed green while production failed
// (docs/operations/incidents/2026-12-07-run-recorder.md).
//
// Runs only where ATLAS_TEST_PG_ADMIN_URL (not ATLAS_TEST_DATABASE_URL, which switches older tests to an
// external database they expect to own) points at a Postgres the test may create databases on
// (CI's postgres:17 service, or a local server). Each run makes its own throwaway database.
const ADMIN_URL = process.env.ATLAS_TEST_PG_ADMIN_URL?.trim() ?? "";
const KEY = "s".repeat(40);
const DIR = new URL("../../db/migrations/", import.meta.url);
const MIGRATIONS = readdirSync(DIR)
  .map((f) => ({ f, m: /^(\d{4})_(.+)\.sql$/.exec(f) }))
  .filter((x): x is { f: string; m: RegExpExecArray } => !!x.m && !x.f.endsWith(".down.sql"))
  .map(({ f, m }) => ({ version: Number(m[1]), name: m[2], sql: readFileSync(new URL(f, DIR), "utf8") }))
  .sort((a, b) => a.version - b.version);

// The exact runs the n8n Self-Reports workflow sent in execution 2886 (Dec 10, 1:00 PM New York),
// which Atlas refused. Four of the five catalog entries belong to plays that serve goal LS-003.
const REFUSED_BATCH = [
  { catalogId: "commerce-loop", source: "n8n", externalId: "2862", workflowId: "Pu57gD8f9Dz9gIbq", status: "succeeded", startedAt: "2026-12-10T15:00:00.608Z", finishedAt: "2026-12-10T15:00:02.539Z" },
  { catalogId: "commerce-loop", source: "n8n", externalId: "2421", workflowId: "Pu57gD8f9Dz9gIbq", status: "succeeded", startedAt: "2026-12-07T15:00:00.518Z", finishedAt: "2026-12-07T15:00:02.488Z" },
  { catalogId: "sales-sync", source: "n8n", externalId: "2407", workflowId: "ORa0g93GhM4CdKTu", status: "succeeded", startedAt: "2026-12-07T14:00:00.785Z", finishedAt: "2026-12-07T14:00:03.427Z" },
  { catalogId: "shopify-publisher", source: "n8n", externalId: "564", workflowId: "nbjCeZ80noaGMzXr", status: "running", startedAt: "2026-11-11T16:18:59.289Z", finishedAt: null },
  { catalogId: "commerce-tests", source: "github", externalId: "42991887385", workflowId: "khaneilcampbell/multi-agent-commerce-pipeline/tests.yml", status: "succeeded", startedAt: "2026-11-11T09:03:00Z", finishedAt: "2026-11-11T09:03:49Z" },
];
const LS003 = "37a83673-1023-43fe-9f7a-24b6ccf24425";

describe.skipIf(!ADMIN_URL)("runs/mirror on real PostgreSQL (postgres.js, site settings)", () => {
  const dbName = `atlas_test_${process.pid}_${Date.now()}`;
  let admin: ReturnType<typeof postgres>;
  let sql: ReturnType<typeof postgres>;
  let env: DataEnv;

  beforeAll(async () => {
    admin = postgres(ADMIN_URL, { max: 1, onnotice: () => {} });
    await admin.unsafe(`CREATE DATABASE ${dbName}`);
    const url = new URL(ADMIN_URL);
    url.pathname = `/${dbName}`;
    sql = postgres(url.toString(), { max: 1, onnotice: () => {} });
    // Supabase has these roles; a plain Postgres doesn't. Grants in the migrations name them.
    await sql.unsafe(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role; END IF;
    END $$`);
    for (const m of MIGRATIONS) {
      await sql.unsafe(m.sql);
      await sql`INSERT INTO atlas.schema_migrations (version, name) VALUES (${m.version}, ${m.name}) ON CONFLICT DO NOTHING`;
    }
    await sql`INSERT INTO atlas.goals (id, title, area, origin, created_by, updated_by, code, level, domain)
              VALUES (${LS003}, 'Business goal', 'business', 'owner', 'test', 'test', 'LS-003', 'annual', 'business')`;
    env = { ATLAS_SELF_REPORTS_KEY: KEY, ATLAS_DATABASE_URL: url.toString() };
  }, 60_000);

  afterAll(async () => {
    await sql?.end({ timeout: 1 });
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await admin?.end({ timeout: 1 });
  });

  // No deps.db: the route opens its own client exactly as production does.
  const mirror = async (runs: unknown[]) => {
    const req = new Request("https://atlas.test/api/hooks/data/runs/mirror", { method: "POST", body: JSON.stringify({ runs }), headers: { authorization: `Bearer ${KEY}` } });
    const res = await forAgent(req, env, "runs/mirror", { sink: () => {} });
    return { status: res.status, json: (await res.json()) as Record<string, unknown> };
  };

  it("records the batch production refused, with goal attribution", async () => {
    const { status, json } = await mirror(REFUSED_BATCH);
    expect(json.message).toBeUndefined();
    expect(status).toBe(200);
    expect(json).toMatchObject({ result: "mirrored", recorded: 5, updated: 0, refused: [] });
    const rows = await sql<{ agent_id: string; external_run_id: string; input_ref: string | null; goal_id: string | null }[]>`
      SELECT agent_id, external_run_id, input_ref, goal_id::text FROM atlas.agent_runs ORDER BY external_run_id`;
    expect(rows).toHaveLength(5);
    expect(rows.find((r) => r.external_run_id === "2862")).toMatchObject({ agent_id: "commerce-loop", input_ref: "play:commerce-operations-manager/listing-draft", goal_id: LS003 });
    expect(rows.find((r) => r.external_run_id === "564")).toMatchObject({ agent_id: "shopify-publisher", goal_id: null });
  });

  it("backfills safely: sending the same runs again adds nothing", async () => {
    const before = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM atlas.agent_runs`;
    const again = await mirror(REFUSED_BATCH);
    expect(again.status).toBe(200);
    expect(again.json).toMatchObject({ recorded: 0, refused: [] });
    const after = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM atlas.agent_runs`;
    expect(after[0].n).toBe(before[0].n);
  });

  it("moves a running run to finished once, and never back", async () => {
    const done = { ...REFUSED_BATCH[3], status: "succeeded", finishedAt: "2026-11-11T16:20:00Z" };
    expect((await mirror([done])).json).toMatchObject({ updated: 1 });
    expect((await mirror([REFUSED_BATCH[3]])).json).toMatchObject({ updated: 0, unchanged: 1 });
    const [row] = await sql<{ status: string }[]>`SELECT status FROM atlas.agent_runs WHERE external_run_id = '564'`;
    expect(row.status).toBe("succeeded");
  });

  it("queues a handoff task at most once for a fresh run of a play that hands work on", async () => {
    const fresh = { catalogId: "commerce-loop", source: "n8n", externalId: "9001", workflowId: "Pu57gD8f9Dz9gIbq", status: "succeeded", startedAt: new Date(Date.now() - 120_000).toISOString(), finishedAt: new Date(Date.now() - 60_000).toISOString() };
    const first = await mirror([fresh]);
    expect(first.status).toBe(200);
    const second = await mirror([{ ...fresh, externalId: "9002" }]);
    expect(second.status).toBe(200);
    const open = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM atlas.tasks WHERE dedupe_key LIKE 'handoff:%' AND status = 'queued'`;
    expect(open[0].n).toBe(Number(first.json.handoffsQueued));
  });

  it("gives the run ledger check the recorded runs and the workflows Self-Reports covers (server/runLedger.ts)", async () => {
    // 27 hours after run 2862 started, so it sits in the settled window.
    const now = Date.parse("2026-12-11T18:00:00Z");
    const r = await withDb(env, (db) => ledgerRows(db, now));
    expect(r.recorded).toContain("Pu57gD8f9Dz9gIbq:2862");
    expect(r.covered.sort()).toEqual(["ORa0g93GhM4CdKTu", "Pu57gD8f9Dz9gIbq"]);
  });
});
