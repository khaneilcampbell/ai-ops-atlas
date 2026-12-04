import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { goalRefusal, missionRequestFromGoal, type GoalForMission } from "../../src/missions/goalPlan";
import { rosterFromFiles } from "../executive/roster";
import type { Db } from "../data/db";
import { forOwner } from "./api";

// Slice 8: goal-driven operations. A goal becomes a dry-run mission, waiting for approval, through the deterministic
// planner; no model is called (no suggest seam is passed, and the route never asks for one).
const MIG = (f: string) => readFileSync(new URL(`../../db/migrations/${f}`, import.meta.url), "utf8");
const catalogDir = new URL("../../catalog/", import.meta.url).pathname;
const ROSTER = rosterFromFiles(Object.fromEntries(readdirSync(catalogDir).filter((f) => f.endsWith(".yaml")).map((f) => [f, readFileSync(join(catalogDir, f), "utf8")])));
let pg: PGlite;
let db: Db;
const pgliteDb = (p: Pick<PGlite, "query">, top?: PGlite): Db => {
  const self: Db = { query: async <T,>(t: string, params: unknown[] = []) => (await p.query<T>(t, params)).rows, tx: async <T,>(fn: (d: Db) => Promise<T>) => (top ? top.transaction((t) => fn(pgliteDb(t))) : fn(self)) };
  return self;
};
beforeAll(() => {
  pg = new PGlite();
  db = pgliteDb(pg, pg);
});
afterAll(async () => pg.close());
const clock = Date.parse("2026-12-04T12:00:00Z");
beforeEach(async () => {
  await db.query("DROP SCHEMA IF EXISTS atlas CASCADE");
  for (const f of ["0001_atlas_core", "0002_executive", "0003_agent_memory", "0004_engineering", "0005_missions", "0006_departments"]) await pg.exec(MIG(`${f}.sql`));
});
const seams = () => ({ db, roster: async () => ROSTER, stop: async () => null, now: () => clock, suggest: async () => { throw new Error("no model call expected"); } });
const goal = async (extra: { status?: string; origin?: string; confirmed?: boolean; target?: string } = {}) =>
  (
    await db.query<{ id: string }>(
      "INSERT INTO atlas.goals (title, description, area, priority, status, target_date, origin, created_by, updated_by, owner_confirmed_at) VALUES ('Launch the clinic scheduling pilot', 'Get three clinics using the pilot and collect their feedback.', 'business', 'high', $1, $2, $3, 'k', 'k', $4) RETURNING id",
      [extra.status ?? "active", extra.target ?? "2027-01-31", extra.origin ?? "owner", extra.confirmed ? new Date(clock).toISOString() : null],
    )
  )[0].id;
const post = (goalId: unknown) => forOwner(new Request("https://atlas.test/api/missions/from-goal", { method: "POST", body: JSON.stringify({ goalId }), headers: { "cf-access-authenticated-user-email": "k@example.com" } }), {}, "from-goal", seams());

describe("POST missions/from-goal", () => {
  it("plans a dry-run mission linked to the goal, without calling a model", async () => {
    const id = await goal();
    const res = await post(id);
    expect(res.status).toBe(201);
    const { mission } = (await res.json()) as { mission: { id: string; state: string; mode: string; priority: string } };
    expect(mission).toMatchObject({ state: "AWAITING_APPROVAL", mode: "dry_run", priority: "high" });
    const [row] = await db.query<{ goal_id: string; deadline: Date }>("SELECT goal_id, deadline FROM atlas.missions WHERE id = $1", [mission.id]);
    expect(row.goal_id).toBe(id);
    expect((await db.query<{ kind: string }>("SELECT kind FROM atlas.mission_events WHERE mission_id = $1 ORDER BY id", [mission.id])).map((e) => e.kind)).toContain("plan.from_goal");
  });

  it("refuses goals that aren't active, unconfirmed agent goals, past targets and bad ids", async () => {
    expect((await post(await goal({ status: "paused" }))).status).toBe(409);
    expect((await post(await goal({ origin: "agent" }))).status).toBe(409);
    expect((await post(await goal({ origin: "agent", confirmed: true }))).status).toBe(201);
    expect((await post(await goal({ target: "2026-11-01" }))).status).toBe(409);
    expect((await post("nope")).status).toBe(400);
    expect((await post("00000000-0000-4000-8000-000000000000")).status).toBe(404);
  });
});

describe("goalPlan", () => {
  const g: GoalForMission = { id: "0b5d2f0e-8c1e-4a8e-9c55-2c6f1b2a3d4e", title: "Land an AI operations role", description: null, area: "career", priority: "critical", status: "active", targetDate: null, origin: "owner", ownerConfirmed: false };
  it("maps a goal to a personal, dry-run request", () => {
    expect(missionRequestFromGoal(g)).toMatchObject({ objective: "Land an AI operations role", priority: "critical", classification: "personal", mode: "dry_run", goalId: g.id, deadline: undefined });
    expect(goalRefusal(g, clock)).toBeNull();
  });
});
