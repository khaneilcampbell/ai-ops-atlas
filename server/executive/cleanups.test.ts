import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../data/db";
import { closeStaleIncidents, playbooksFor, runCleanups } from "./cleanups";

// Yusuf's record clean-ups against a real PostgreSQL (PGlite, migrations 0001-0004). GitHub is a stub.
const MIG = (f: string) => readFileSync(new URL(`../../db/migrations/${f}`, import.meta.url), "utf8");
let pg: PGlite;
let db: Db;
beforeAll(async () => {
  pg = new PGlite();
  db = { query: async <T,>(t: string, p: unknown[] = []) => (await pg.query<T>(t, p)).rows, tx: async (fn) => fn(db) } as Db;
});
afterAll(async () => pg.close());
beforeEach(async () => {
  await db.query("DROP SCHEMA IF EXISTS atlas CASCADE");
  for (const f of ["0001_atlas_core.sql", "0002_executive.sql", "0003_agent_memory.sql", "0004_engineering.sql"]) await pg.exec(MIG(f));
});

const SHA = "a".repeat(40);
async function incident(runId: number, status = "escalated", workflow = "CI", source = "webhook") {
  const [t] = await db.query<{ id: string }>("INSERT INTO atlas.tasks (title, area, origin, created_by, updated_by) VALUES ('Look at CI', 'projects', 'system', 'atlas', 'atlas') RETURNING id");
  const [i] = await db.query<{ id: string }>(
    `INSERT INTO atlas.eng_incidents (repo, workflow_name, run_id, head_sha, branch, category, supported, status, source, dedupe_key, owner_task_id)
     VALUES ('khaneilcampbell/ai-ops-atlas', $1, $2, $3, 'main', 'test', true, $4, $5, $6, $7) RETURNING id`,
    [workflow, runId, SHA, status, source, `k:${runId}:${workflow}`, t.id],
  );
  return { id: i.id, task: t.id };
}
const gh = (runs: { id: number; name: string; conclusion: string }[], status = 200) => async () => ({ status, body: { workflow_runs: runs.map((r) => ({ ...r, head_sha: "b".repeat(40), status: "completed" })) } });

describe("Yusuf's record clean-ups", () => {
  it("runs the named clean-ups for their gaps, whatever approval fixing the cause needs", () => {
    // The live assessment labels these gaps "khaneil" (the fix of their cause is his); the clean-ups still run.
    expect(playbooksFor([{ id: "G-incidents", approval: "khaneil" }, { id: "G-reservations", approval: "khaneil" }, { id: "G-jobs-failing", approval: "none" }, { id: "G-orphan-steps", approval: "khaneil" }])).toEqual(["stale-incidents", "stuck-reservations", "closed-mission-steps"]);
    expect(playbooksFor([{ id: "G-unknown", approval: "none" }])).toEqual([]);
  });

  it("resolves an incident only when a later run of the same workflow passed, with the reason written down", async () => {
    const stale = await incident(100);
    const stillRed = await incident(200, "escalated", "Visual");
    const fixture = await incident(50, "escalated", "CI", "fixture");
    const r = await closeStaleIncidents(db, gh([{ id: 300, name: "CI", conclusion: "success" }, { id: 250, name: "Visual", conclusion: "failure" }]));
    expect(r.changed).toBe(1);
    const rows = await db.query<{ id: string; status: string; decision: string | null; resolved_at: unknown }>("SELECT id, status, decision, resolved_at FROM atlas.eng_incidents");
    const by = Object.fromEntries(rows.map((x) => [x.id, x]));
    expect(by[stale.id]).toMatchObject({ status: "resolved" });
    expect(by[stale.id].decision).toContain("passed on main in run 300");
    expect(by[stale.id].resolved_at).not.toBeNull();
    expect(by[stillRed.id].status).toBe("escalated");
    expect(by[fixture.id].status).toBe("escalated");
    const [t] = await db.query<{ status: string; description: string; updated_by: string }>("SELECT status, description, updated_by FROM atlas.tasks WHERE id = $1", [stale.task]);
    expect(t).toMatchObject({ status: "cancelled", updated_by: "agent-operations-lead" });
    expect(t.description).toContain("Yusuf's clean-up");
    // A second pass changes nothing.
    expect((await closeStaleIncidents(db, gh([{ id: 300, name: "CI", conclusion: "success" }]))).changed).toBe(0);
  });

  it("leaves incidents alone when the newest run is the same or older, or GitHub can't be read", async () => {
    await incident(300);
    expect((await closeStaleIncidents(db, gh([{ id: 300, name: "CI", conclusion: "success" }]))).changed).toBe(0);
    const r = await closeStaleIncidents(db, gh([], 403));
    expect(r.changed).toBe(0);
    expect(r.detail).toContain("GitHub answered 403");
  });

  it("reports each playbook on its own and never lets one failure stop the rest", async () => {
    await incident(100);
    const out = await runCleanups({ db, gh: async () => { throw new Error("network down"); } }, ["stale-incidents", "stuck-reservations", "closed-mission-steps", "replaced-tasks"]);
    expect(out.map((o) => [o.playbook, o.state])).toEqual([
      ["stale-incidents", "failed"],
      ["stuck-reservations", "skipped"],
      ["closed-mission-steps", "skipped"],
      ["replaced-tasks", "skipped"],
    ]);
    expect(out[0].detail).toContain("network down");
  });
});
