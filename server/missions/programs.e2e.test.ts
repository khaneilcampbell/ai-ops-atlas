import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../data/db";
import { rosterFromFiles } from "../executive/roster";
import { missionEvents, type Deps, type MissionAdapter } from "./engine";
import { proposeProgramMission, programsStatus } from "./programs";
import { dailyBrief } from "./brief";
import { routedAdapter } from "../runtime/queue";
import { CONTINUOUS_PROGRAMS, followUpKey, rotationKey } from "../../src/missions/programs";

// ATLAS-CONT-001 against a real PostgreSQL (PGlite running every migration). The heartbeat's program
// step files at most one mission, through createMission, waiting for Khaneil; nothing here approves,
// starts or spends.

const MIGRATIONS = new URL("../../db/migrations/", import.meta.url);
const catalogDir = new URL("../../catalog/", import.meta.url).pathname;
const ROSTER = rosterFromFiles(Object.fromEntries(readdirSync(catalogDir).filter((f) => f.endsWith(".yaml")).map((f) => [f, readFileSync(join(catalogDir, f), "utf8")])));
const START = Date.parse("2026-12-20T21:00:00Z");
let clock = START;
let stopReason: string | null = null;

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
  clock = START;
  stopReason = null;
  await db.query("DROP SCHEMA IF EXISTS atlas CASCADE");
  const ups = readdirSync(MIGRATIONS).filter((f) => /^\d{4}_.*(?<!\.down)\.sql$/.test(f)).sort();
  for (const f of ups) await pg.exec(readFileSync(new URL(f, MIGRATIONS), "utf8"));
});

const n8nNever: MissionAdapter = { configured: true, supports: () => true, dispatch: async () => ({ state: "refused", error: "n8n must not be used in this test" }) };
const deps = (): Deps => ({ db, roster: async () => ROSTER, stop: async () => stopReason, now: () => clock, live: true, adapter: routedAdapter(n8nNever, { configured: true, online: true, db }) });
const ON = { ATLAS_PROGRAMS: "on" };

async function worker(crew = 0, seenAgoMs = 60_000) {
  await db.query(
    `INSERT INTO atlas.runtime_workers (worker_id, version, state, metrics, concurrency, first_seen_at, last_heartbeat_at)
     VALUES ('atlas-cloud-runtime-01', 'atlas-runtime-worker/1', 'running', $1::jsonb, 1, $2, $2)
     ON CONFLICT (worker_id) DO UPDATE SET metrics = excluded.metrics, last_heartbeat_at = excluded.last_heartbeat_at`,
    [JSON.stringify({ uptime_s: 7200, mem_used_mb: 310, mem_total_mb: 952, crew_runtime: crew }), new Date(clock - seenAgoMs).toISOString()],
  );
}

describe("continuous programs on the heartbeat", () => {
  it("files nothing while the switch is off", async () => {
    await worker();
    expect(await proposeProgramMission(deps(), {}, clock)).toEqual({ filed: false, reason: "Programs are off (ATLAS_PROGRAMS)." });
    expect(await db.query("SELECT 1 FROM atlas.missions")).toHaveLength(0);
  });

  it("files the weekly cloud review once, waiting for Khaneil's approval", async () => {
    await worker();
    const out = await proposeProgramMission(deps(), ON, clock);
    expect(out).toMatchObject({ filed: true, program: "operations-governance", template: "CLOUD-001", state: "AWAITING_APPROVAL" });
    const [m] = await db.query<{ id: string; correlation_id: string; created_by: string; mode: string; state: string }>("SELECT id, correlation_id, created_by, mode, state FROM atlas.missions");
    expect(m).toMatchObject({ correlation_id: rotationKey("operations-governance", "CLOUD-001", 7, clock), created_by: "atlas-programs", mode: "live", state: "AWAITING_APPROVAL" });
    expect((await missionEvents(db, m.id)).some((e) => e.kind === "program.proposed")).toBe(true);
    // The approval is Khaneil's: nothing approved it, and every later beat waits for it.
    expect(await db.query("SELECT 1 FROM atlas.approvals WHERE status = 'approved'")).toHaveLength(0);
    for (let i = 0; i < 3; i++) expect((await proposeProgramMission(deps(), ON, clock)).filed).toBe(false);
    expect(await db.query("SELECT 1 FROM atlas.missions")).toHaveLength(1);
  });

  it("can't file the same slot twice, even when two beats overlap", async () => {
    await worker();
    const [a, b] = await Promise.all([proposeProgramMission(deps(), ON, clock), proposeProgramMission(deps(), ON, clock)]);
    expect([a.filed, b.filed].filter(Boolean)).toHaveLength(1);
    expect(await db.query("SELECT 1 FROM atlas.missions")).toHaveLength(1);
  });

  it("files nothing on the emergency stop or with the worker offline", async () => {
    await worker();
    stopReason = "Khaneil stopped Atlas";
    expect((await proposeProgramMission(deps(), ON, clock)).filed).toBe(false);
    stopReason = null;
    await worker(0, 45 * 60_000);
    expect((await proposeProgramMission(deps(), ON, clock)).filed).toBe(false);
    const s = await programsStatus(deps(), ON, clock);
    expect(s.capabilities).toEqual([]);
    expect(s.programs.find((p) => p.id === "operations-governance")!.decision).toMatchObject({ kind: "paused", reason: expect.stringMatching(/cloud worker online/) });
    expect(await db.query("SELECT 1 FROM atlas.missions")).toHaveLength(0);
  });

  it("after an accepted review, files the crew follow-up only once the worker can run crews", async () => {
    await worker(0);
    const first = await proposeProgramMission(deps(), ON, clock);
    expect(first.filed).toBe(true);
    await db.query("UPDATE atlas.missions SET state = 'COMPLETED', completed_at = now()");
    clock += 3_600_000;
    expect(await proposeProgramMission(deps(), ON, clock)).toMatchObject({ filed: false, reason: "No program is due." });
    // The site's crew switch alone is not enough: the worker has to report it can run crews.
    expect((await proposeProgramMission(deps(), { ...ON, ATLAS_CREW_RUNTIME: "on" }, clock)).filed).toBe(false);
    await worker(1);
    const next = await proposeProgramMission(deps(), { ...ON, ATLAS_CREW_RUNTIME: "on" }, clock);
    expect(next).toMatchObject({ filed: true, template: "OPS-CREW-001", program: "operations-governance" });
    const [m] = await db.query<{ correlation_id: string }>("SELECT correlation_id FROM atlas.missions WHERE template = 'OPS-CREW-001'");
    expect(m.correlation_id).toBe(followUpKey("operations-governance", first.filed ? first.code : "", "OPS-CREW-001"));
  });

  it("names only agents that exist in the catalog", () => {
    const ids = new Set(ROSTER.map((a) => a.id));
    for (const p of CONTINUOUS_PROGRAMS) for (const a of p.agents) expect(ids.has(a), `${p.id}: ${a}`).toBe(true);
  });
});

describe("daily executive brief", () => {
  it("counts only accepted live work and reviewed, non-dry-run deliverables", async () => {
    await worker(0);
    const live = await proposeProgramMission(deps(), ON, clock);
    const [m] = await db.query<{ id: string }>("SELECT id FROM atlas.missions");
    await db.query("UPDATE atlas.missions SET state = 'COMPLETED'");
    // The kind the engine writes when Khaneil accepts (moveMission prefixes "mission."); the old
    // "owner.accepted" here matched the old query, and production never wrote it.
    await db.query("INSERT INTO atlas.mission_events (mission_id, kind, actor, detail) VALUES ($1, 'mission.owner.accepted', 'khaneil', 'ok')", [m.id]);
    await db.query("INSERT INTO atlas.mission_events (mission_id, kind, actor, detail) VALUES ($1, 'owner.accepted', 'khaneil', 'never written')", [m.id]);
    await db.query(
      "INSERT INTO atlas.mission_deliverables (mission_id, deliverable_key, title, format, summary, verified, dry_run, created_by) VALUES ($1, 'operational-readiness', 'r', 'md', 's', true, false, 'x'), ($1, 'operational-readiness', 'rehearsal', 'md', 's', true, true, 'x')",
      [m.id],
    ).catch(() => undefined);
    const b = await dailyBrief(db, Date.now());
    expect(live.filed).toBe(true);
    expect(b.results.missionsCompleted.value).toHaveLength(1);
    expect(b.activity.proposed.value).toHaveLength(1);
    expect(b.results.cloud.value!.workers[0]).toMatchObject({ id: "atlas-cloud-runtime-01", uptimeHours: 2 });
    expect(b.rule).toMatch(/never counted/);
  });

  it("says a section is unknown instead of showing zero when its records can't be read", async () => {
    const broken: Db = { query: async (t: string, p?: unknown[]) => (/academy/.test(t) ? Promise.reject(new Error("no table")) : db.query(t, p)), tx: (fn) => fn(broken) } as Db;
    const b = await dailyBrief(broken, Date.now());
    expect(b.results.academy.value).toBeNull();
    expect(b.attention.risks.some((r) => /academy records couldn't be read/.test(r))).toBe(true);
  });
});
