import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readAdvisorDb } from "../contextBridge";
import type { LiveFacts, SourceRef } from "../../src/contextBridge/types";

// The bridge's database role (docs/context-bridge/proposed-migration-advisor.sql) against every
// migration in db/migrations: the views must compile on the real schema, the role must read only
// those views, and nothing it can reach may write.
const DIR = new URL("../../db/migrations/", import.meta.url);
const PROPOSED = new URL("../../docs/context-bridge/proposed-migration-advisor.sql", import.meta.url);
const DOWN = new URL("../../docs/context-bridge/proposed-migration-advisor.down.sql", import.meta.url);
let pg: PGlite;

beforeAll(async () => {
  pg = new PGlite();
  for (const role of ["anon", "authenticated", "service_role", "atlas_app", "atlas_backup"]) await pg.exec(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN CREATE ROLE ${role}; END IF; END $$;`);
  for (const f of readdirSync(DIR).filter((f) => /^\d{4}_.*\.sql$/.test(f) && !f.endsWith(".down.sql")).sort()) await pg.exec(readFileSync(new URL(f, DIR), "utf8"));
  await pg.exec(readFileSync(PROPOSED, "utf8"));
}, 60_000);
afterAll(async () => pg?.close());

const asAdvisor = async (sql: string) => {
  await pg.exec("SET ROLE atlas_advisor");
  try {
    return await pg.query(sql);
  } finally {
    await pg.exec("RESET ROLE");
  }
};

const VIEWS = ["advisor_goals", "advisor_memory", "advisor_missions", "advisor_mission_tasks", "advisor_mission_events", "advisor_mission_deliverables", "advisor_approvals", "advisor_decisions", "advisor_payment_totals", "advisor_agent_run_days", "advisor_academy", "department_performance"];

describe("atlas_advisor read-only role", () => {
  it("compiles on the current migrations and can read every advisor view", async () => {
    for (const v of VIEWS) await expect(asAdvisor(`SELECT * FROM atlas.${v} LIMIT 1`)).resolves.toBeTruthy();
  });

  it("cannot read the underlying tables or anything outside its views", async () => {
    for (const t of ["missions", "commerce_payments", "approvals", "memory_items", "agent_runs", "documents", "ai_notes", "academy_assessments"]) await expect(asAdvisor(`SELECT 1 FROM atlas.${t} LIMIT 1`)).rejects.toThrow(/permission denied/);
  });

  it("cannot write through its views or create anything", async () => {
    await expect(asAdvisor("UPDATE atlas.advisor_missions SET title = 'x'")).rejects.toThrow(/permission denied/);
    await expect(asAdvisor("DELETE FROM atlas.advisor_approvals")).rejects.toThrow(/permission denied/);
    await expect(asAdvisor("INSERT INTO atlas.advisor_academy (agent_id) VALUES ('x')")).rejects.toThrow();
    await expect(asAdvisor("CREATE TABLE atlas.x (id int)")).rejects.toThrow(/permission denied/);
  });

  it("is read-only by default and time-limited at login", async () => {
    const rows = (await pg.query<{ c: string[] }>("SELECT rolconfig AS c FROM pg_roles WHERE rolname = 'atlas_advisor'")).rows[0].c;
    expect(rows).toEqual(expect.arrayContaining(["default_transaction_read_only=on", "statement_timeout=3s"]));
  });

  it("exposes no buyer reference, payload, answer or free-form context column", async () => {
    const cols = (await pg.query<{ table_name: string; column_name: string }>("SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'atlas' AND table_name LIKE 'advisor_%'")).rows;
    const names = new Set(cols.map((c) => c.column_name));
    for (const banned of ["order_ref", "payment_ref", "payload", "answer", "checks", "context", "input_ref", "result_summary", "nonce_hash", "idempotency_key", "work", "description"]) expect(names.has(banned), banned).toBe(false);
  });

  it("feeds the mission and business tools as the advisor role, with no buyer reference", async () => {
    const [{ id: mid }] = (await pg.query<{ id: string }>(
      "INSERT INTO atlas.missions (title, objective, sponsor, budget_usd, correlation_id, created_by, mode, state) VALUES ('First revenue', 'Get the first five paying customers for Benjaire', 'Khaneil', 3, 'corr-advisor-1', 'test', 'live', 'RUNNING') RETURNING id",
    )).rows;
    await pg.query("INSERT INTO atlas.mission_tasks (mission_id, plan_key, title, kind, department, work, agent_id, state, blocked_reason) VALUES ($1, 'listing', 'Publish listing', 'work', 'business_operations', 'research.market', 'andre', 'blocked', 'Waiting on product photos')", [mid]);
    await pg.query("INSERT INTO atlas.commerce_payments (provider, order_ref, payment_ref, paid_on, currency, gross_cents, livemode, verified_by, verified_at) VALUES ('stripe', 'cs_live_abc', 'pi_secret_ref', '2026-12-16', 'usd', 700, true, 'stripe-sales-feed', '2026-12-16T10:00:00Z'), ('stripe', 'cs_test_abc', 'pi_test_ref', '2026-12-16', 'usd', 700, false, 'stripe-sales-feed', '2026-12-16T10:00:00Z')");
    const live: LiveFacts = {};
    const sources: SourceRef[] = [];
    await pg.exec("SET ROLE atlas_advisor");
    try {
      await readAdvisorDb({ query: async <T,>(q: string, p: unknown[] = []) => (await pg.query<T>(q, p)).rows }, { missions: true, commerce: true, goals: true, memory: true }, live, sources, "2026-12-17T12:00:00Z");
    } finally {
      await pg.exec("RESET ROLE");
    }
    const m = live.missions!.missions.find((x) => x.title === "First revenue")!;
    expect(m.steps).toMatchObject({ total: 1, blocked: 1 });
    expect(m.blockers[0]).toEqual({ step: "Publish listing", agent: "andre", reason: "Waiting on product photos" });
    expect(m.evidence).toBe("no_execution_recorded");
    expect(live.commerce!.live).toMatchObject({ orders: 1, grossCents: 700 });
    expect(live.commerce!.testMode.orders).toBe(1);
    expect(JSON.stringify(live)).not.toMatch(/cs_live_abc|pi_secret_ref|cs_test_abc/);
    expect(sources.map((s) => s.id).sort()).toEqual(["commerce", "goals", "memory", "missions"]);
  });

  it("feeds agent performance and Academy maturity, never the agent's answers", async () => {
    await pg.query("INSERT INTO atlas.agent_runs (agent_id, idempotency_key, status, cost_usd, input_tokens, output_tokens, result_summary, started_at) VALUES ('benjaire-ops-monitor', 'idem-run-0001', 'succeeded', 0.02, 100, 50, 'private summary text', now()), ('benjaire-ops-monitor', 'idem-run-0002', 'failed', 0.01, 10, 0, 'another summary', now())");
    await pg.query("INSERT INTO atlas.academy_assessments (agent_id, competency_id, competency_version, scenario_id, level, mode, answer, checks, score, pass, grader, idempotency_key) VALUES ('benjaire-ops-monitor', 'x-comp', '1.0.0', 'x-scn', 1, 'baseline', '{\"secret\": \"answer text\"}', '[]', 0.9, true, 'rules', 'idem-acad-0001')");
    const live: LiveFacts = {};
    const sources: SourceRef[] = [];
    await pg.exec("SET ROLE atlas_advisor");
    try {
      await readAdvisorDb({ query: async <T,>(q: string, p: unknown[] = []) => (await pg.query<T>(q, p)).rows }, { missions: false, commerce: false, goals: false, memory: false, agents: true, academy: true }, live, sources, new Date().toISOString());
    } finally {
      await pg.exec("RESET ROLE");
    }
    expect(live.agentRuns?.find((r) => r.agentId === "benjaire-ops-monitor")).toMatchObject({ runs: 2, byStatus: { succeeded: 1, failed: 1 }, costUsd: 0.03, tokens: 160 });
    expect(Array.isArray(live.departments)).toBe(true);
    expect(Array.isArray(live.academy)).toBe(true);
    expect(JSON.stringify(live)).not.toMatch(/private summary|answer text/);
  });

  it("rolls back cleanly", async () => {
    await pg.exec(readFileSync(DOWN, "utf8"));
    expect((await pg.query("SELECT 1 FROM pg_roles WHERE rolname = 'atlas_advisor'")).rows).toEqual([]);
  });
});
