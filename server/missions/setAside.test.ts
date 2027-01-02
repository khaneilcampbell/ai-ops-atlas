import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../data/db";
import { rosterFromFiles } from "../executive/roster";
import { runDailyAssessment } from "../executive/dailyAssessment";
import { routedAdapter } from "../runtime/queue";
import { missionView, resumeMission, type Deps, type MissionAdapter } from "./engine";
import { runSetAside } from "./setAside";
import { SET_ASIDE } from "../../src/missions/setAside";

// VELOCITY-001 2b against the real engine and every migration (PGlite). No network.
const MIGRATIONS = new URL("../../db/migrations/", import.meta.url);
const catalogDir = new URL("../../catalog/", import.meta.url).pathname;
const ROSTER = rosterFromFiles(Object.fromEntries(readdirSync(catalogDir).filter((f) => f.endsWith(".yaml")).map((f) => [f, readFileSync(join(catalogDir, f), "utf8")])));
let pg: PGlite;
let db: Db;
function pgliteDb(p: Pick<PGlite, "query">, top?: PGlite): Db {
  const self: Db = {
    query: async <T,>(text: string, params: unknown[] = []) => (await p.query<T>(text, params)).rows,
    tx: async <T,>(fn: (d: Db) => Promise<T>) => (top ? top.transaction((t) => fn(pgliteDb(t))) : fn(self)),
  };
  return self;
}
beforeAll(async () => {
  pg = new PGlite();
  db = pgliteDb(pg, pg);
});
afterAll(async () => pg.close());
beforeEach(async () => {
  await db.query("DROP SCHEMA IF EXISTS atlas CASCADE");
  for (const f of readdirSync(MIGRATIONS).filter((f) => /^\d{4}_.*(?<!\.down)\.sql$/.test(f)).sort()) await pg.exec(readFileSync(new URL(f, MIGRATIONS), "utf8"));
  stopReason = null;
});

const NOW = Date.now();
let stopReason: string | null = null;
const n8nNever: MissionAdapter = { configured: true, supports: () => true, dispatch: async () => ({ state: "refused", error: "n8n must not be used here" }) };
const deps = (now: number): Deps => ({ db, roster: async () => ROSTER, stop: async () => stopReason, now: () => now, live: true, adapter: routedAdapter(n8nNever, { configured: true, online: true, db }) });

/** A blocked mission whose last move was `hoursAgo` ago, as ATLAS-021 and ATLAS-024 were on Jan 1. */
async function blocked(title: string, hoursAgo: number): Promise<string> {
  const at = new Date(NOW - hoursAgo * 3_600_000).toISOString();
  const [{ id }] = await db.query<{ id: string }>(
    `INSERT INTO atlas.missions (title, objective, sponsor, state, mode, budget_usd, correlation_id, created_by, created_at, updated_at)
     VALUES ($1, 'Blocked on a failed step', 'khaneil', 'BLOCKED', 'live', 1, 'velocity-test-' || $1, 'khaneil', $2, $2) RETURNING id`,
    [title, at],
  );
  await db.query(
    "INSERT INTO atlas.mission_events (mission_id, kind, from_state, to_state, actor, detail, created_at) VALUES ($1, 'mission.task.blocked', 'RUNNING', 'BLOCKED', 'agent-operations-lead', 'a step failed', $2)",
    [id, at],
  );
  // The updated_at trigger stamps any UPDATE with now(), so set it last with the trigger off, as an old row reads.
  await db.query("ALTER TABLE atlas.missions DISABLE TRIGGER USER");
  await db.query("UPDATE atlas.missions SET updated_at = $2 WHERE id = $1", [id, at]);
  await db.query("ALTER TABLE atlas.missions ENABLE TRIGGER USER");
  return id;
}

describe("setting aside missions blocked a day (Tier A)", () => {
  it("frees the slots so the daily assessment can run, and Resume puts each one back while a slot is free", async () => {
    const ids = [await blocked("A", 40), await blocked("B", 30), await blocked("C", 26)];
    // Jan 1: three open missions, so the daily run is refused.
    const ON = { ATLAS_YUSUF_DAILY: "on" };
    const at8 = NOW; // runDailyAssessment checks New York's hour; move the clock to a morning beat instead.
    const morning = Date.parse(new Date(new Date(at8).toISOString().slice(0, 10) + "T14:00:00Z").toISOString());
    expect(await runDailyAssessment(deps(morning), ON, morning)).toMatchObject({ filed: false, reason: expect.stringContaining("already open") });

    const out = await runSetAside(deps(NOW), NOW);
    expect(out.setAside).toHaveLength(3);
    for (const id of ids) {
      const v = await missionView(db, id);
      expect(v.state).toBe("PAUSED");
      expect(v.stateReason).toContain(SET_ASIDE.reasonPrefix);
    }
    // Each set-aside is a decided approval row under the standing approval, and a mission event.
    const rows = await db.query<{ status: string; reviewer: string }>("SELECT status, reviewer FROM atlas.approvals WHERE payload->>'action' = 'mission.set_aside'");
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.status === "approved" && r.reviewer === SET_ASIDE.reviewer)).toBe(true);
    expect(await db.query("SELECT 1 FROM atlas.mission_events WHERE kind = 'mission.standing.set_aside'")).toHaveLength(3);

    // Now the daily run has a slot.
    expect(await runDailyAssessment(deps(morning), ON, morning)).toMatchObject({ filed: true });

    // Resume returns it to BLOCKED exactly as it was, while a slot is free: 1 daily + 2 resumed = 3.
    await resumeMission(deps(NOW), ids[0], "khaneil");
    await resumeMission(deps(NOW), ids[1], "khaneil");
    expect((await missionView(db, ids[0])).state).toBe("BLOCKED");
    await expect(resumeMission(deps(NOW), ids[2], "khaneil")).rejects.toThrow(/already open/);
  });

  it("leaves recent, waiting and non-blocked missions alone, stops at the daily cap, and does nothing under the stop", async () => {
    const recent = await blocked("recent", 5);
    const waiting = await blocked("waiting", 48);
    await db.query(
      "INSERT INTO atlas.mission_tasks (mission_id, plan_key, title, kind, department, work, agent_id, state) VALUES ($1, 'gate', 'Gate', 'approval_gate', 'agent_operations', 'approve', 'agent-operations-lead', 'awaiting_approval')",
      [waiting],
    ).catch(async () => {
      // Columns differ across migrations: fall back to the fewest a task needs.
      await db.query("INSERT INTO atlas.mission_tasks (mission_id, plan_key, title, state) VALUES ($1, 'gate', 'Gate', 'awaiting_approval')", [waiting]);
    });
    stopReason = "Stopped by Khaneil";
    expect(await runSetAside(deps(NOW), NOW)).toMatchObject({ setAside: [], reason: expect.stringContaining("Emergency stop") });
    stopReason = null;
    const old = [await blocked("o1", 50), await blocked("o2", 49), await blocked("o3", 48), await blocked("o4", 47)];
    const out = await runSetAside(deps(NOW), NOW);
    expect(out.setAside).toHaveLength(SET_ASIDE.maxPerDay);
    expect((await missionView(db, recent)).state).toBe("BLOCKED");
    expect((await missionView(db, waiting)).state).toBe("BLOCKED");
    expect((await missionView(db, old[3])).state).toBe("BLOCKED");
    // Later the same day: the cap is used up.
    expect((await runSetAside(deps(NOW + 60_000), NOW + 60_000)).setAside).toHaveLength(0);
  });
});
