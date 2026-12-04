import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LIFE_STRATEGY_SEEDS, toGoalRow } from "../../src/strategy/seeds";
import { AGENT_POLICIES } from "./policy";

// Migration 0007 (Life Strategy Center) against a real PostgreSQL in PGlite: the drafts store as
// atlas.goals rows, the checks refuse bad shapes, measurements are append only, and the down
// migration returns atlas.goals to its 0001 shape.

const MIG = (f: string) => readFileSync(new URL(`../../db/migrations/${f}`, import.meta.url), "utf8");
let pg: PGlite;

const insertGoal = async (v: Record<string, unknown>) => {
  const cols = Object.keys(v);
  const rows = await pg.query<{ id: string }>(
    `INSERT INTO atlas.goals (${cols.join(", ")}, origin, created_by, updated_by) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}, 'system', 'test', 'test') RETURNING id`,
    cols.map((c) => v[c]),
  );
  return rows.rows[0].id;
};

beforeAll(async () => {
  pg = new PGlite();
  await pg.exec(MIG("0001_atlas_core.sql"));
  await pg.exec(MIG("0007_life_strategy.sql"));
});
afterAll(async () => pg.close());

describe("migration 0007_life_strategy", () => {
  const ids = new Map<string, string>();

  it("stores every draft as an atlas.goals row, top-down, with parents resolved", async () => {
    for (const s of LIFE_STRATEGY_SEEDS) {
      const id = await insertGoal({ ...toGoalRow(s), parent_id: s.parent ? ids.get(s.parent) : null });
      ids.set(s.code, id);
    }
    const n = await pg.query<{ n: number }>("SELECT count(*)::int AS n FROM atlas.goals WHERE status = 'proposed' AND owner_confirmed_at IS NULL");
    expect(n.rows[0].n).toBe(LIFE_STRATEGY_SEEDS.length);
  });

  it("keeps existing goals working without any new field", async () => {
    await expect(insertGoal({ title: "Old-style goal", area: "projects" })).resolves.toBeTruthy();
  });

  it("refuses a domain filed under the wrong area, a private goal in an agent area, and a health goal outside life", async () => {
    await expect(insertGoal({ title: "x", area: "business", level: "annual", domain: "career" })).rejects.toThrow(/goals_domain_area/);
    await expect(insertGoal({ title: "x", area: "career", level: "annual", domain: "career", sensitivity: "personal" })).rejects.toThrow(/goals_sensitive_area/);
    await expect(insertGoal({ title: "x", area: "finance", level: "annual", domain: "finance", sensitivity: "health" })).rejects.toThrow(/goals_health_is_life/);
  });

  it("refuses a vision with a domain, and a confirmed measured goal with no target", async () => {
    await expect(insertGoal({ title: "x", area: "life", level: "vision", domain: "wellbeing" })).rejects.toThrow(/goals_level_shape/);
    await expect(insertGoal({ title: "x", area: "finance", level: "annual", domain: "finance", status: "active", progress_method: "verified_measurement" })).rejects.toThrow(/goals_measured_needs_target/);
  });

  it("refuses a goal depending on itself and keeps measurements append only", async () => {
    const goal = ids.get("LS-004")!;
    await expect(pg.query("INSERT INTO atlas.goal_dependencies (goal_id, depends_on_id, created_by) VALUES ($1, $1, 'test')", [goal])).rejects.toThrow();
    await pg.query("INSERT INTO atlas.goal_dependencies (goal_id, depends_on_id, created_by) VALUES ($1, $2, 'test')", [goal, ids.get("LS-003")]);
    const m = await pg.query<{ id: string }>("INSERT INTO atlas.goal_measurements (goal_id, value, unit, measured_at, source, origin, created_by) VALUES ($1, 120, 'usd', now(), 'Sales feed', 'agent', 'test') RETURNING id", [goal]);
    const id = m.rows[0].id;
    await expect(pg.query("UPDATE atlas.goal_measurements SET value = 900 WHERE id = $1", [id])).rejects.toThrow(/append only/);
    await expect(pg.query("UPDATE atlas.goal_measurements SET owner_verified_at = now() WHERE id = $1", [id])).resolves.toBeTruthy();
    await expect(pg.query("INSERT INTO atlas.goal_measurements (goal_id, value, unit, measured_at, source, origin, created_by, evidence_url) VALUES ($1, 1, 'usd', now(), 's', 'owner', 'test', 'http://insecure')", [goal])).rejects.toThrow();
  });

  it("won't delete a goal that still has children", async () => {
    await expect(pg.query("DELETE FROM atlas.goals WHERE id = $1", [ids.get("LSV-001")])).rejects.toThrow();
  });

  it("undoes cleanly, keeping goal rows", async () => {
    await pg.exec(MIG("0007_life_strategy.down.sql"));
    const cols = await pg.query<{ column_name: string }>("SELECT column_name FROM information_schema.columns WHERE table_schema = 'atlas' AND table_name = 'goals' ORDER BY ordinal_position");
    expect(cols.rows.map((r) => r.column_name)).toEqual(["id", "title", "description", "area", "priority", "status", "target_date", "origin", "created_by", "updated_by", "owner_confirmed_at", "version", "created_at", "updated_at"]);
    const left = await pg.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'atlas' AND table_name IN ('goal_dependencies', 'goal_measurements')");
    expect(left.rows).toEqual([]);
    const n = await pg.query<{ n: number }>("SELECT count(*)::int AS n FROM atlas.goals");
    expect(n.rows[0].n).toBe(LIFE_STRATEGY_SEEDS.length + 1);
    // And it applies again on top.
    await pg.exec(MIG("0007_life_strategy.sql"));
  });
});

describe("agent keys and private life records", () => {
  // Before any key gets life or finance, the data API must filter goals by sensitivity (Phase 3).
  it("no agent key is scoped to the life or finance areas, where personal and health goals live", () => {
    for (const [id, p] of Object.entries(AGENT_POLICIES)) {
      expect(p.areas, id).not.toContain("life");
      expect(p.areas, id).not.toContain("finance");
    }
  });
});
