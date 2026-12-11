import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CHARTER } from "../../src/strategy/charterFile";
import { PROGRAMS } from "../../src/strategy/programs";
import { LIFE_STRATEGY_SEEDS, toGoalRow } from "../../src/strategy/seeds";

// Migration 0016 (strategic foundation, Khaneil 2026-12-11) against a real PostgreSQL in PGlite:
// goal registry fields, goal version history, programs seeded from src/strategy/programs.ts, the
// optional mission program, private charter wording, and a clean undo.

const MIG = (f: string) => readFileSync(new URL(`../../db/migrations/${f}`, import.meta.url), "utf8");
let pg: PGlite;

beforeAll(async () => {
  pg = new PGlite();
  for (const m of ["0001_atlas_core.sql", "0002_executive.sql", "0003_agent_memory.sql", "0004_engineering.sql", "0005_missions.sql", "0006_departments.sql", "0007_life_strategy.sql", "0014_harden_refuse_change.sql"]) await pg.exec(MIG(m));
  // The goals as production holds them (codes and shape; wording here is the public placeholder).
  for (const s of LIFE_STRATEGY_SEEDS) {
    const row = toGoalRow(s) as Record<string, unknown>;
    const cols = Object.keys(row).filter((c) => c !== "parent_code");
    await pg.query(`INSERT INTO atlas.goals (${cols.join(", ")}, origin, created_by, updated_by) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}, 'system', 'test', 'test')`, cols.map((c) => row[c]));
  }
  await pg.exec(MIG("0016_strategic_foundation.sql"));
});
afterAll(async () => pg.close());

describe("migration 0016_strategic_foundation", () => {
  it("seeds the same programs as src/strategy/programs.ts, on charter pillars", async () => {
    const { rows } = await pg.query<{ code: string; slug: string; name: string; pillar: string; owner_agent_id: string | null; status: string; coordinator_agent_id: string }>("SELECT code, slug, name, pillar, owner_agent_id, status, coordinator_agent_id FROM atlas.programs ORDER BY code");
    expect(rows.map((r) => [r.code, r.slug, r.name, r.pillar, r.owner_agent_id, r.status])).toEqual(PROGRAMS.map((p) => [p.code, p.id, p.title, p.pillar, p.owner, p.status]));
    const pillars = new Set(CHARTER?.pillars.map((p) => p.id));
    for (const r of rows) expect(pillars.has(r.pillar), r.pillar).toBe(true);
    expect(new Set(rows.map((r) => r.coordinator_agent_id))).toEqual(new Set(["agent-operations-lead"]));
  });

  it("links each program to the goals programs.ts groups (codes present in the database)", async () => {
    const { rows } = await pg.query<{ code: string; goal: string }>("SELECT p.code, g.code AS goal FROM atlas.program_goals pg JOIN atlas.programs p ON p.id = pg.program_id JOIN atlas.goals g ON g.id = pg.goal_id ORDER BY p.code, pg.position");
    const present = new Set(LIFE_STRATEGY_SEEDS.map((s) => s.code));
    for (const p of PROGRAMS) expect(rows.filter((r) => r.code === p.code).map((r) => r.goal)).toEqual(p.goals.filter((g) => present.has(g)));
  });

  it("keeps a version history of every goal change, append only", async () => {
    const [g] = (await pg.query<{ id: string; version: number }>("SELECT id, version FROM atlas.goals WHERE code = 'LS-001'")).rows;
    expect((await pg.query("SELECT 1 FROM atlas.goal_versions WHERE goal_id = $1 AND version = $2", [g.id, g.version])).rows).toHaveLength(1);
    await pg.query("UPDATE atlas.goals SET rationale = 'why', review_cadence = 'weekly', responsible_department = 'personal-career', updated_by = 'owner' WHERE id = $1", [g.id]);
    const { rows } = await pg.query<{ version: number; changed_by: string; snapshot: { review_cadence: string } }>("SELECT version, changed_by, snapshot FROM atlas.goal_versions WHERE goal_id = $1 ORDER BY version", [g.id]);
    expect(rows.at(-1)).toMatchObject({ version: g.version + 1, changed_by: "owner", snapshot: { review_cadence: "weekly" } });
    await expect(pg.query("UPDATE atlas.goal_versions SET changed_by = 'x' WHERE goal_id = $1", [g.id])).rejects.toThrow(/append-only/);
  });

  it("refuses bad registry values", async () => {
    await expect(pg.query("UPDATE atlas.goals SET review_cadence = 'daily' WHERE code = 'LS-001'")).rejects.toThrow();
    await expect(pg.query("UPDATE atlas.goals SET risks = '{}'::jsonb WHERE code = 'LS-001'")).rejects.toThrow();
    await expect(pg.query("UPDATE atlas.goals SET responsible_department = 'Business Ops!' WHERE code = 'LS-001'")).rejects.toThrow();
    await expect(pg.query("INSERT INTO atlas.programs (code, slug, name, pillar, updated_by) VALUES ('PRG-009', 'x-y', 'X', 'world-peace', 't')")).rejects.toThrow();
  });

  it("lets missions name a program, optionally", async () => {
    const cols = (await pg.query<{ is_nullable: string }>("SELECT is_nullable FROM information_schema.columns WHERE table_schema = 'atlas' AND table_name = 'missions' AND column_name = 'program_id'")).rows;
    expect(cols).toEqual([{ is_nullable: "YES" }]);
  });

  it("keeps charter wording owner-only and append only", async () => {
    await pg.query("INSERT INTO atlas.charter_versions (version, mission, pillar_details) VALUES ('1.0.0', 'private words', '{\"entrepreneurship\": \"details\"}')");
    await expect(pg.query("INSERT INTO atlas.charter_versions (version, mission, approved_by) VALUES ('1.0.1', 'm', 'agent')")).rejects.toThrow();
    await expect(pg.query("INSERT INTO atlas.charter_versions (version, mission) VALUES ('1.0.0', 'again')")).rejects.toThrow();
    await expect(pg.query("UPDATE atlas.charter_versions SET mission = 'changed'")).rejects.toThrow(/append-only/);
    await expect(pg.query("DELETE FROM atlas.charter_versions")).rejects.toThrow(/append-only/);
  });

  it("undoes cleanly", async () => {
    await pg.exec(MIG("0016_strategic_foundation.down.sql"));
    const { rows } = await pg.query<{ t: string }>("SELECT table_name AS t FROM information_schema.tables WHERE table_schema = 'atlas' AND table_name IN ('programs', 'program_goals', 'goal_versions', 'charter_versions')");
    expect(rows).toEqual([]);
    const cols = (await pg.query("SELECT 1 FROM information_schema.columns WHERE table_schema = 'atlas' AND table_name = 'goals' AND column_name IN ('rationale', 'risks', 'review_cadence', 'responsible_department')")).rows;
    expect(cols).toEqual([]);
    await pg.query("UPDATE atlas.goals SET title = title WHERE code = 'LS-001'");
  });
});
