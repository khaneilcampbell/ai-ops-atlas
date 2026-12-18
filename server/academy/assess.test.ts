import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs build script, no types
import { academyFiles, render } from "../../ops/academy/build-server-files.mjs";
import { forAgent, forOwner, type DataEnv } from "../data/api";
import type { Db } from "../data/db";
import { academyActor, SERVER_ACADEMY } from "./assess";

// Atlas Academy step 2 against a real PostgreSQL in PGlite with migration 0019: scenarios go out
// without answers, only the agent's own runner reports, Atlas grades (never the agent), a run is
// recorded once, Khaneil's verdict is set once, rows can't be edited or deleted, the memory hash
// refuses live duplicates, and the undo is clean.

const MIG = (f: string) => readFileSync(new URL(`../../db/migrations/${f}`, import.meta.url), "utf8");
const CB = "c".repeat(40);
const OTHER = "o".repeat(40);
const ENV: DataEnv = { N8N_BRIDGE_CALLBACK_TOKEN: CB, ATLAS_DATA_KEYS: `task-writer:${OTHER}` };
const BASE = "https://atlas.test";
const ANDRE = "benjaire-ops-monitor";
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
  for (const m of ["0001_atlas_core.sql", "0002_executive.sql", "0003_agent_memory.sql", "0004_engineering.sql", "0005_missions.sql", "0006_departments.sql", "0014_harden_refuse_change.sql", "0019_academy.sql"]) await pg.exec(MIG(m));
  await db.query("INSERT INTO atlas.schema_migrations (version, name) VALUES (1, 'atlas_core'), (3, 'agent_memory'), (5, 'missions'), (19, 'academy') ON CONFLICT DO NOTHING");
});

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const deps = () => ({ db, sink: () => {} });
async function owner(method: string, path: string, body?: unknown) {
  const req = new Request(`${BASE}/api/data/${path}`, { method, headers: { "content-type": "application/json", "cf-access-authenticated-user-email": "khaneil@example.com", "idempotency-key": `o-${Math.random().toString(36).slice(2, 12)}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  const res = await forOwner(req, ENV, path.split("?")[0], deps());
  return { status: res.status, json: (await res.json()) as J };
}
async function agent(method: string, path: string, body?: unknown, key = CB) {
  const req = new Request(`${BASE}/api/hooks/data/${path}`, { method, headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  const res = await forAgent(req, ENV, path, deps());
  return { status: res.status, json: (await res.json()) as J };
}

const scenario = SERVER_ACADEMY.scenarios.get("financial-literacy")!.find((s) => s.id === "fl-unit-economics")!;
const submit = (runRef: string, answer: unknown = scenario.reference) => agent("POST", `academy/agents/${ANDRE}/assessments`, { scenarioId: scenario.id, mode: "baseline", runRef, costUsd: 0.02, model: "claude-test", answer });

describe("server copy of the Academy files", () => {
  it("matches catalog/academy and academy/ (run node ops/academy/build-server-files.mjs)", () => {
    expect(readFileSync(new URL("./files.generated.ts", import.meta.url), "utf8")).toBe(render(academyFiles()));
    expect(SERVER_ACADEMY.problems).toEqual([]);
  });
});

describe("Academy routes", () => {
  it("scenarios go out without rubric or reference answer", async () => {
    const r = await agent("GET", `academy/agents/${ANDRE}/scenarios`, undefined, CB);
    // The callback key acts only for POST assessments; reading needs Khaneil or a data key.
    expect(r.status).toBe(401);
    const o = await owner("GET", `academy/agents/${ANDRE}/scenarios`);
    expect(o.status).toBe(200);
    expect(o.json.scenarios).toHaveLength(14);
    expect(JSON.stringify(o.json)).not.toMatch(/"rubric"|"reference"/);
  });

  it("grades a reported answer with Atlas's rules and records the run once", async () => {
    const r = await submit("run-0001");
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ result: "graded", pass: true, scenario: "fl-unit-economics" });
    const again = await submit("run-0001");
    expect(again.json.result).toBe("duplicate");
    const rows = await db.query<J>("SELECT agent_id, grader, pass, mode, level FROM atlas.academy_assessments");
    expect(rows).toEqual([{ agent_id: ANDRE, grader: "atlas-academy-rules@1", pass: true, mode: "baseline", level: 1 }]);
    const runs = await db.query<J>("SELECT input_ref, status FROM atlas.agent_runs");
    expect(runs).toEqual([{ input_ref: "academy:fl-unit-economics@1.0.0", status: "succeeded" }]);
  });

  it("a wrong number fails the critical check", async () => {
    const wrong = JSON.parse(JSON.stringify(scenario.reference).replaceAll("5.885", "7.5"));
    const r = await submit("run-0002", wrong);
    expect(r.json.pass).toBe(false);
  });

  it("refuses other keys, Khaneil as the reporter, bad input and unknown scenarios", async () => {
    expect((await agent("POST", `academy/agents/${ANDRE}/assessments`, {}, OTHER)).status).toBe(403);
    expect((await owner("POST", `academy/agents/${ANDRE}/assessments`, { scenarioId: scenario.id })).status).toBe(403);
    expect((await agent("POST", "academy/agents/market-research/assessments", { scenarioId: scenario.id })).status).toBe(401);
    expect((await agent("POST", `academy/agents/${ANDRE}/assessments`, { scenarioId: "nope", mode: "baseline", runRef: "run-x1", answer: {} })).status).toBe(404);
    expect((await agent("POST", `academy/agents/${ANDRE}/assessments`, { scenarioId: scenario.id, mode: "self", runRef: "run-x1", answer: {} })).status).toBe(400);
    expect((await agent("POST", `academy/agents/${ANDRE}/assessments`, { scenarioId: scenario.id, mode: "baseline", runRef: "run-x1", answer: "not json" })).status).toBe(400);
  });

  it("the callback key stops acting for the agent once it has its own data key", () => {
    const req = new Request(`${BASE}/x`, { method: "POST", headers: { authorization: `Bearer ${CB}` } });
    expect(academyActor(req, CB, "", `academy/agents/${ANDRE}/assessments`)?.id).toBe("andre");
    expect(academyActor(req, CB, `andre:${"a".repeat(40)}`, `academy/agents/${ANDRE}/assessments`)).toBeNull();
    expect(academyActor(req, CB, "", `academy/agents/${ANDRE}/evidence`)).toBeNull();
  });

  it("Khaneil keeps or rejects once; a rejected pass stops counting", async () => {
    const r = await submit("run-0003");
    const id = r.json.assessmentId;
    expect((await owner("POST", `academy/assessments/${id}/verdict`, { verdict: "reject" })).status).toBe(200);
    expect((await owner("POST", `academy/assessments/${id}/verdict`, { verdict: "keep" })).status).toBe(409);
    const ev = await owner("GET", `academy/agents/${ANDRE}/evidence`);
    expect(ev.status).toBe(200);
    expect(ev.json.assessments[0]).toMatchObject({ scenarioId: "fl-unit-economics", pass: false });
    expect(ev.json.experience).toMatchObject({ verifiedLessons: 0, missionTasks: [] });
    const list = await owner("GET", `academy/assessments?agent=${ANDRE}`);
    expect(list.json.assessments).toHaveLength(1);
    expect(list.json.assessments[0].owner_verdict).toBe("reject");
  });

  it("evidence counts only live mission work for the competency's work kinds", async () => {
    const [m] = await db.query<J>("INSERT INTO atlas.missions (title, objective, sponsor, state, mode, budget_usd, correlation_id, created_by) VALUES ('t', 'a twelve char objective', 'Khaneil', 'COMPLETED', 'live', 1, 'corr-live-1', 'test') RETURNING id");
    const [d] = await db.query<J>("INSERT INTO atlas.missions (title, objective, sponsor, state, mode, budget_usd, correlation_id, created_by) VALUES ('d', 'a twelve char objective', 'Khaneil', 'COMPLETED', 'dry_run', 1, 'corr-dry-1', 'test') RETURNING id");
    for (const mission of [m.id, d.id])
      await db.query("INSERT INTO atlas.mission_tasks (mission_id, plan_key, title, kind, department, work, agent_id, state) VALUES ($1, 'p1', 'Model', 'work', 'business_operations', 'business.profitability', $2, 'completed')", [mission, ANDRE]);
    const ev = await owner("GET", `academy/agents/${ANDRE}/evidence`);
    expect(ev.json.experience.missionTasks).toHaveLength(1);
    expect(ev.json.practice.length).toBeGreaterThan(0);
    expect(ev.json.practice.every((p: J) => p.ownerVerdict === "keep")).toBe(true);
  });

  it("says when 0019 isn't applied", async () => {
    await pg.exec(MIG("0019_academy.down.sql"));
    expect((await owner("GET", "academy/assessments")).status).toBe(503);
  });
});

describe("migration 0019_academy", () => {
  async function row() {
    const [run] = await db.query<J>("INSERT INTO atlas.agent_runs (agent_id, idempotency_key, status) VALUES ($1, 'k-' || gen_random_uuid(), 'succeeded') RETURNING id", [ANDRE]);
    const [a] = await db.query<J>(
      `INSERT INTO atlas.academy_assessments (agent_id, competency_id, competency_version, scenario_id, level, mode, answer, checks, score, pass, grader, run_id, idempotency_key)
       VALUES ($1, 'financial-literacy', '1.0.0', 'fl-unit-economics', 1, 'baseline', '{}', '[]', 0.9, true, 'atlas-academy-rules@1', $2, 'idem-' || gen_random_uuid()) RETURNING id`,
      [ANDRE, run.id],
    );
    return a.id as string;
  }

  it("an agent can't grade itself", async () => {
    await expect(db.query("INSERT INTO atlas.academy_assessments (agent_id, competency_id, competency_version, scenario_id, level, mode, answer, checks, score, pass, grader, idempotency_key) VALUES ($1, 'x', '1.0.0', 'y', 1, 'baseline', '{}', '[]', 1, true, $1, 'idem-self-1')", [ANDRE])).rejects.toThrow();
  });

  it("assessments only take a first verdict; never edited or deleted", async () => {
    const id = await row();
    await expect(db.query("UPDATE atlas.academy_assessments SET score = 1 WHERE id = $1", [id])).rejects.toThrow(/append-only/);
    await db.query("UPDATE atlas.academy_assessments SET owner_verdict = 'keep', verdict_by = 'k', verdict_at = now() WHERE id = $1", [id]);
    await expect(db.query("UPDATE atlas.academy_assessments SET owner_verdict = 'reject' WHERE id = $1", [id])).rejects.toThrow(/append-only/);
    await expect(db.query("DELETE FROM atlas.academy_assessments WHERE id = $1", [id])).rejects.toThrow(/append-only/);
  });

  it("sessions and source checks are append-only", async () => {
    await db.query("INSERT INTO atlas.academy_sessions (agent_id, competency_id, stage, kind, status, idempotency_key) VALUES ($1, 'financial-literacy', 'Foundational', 'study', 'succeeded', 'sess-0001')", [ANDRE]);
    await expect(db.query("UPDATE atlas.academy_sessions SET note = 'x'")).rejects.toThrow();
    await db.query("INSERT INTO atlas.academy_source_checks (source_id, url, result, checked_by) VALUES ('iso-31000', 'https://www.iso.org/iso-31000-risk-management.html', 'validated', 'khaneil')");
    await expect(db.query("DELETE FROM atlas.academy_source_checks")).rejects.toThrow();
    await expect(db.query("INSERT INTO atlas.academy_source_checks (source_id, url, result, checked_by) VALUES ('x', 'http://insecure.example', 'validated', 'k')")).rejects.toThrow();
  });

  it("memory refuses the same live content twice and has a search column", async () => {
    const ins = (sha: string | null) =>
      db.query("INSERT INTO atlas.memory_items (category, kind, title, content, tags, area, source_kind, source_ref, origin, created_by, updated_by, content_sha256) VALUES ('operational', 'fact', 'Break-even', 'Break-even units equal fixed costs over contribution margin.', 'academy:financial-literacy', 'business', 'agent', 'seed', 'agent', 'seed', 'seed', $1)", [sha]);
    await ins("a".repeat(64));
    await expect(ins("a".repeat(64))).rejects.toThrow();
    await ins(null);
    await ins(null); // old rows without a hash are not blocked
    const hits = await db.query("SELECT 1 FROM atlas.memory_items WHERE search @@ plainto_tsquery('english', 'contribution margin')");
    expect(hits).toHaveLength(3);
  });

  it("undoes cleanly", async () => {
    await pg.exec(MIG("0019_academy.down.sql"));
    const cols = await db.query("SELECT column_name FROM information_schema.columns WHERE table_schema = 'atlas' AND table_name = 'memory_items' AND column_name IN ('content_sha256', 'search')");
    expect(cols).toEqual([]);
    expect(await db.query("SELECT to_regclass('atlas.academy_assessments') AS t")).toEqual([{ t: null }]);
  });
});
