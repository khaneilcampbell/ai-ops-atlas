import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { forAgent, forOwner, type DataEnv } from "./api";
import type { Db } from "./db";

// Outcome checks against a real PostgreSQL in PGlite: runs, tasks and deliverables never make an
// outcome; only Khaneil's verified count does; the same evidence writes one row; rows can't change;
// the task-writer key can't read or run checks; Priya's key can.

const MIG = (f: string) => readFileSync(new URL(`../../db/migrations/${f}`, import.meta.url), "utf8");
const PRIYA = "p".repeat(40);
const TASKS = "t".repeat(40);
const ENV: DataEnv = { ATLAS_DATA_KEYS: `outcome-evaluator:${PRIYA},task-writer:${TASKS}` };
const BASE = "https://atlas.test";
const AT = "2026-12-03T12:00:00.000Z"; // inside the week of Nov 30 - Dec 7 (New York Mondays)
let pg: PGlite;
let db: Db;

function pgliteDb(p: Pick<PGlite, "query">, top?: PGlite): Db {
  const self: Db = {
    query: async <T,>(text: string, params: unknown[] = []) => (await p.query<T>(text, params)).rows,
    tx: async <T,>(fn: (d: Db) => Promise<T>) => (top ? top.transaction((t) => fn(pgliteDb(t))) : fn(self)),
  };
  return self;
}

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let n = 0;
async function call(who: "owner" | "priya" | "tasks", method: string, path: string, body?: unknown): Promise<{ status: number; json: J }> {
  const headers: Record<string, string> = { "content-type": "application/json", "idempotency-key": `outcome-test-${++n}` };
  if (who === "owner") headers["cf-access-authenticated-user-email"] = "khaneil@example.com";
  else headers.authorization = `Bearer ${who === "priya" ? PRIYA : TASKS}`;
  const req = new Request(`${BASE}/api/${who === "owner" ? "data" : "hooks/data"}/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const res = await (who === "owner" ? forOwner : forAgent)(req, ENV, path, { db, sink: () => {} });
  return { status: res.status, json: (await res.json()) as J };
}

beforeAll(async () => {
  pg = new PGlite();
  for (const f of ["0001_atlas_core.sql", "0003_agent_memory.sql", "0005_missions.sql", "0007_life_strategy.sql"]) await pg.exec(MIG(f));
  db = pgliteDb(pg, pg);
  expect((await call("owner", "GET", "outcomes")).status).toBe(503);
  await pg.exec(MIG("0012_outcome_evaluations.sql"));
});
afterAll(async () => pg.close());

const evaluate = (who: "owner" | "priya" | "tasks" = "owner") => call(who, "POST", "outcomes/evaluate", { mission: "ascend-applications", at: AT });

describe("outcome checks", () => {
  it("say unverified while LS-001 isn't in Compass, and refuse other keys", async () => {
    expect((await evaluate("tasks")).status).toBe(403);
    expect((await call("tasks", "GET", "outcomes")).status).toBe(403);
    const r = await evaluate("priya");
    expect(r.status).toBe(200);
    expect(r.json.evaluations[0]).toMatchObject({ missionKey: "ascend-applications", outcome: "unverified", actual: null, confidence: "none", evaluator: "atlas-health-monitor", fresh: true });
    expect(r.json.evaluations[0].nextAction).toMatch(/Add LS-001/);
  });

  it("count runs as activity, never as an outcome", async () => {
    await call("owner", "POST", "strategy/LS-001/confirm", { targetDate: "2027-02-28" });
    for (let i = 0; i < 5; i++)
      await db.query("INSERT INTO atlas.agent_runs (agent_id, idempotency_key, status, started_at, cost_usd) VALUES ($3, $1, 'succeeded', $2, 0.01)", [`run-key-${i}-abcdef`, "2026-12-02T10:00:00Z", i % 2 ? "career-execution" : "career-studio-lead"]);
    await db.query("INSERT INTO atlas.agent_runs (agent_id, idempotency_key, status, started_at) VALUES ('soc-detection-lead', 'run-other-agent-1', 'succeeded', '2026-12-02T10:00:00Z')");
    const e = (await evaluate()).json.evaluations[0];
    expect(e.outcome).toBe("unverified");
    expect(e.highest).toBe("executed");
    expect(e.resources).toMatchObject({ runs: 5, costUsd: 0.05, activityWithoutOutcome: true });
    expect(e.feedback[0]).toMatchObject({ to: "agent-operations-lead", signal: "needs_owner" });
  });

  it("call the week achieved from Khaneil's verified count", async () => {
    expect((await call("owner", "POST", "strategy/LS-001/measurements", { value: 2, measuredAt: "2026-12-01T15:00:00Z", source: "Applications sent, Mon-Tue" })).status).toBe(201);
    expect((await call("owner", "POST", "strategy/LS-001/measurements", { value: 1, measuredAt: "2026-12-03T11:00:00Z", source: "Applications sent, Wed" })).status).toBe(201);
    const e = (await evaluate()).json.evaluations[0];
    expect(e).toMatchObject({ outcome: "achieved", actual: 3, highest: "goal_advanced" });
    expect(e.feedback.map((f: J) => f.signal)).toEqual(["keep", "keep"]);
  });

  it("write one row per distinct evidence, and never change a row", async () => {
    const before = await db.query<{ c: number }>("SELECT count(*)::int AS c FROM atlas.outcome_evaluations");
    const again = (await evaluate("priya")).json.evaluations[0];
    expect(again.fresh).toBe(false);
    expect((await db.query<{ c: number }>("SELECT count(*)::int AS c FROM atlas.outcome_evaluations"))[0].c).toBe(before[0].c);
    await expect(db.query("UPDATE atlas.outcome_evaluations SET outcome = 'short'")).rejects.toThrow(/append-only/);
    await expect(db.query("DELETE FROM atlas.outcome_evaluations")).rejects.toThrow(/append-only/);
  });

  it("refuse an achieved row without a verified figure at the target", async () => {
    const [row] = await db.query<Record<string, unknown>>("SELECT * FROM atlas.outcome_evaluations ORDER BY created_at DESC LIMIT 1");
    await expect(
      db.query(
        `INSERT INTO atlas.outcome_evaluations (mission_key, goal_code, window_start, window_end, outcome, target, actual, confidence, levels, evidence, resources, next_action, feedback, evaluator, rules_version, idempotency_key, correlation_id, created_by)
         VALUES ('ascend-applications', 'LS-001', $1, $2, 'achieved', 3, 1, 'high', $3::jsonb, '{}'::jsonb, '{}'::jsonb, 'x', '[]'::jsonb, 'atlas-health-monitor', 1, 'forged-key-123', 'forged-123', 'test')`,
        [row.window_start, row.window_end, JSON.stringify(row.levels)],
      ),
    ).rejects.toThrow();
  });

  it("refuse bad input", async () => {
    expect((await call("owner", "POST", "outcomes/evaluate", { mission: "nope" })).status).toBe(404);
    expect((await call("owner", "POST", "outcomes/evaluate", { at: "2999-01-01" })).status).toBe(400);
    expect((await call("owner", "POST", "outcomes/evaluate", { at: "yesterday" })).status).toBe(400);
    expect((await call("priya", "POST", "outcomes/evaluate", {})).status).toBe(200);
  });

  it("read back the latest check per week with its history", async () => {
    const r = await call("priya", "GET", "outcomes");
    expect(r.status).toBe(200);
    const m = r.json.missions[0];
    expect(m.mission.key).toBe("ascend-applications");
    expect(m.history.find((h: J) => h.windowEnd === "2026-12-07T05:00:00.000Z")).toMatchObject({ outcome: "achieved", actual: 3 });
    expect(new Set(m.history.map((h: J) => h.windowEnd)).size).toBe(m.history.length);
  });

  it("count a mission deliverable as verified only when someone other than its maker checked it", async () => {
    const [{ id: goalId }] = await db.query<{ id: string }>("SELECT id FROM atlas.goals WHERE code = 'LS-001'");
    const [{ id: mid }] = await db.query<{ id: string }>(
      `INSERT INTO atlas.missions (title, objective, sponsor, budget_usd, correlation_id, created_by, goal_id, mode, state)
       VALUES ('Applications research', 'Research where to send applications this week', 'Khaneil', 2, 'corr-outcome-test-1', 'test', $1, 'live', 'RUNNING') RETURNING id`,
      [goalId],
    );
    const [{ id: tid }] = await db.query<{ id: string }>(
      "INSERT INTO atlas.mission_tasks (mission_id, plan_key, title, kind, department, work, agent_id, state) VALUES ($1, 'job-research', 'Job research', 'work', 'business_operations', 'research.market', 'career-studio-lead', 'completed') RETURNING id",
      [mid],
    );
    // The engine's own check passed the maker's report: that alone is not an independent check.
    await db.query(
      "INSERT INTO atlas.mission_deliverables (mission_id, task_id, deliverable_key, version, title, format, verified, created_by, created_at) VALUES ($1, $2, 'job-shortlist', 1, 'Job shortlist', 'md', true, 'career-studio-lead', $3)",
      [mid, tid, AT],
    );
    const level = async () => ((await evaluate()).json.evaluations[0].levels as J[]).find((l) => l.level === "deliverable_verified")!.status;
    expect(await level()).toBe("unverified");
    // A review by the same agent still doesn't count.
    await db.query("INSERT INTO atlas.mission_tasks (mission_id, plan_key, title, kind, department, work, agent_id, state, reviews, outcome) VALUES ($1, 'self-review', 'Review', 'review', 'business_operations', 'review.quality', 'career-studio-lead', 'completed', 'job-research', 'passed')", [mid]);
    expect(await level()).toBe("unverified");
    // A passed review by another agent does.
    await db.query("INSERT INTO atlas.mission_tasks (mission_id, plan_key, title, kind, department, work, agent_id, state, reviews, outcome) VALUES ($1, 'review', 'Review', 'review', 'business_operations', 'review.quality', 'atlas-release-manager', 'completed', 'job-research', 'passed')", [mid]);
    expect(await level()).toBe("proven");
  });
});
