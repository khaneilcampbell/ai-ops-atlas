import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../data/db";
import { baselineRecords, evolveBaselineReport } from "./baseline";
import { EVOLVE_BASELINE_METHOD } from "../../src/evolve/baseline";

// The baseline's queries against a real PostgreSQL (PGlite running every migration). Every row is a
// CONTROLLED FIXTURE (practice data), never production evidence.

const dir = new URL("../../db/migrations/", import.meta.url);
const MIGRATIONS = readdirSync(dir).filter((f) => /^\d{4}_.*\.sql$/.test(f) && !f.endsWith(".down.sql")).sort();
const ANDRE = "benjaire-ops-monitor";
let pg: PGlite;
let db: Db;
const queries: string[] = [];

beforeAll(async () => {
  pg = new PGlite();
  for (const f of MIGRATIONS) await pg.exec(readFileSync(new URL(f, dir), "utf8"));
  db = {
    query: async <T>(text: string, params: unknown[] = []) => (queries.push(text), (await pg.query<T>(text, params)).rows),
    tx: async (fn) => fn(db),
  };
});
afterAll(async () => {
  await pg.close();
});

describe("evolve baseline route (controlled fixtures)", () => {
  it("reads production record shapes in eight queries and changes nothing", async () => {
    const [{ id: goalId }] = await pg.query<{ id: string }>(
      `INSERT INTO atlas.goals (code, title, area, status, origin, created_by, updated_by, target_value, metric_unit) VALUES ('LS-099', 'Practice goal', 'business', 'active', 'owner', 'test', 'test', 3, 'count') RETURNING id`,
    ).then((r) => r.rows);
    await pg.query(`INSERT INTO atlas.goal_measurements (goal_id, value, unit, measured_at, source, origin, created_by, owner_verified_at) VALUES ($1, 3, 'count', now(), 'test', 'owner', 'test', now())`, [goalId]);
    const [{ id: missionId }] = await pg.query<{ id: string }>(
      `INSERT INTO atlas.missions (title, objective, sponsor, mode, budget_usd, correlation_id, created_by, state, goal_id, completed_at)
       VALUES ('Practice mission', 'Practice objective for tests', 'owner', 'live', 3, 'corr-evolve-1', 'test', 'COMPLETED', $1, now()) RETURNING id`,
      [goalId],
    ).then((r) => r.rows);
    const [{ id: taskId }] = await pg.query<{ id: string }>(
      `INSERT INTO atlas.mission_tasks (mission_id, plan_key, title, kind, department, work, agent_id, deliverables, acceptance, state, cost_usd, work_class, accountable_manager)
       VALUES ($1, 'work-step', 'Work', 'work', 'business_operations', 'business.profitability', $2, '["deliv"]', '["ok"]', 'completed', 0.4, 'strategic', 'commerce-operations-manager') RETURNING id`,
      [missionId, ANDRE],
    ).then((r) => r.rows);
    await pg.query(
      `INSERT INTO atlas.mission_deliverables (mission_id, task_id, deliverable_key, version, title, format, summary, evidence, verified, verification, dry_run, created_by, kind, content_sha256)
       VALUES ($1, $2, 'deliv', 1, 'D', 'md', 'Practice', '[]', true, '{}', false, $3, 'report', $4)`,
      [missionId, taskId, ANDRE, "c".repeat(64)],
    );
    await pg.query(`INSERT INTO atlas.mission_events (mission_id, kind, actor, detail) VALUES ($1, 'mission.owner.accepted', 'Khaneil', 'ok')`, [missionId]);
    await pg.query(`INSERT INTO atlas.academy_assessments (agent_id, competency_id, competency_version, scenario_id, level, mode, answer, checks, score, pass, grader, idempotency_key, created_at, owner_verdict, verdict_at)
      VALUES ($1, 'c', '1.0.0', 's', 1, 'baseline', '{}', '[]', 0.2, false, 'rules', 'evolve-a1', now() - interval '1 day', NULL, NULL),
             ($1, 'c', '1.0.0', 's', 1, 'baseline', '{}', '[]', 0.9, true, 'rules', 'evolve-a2', now(), NULL, NULL),
             ($1, 'c2', '1.0.0', 's', 1, 'baseline', '{}', '[]', 1, true, 'rules', 'evolve-rejected', now(), 'reject', now())`, [ANDRE]);

    queries.length = 0;
    const b = await evolveBaselineReport(db);
    expect(queries).toHaveLength(8);
    expect(queries.every((q) => /^\s*SELECT/i.test(q))).toBe(true);
    expect(b.method).toBe(EVOLVE_BASELINE_METHOD);
    expect(b.missions).toMatchObject({ completed: 1, verified: 1 });
    expect(b.objectives).toMatchObject({ liveMissionsLinked: 1, goalsWithTarget: 1, goalsMeasured: 1 });
    expect(b.objectives.reached.value).toBe(100);
    expect(b.cost.perVerifiedDeliverable.value).toBe(0.4);
    // Latest independent attempt only: the retake counts, the one Khaneil rejected does not.
    expect(b.competency.averageScore).toMatchObject({ value: 90, sample: 1 });
    expect(b.ownerActionsPerMission.value).toBe(1);
    const rec = await baselineRecords(db);
    expect(rec.missions[0].createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});
