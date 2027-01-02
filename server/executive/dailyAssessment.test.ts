import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../data/db";
import { rosterFromFiles } from "./roster";
import { missionView, type Deps, type MissionAdapter } from "../missions/engine";
import { routedAdapter } from "../runtime/queue";
import { DAILY_ASSESSMENT, dailyKey, nyClock, runDailyAssessment } from "./dailyAssessment";

// Yusuf's daily 8 AM assessment against the real mission engine (PGlite, every migration). No network.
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

// 8:07 AM New York on Dec 31 (EST, UTC-5): the first heartbeat after 8.
const AT_807 = Date.parse("2026-12-31T13:07:00Z");
let stopReason: string | null = null;
const n8nNever: MissionAdapter = { configured: true, supports: () => true, dispatch: async () => ({ state: "refused", error: "n8n must not be used here" }) };
const deps = (now: number): Deps => ({ db, roster: async () => ROSTER, stop: async () => stopReason, now: () => now, live: true, adapter: routedAdapter(n8nNever, { configured: true, online: true, db }) });
const ON = { ATLAS_YUSUF_DAILY: "on" };

describe("Yusuf's daily assessment", () => {
  it("reads New York time, daylight saving included", () => {
    expect(nyClock(AT_807)).toEqual({ day: "2026-12-31", hour: 8 });
    expect(nyClock(Date.parse("2027-07-01T11:59:00Z"))).toEqual({ day: "2027-07-01", hour: 7 });
    expect(nyClock(Date.parse("2027-01-01T04:30:00Z"))).toEqual({ day: "2026-12-31", hour: 23 });
  });

  it("does nothing while switched off or before 8 AM", async () => {
    expect(await runDailyAssessment(deps(AT_807), {}, AT_807)).toMatchObject({ filed: false, reason: expect.stringContaining("off") });
    const early = Date.parse("2026-12-31T12:52:00Z");
    expect(await runDailyAssessment(deps(early), ON, early)).toMatchObject({ filed: false, reason: expect.stringContaining("8 AM") });
    expect(await db.query("SELECT 1 FROM atlas.missions")).toHaveLength(0);
  });

  it("files, approves under the standing approval and starts one EXEC-ASSESS-001 a day", async () => {
    const out = await runDailyAssessment(deps(AT_807), ON, AT_807);
    expect(out, JSON.stringify(out)).toMatchObject({ filed: true });
    const [m] = await db.query<{ id: string; template: string; mode: string; correlation_id: string; approval_id: string }>("SELECT id, template, mode, correlation_id, approval_id FROM atlas.missions");
    expect(m).toMatchObject({ template: "EXEC-ASSESS-001", mode: "live", correlation_id: dailyKey("2026-12-31") });
    expect((await missionView(db, m.id)).state).toBe("RUNNING");
    const [a] = await db.query<{ status: string; reviewer: string; requested_by: string }>("SELECT status, reviewer, requested_by FROM atlas.approvals WHERE id = $1", [m.approval_id]);
    expect(a).toMatchObject({ status: "approved", reviewer: DAILY_ASSESSMENT.reviewer });
    expect(a.reviewer).not.toBe(a.requested_by);
    expect(await db.query("SELECT 1 FROM atlas.mission_events WHERE mission_id = $1 AND kind LIKE '%standing.approved'", [m.id])).toHaveLength(1);
    // Later beats the same day file nothing; the next day files again.
    const later = AT_807 + 6 * 3_600_000;
    expect(await runDailyAssessment(deps(later), ON, later)).toMatchObject({ filed: false, reason: expect.stringContaining("Today's assessment") });
    expect(await db.query("SELECT 1 FROM atlas.missions")).toHaveLength(1);
  });

  it("closes yesterday's report, still in review, when today's run files, and counts it as not accepted", async () => {
    const first = await runDailyAssessment(deps(AT_807), ON, AT_807);
    expect(first.filed).toBe(true);
    const [y] = await db.query<{ id: string }>("SELECT id FROM atlas.missions WHERE correlation_id = $1", [dailyKey("2026-12-31")]);
    await db.query("UPDATE atlas.missions SET state = 'REVIEW' WHERE id = $1", [y.id]);
    const next = AT_807 + 24 * 3_600_000;
    const out = await runDailyAssessment(deps(next), ON, next);
    expect(out, JSON.stringify(out)).toMatchObject({ filed: true });
    const [m] = await db.query<{ state: string; state_reason: string }>("SELECT state, state_reason FROM atlas.missions WHERE id = $1", [y.id]);
    expect(m.state).toBe("COMPLETED");
    expect(m.state_reason).toContain("Not accepted by Khaneil");
    expect(await db.query("SELECT 1 FROM atlas.mission_events WHERE mission_id = $1 AND kind LIKE '%owner.accepted'", [y.id])).toHaveLength(0);
    expect(await db.query("SELECT 1 FROM atlas.mission_events WHERE mission_id = $1 AND kind LIKE '%standing.closed'", [y.id])).toHaveLength(1);
  });

  it("never approves anything else, and the emergency stop still refuses it", async () => {
    await db.query("INSERT INTO atlas.approvals (kind, status, requested_by, summary, payload) VALUES ('mission', 'pending', 'khaneil@example.com', 'Other mission', '{}'::jsonb)").catch(() => undefined);
    stopReason = "Emergency stop is on.";
    const out = await runDailyAssessment(deps(AT_807), ON, AT_807);
    expect(out.filed).toBe(false);
    expect(await db.query("SELECT 1 FROM atlas.approvals WHERE status = 'approved'")).toHaveLength(0);
  });
});
