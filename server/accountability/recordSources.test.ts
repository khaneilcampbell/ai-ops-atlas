import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../data/db";
import { checkOnArrival, gateFor } from "./engine";

// Records count as a source for records-only work (Khaneil, 2027-01-02), against PGlite with every
// migration. CONTROLLED FIXTURES shaped like ATLAS-021's two deliverables (an operations crew step and the
// mission's executive report); no production text. Only resolvable Atlas records with provenance count.

const dir = new URL("../../db/migrations/", import.meta.url);
const MIGRATIONS = readdirSync(dir).filter((f) => /^\d{4}_.*\.sql$/.test(f) && !f.endsWith(".down.sql")).sort();
let pg: PGlite;
let db: Db;
function pgliteDb(p: Pick<PGlite, "query">, top?: PGlite): Db {
  const self: Db = {
    query: async <T>(text: string, params: unknown[] = []) => (await p.query<T>(text, params)).rows,
    tx: async <T>(fn: (d: Db) => Promise<T>) => (top ? top.transaction((t) => fn(pgliteDb(t))) : fn(self)),
  };
  return self;
}
beforeAll(() => {
  pg = new PGlite();
  db = pgliteDb(pg, pg);
});
afterAll(async () => {
  await pg.close();
});

const ANDRE = "benjaire-ops-monitor";
const WORKER = "atlas-cloud-runtime-01";
const EXEC = "oci-atlas-cloud-runtime-01-practice-1";
let missionId: string;
let crewTask: string;
let reportTask: string;

async function task(plan: string, work: string, key: string): Promise<string> {
  const [t] = await db.query<{ id: string }>(
    `INSERT INTO atlas.mission_tasks (mission_id, plan_key, title, kind, department, work, agent_id, deliverables, acceptance, state, work_class, accountable_manager)
     VALUES ($1, $2, $2, 'work', 'agent_operations', $3, $4, $5::jsonb, '["An evidence-based action plan"]', 'completed', 'maintenance', 'agent-operations-lead') RETURNING id`,
    [missionId, plan, work, ANDRE, JSON.stringify([key])],
  );
  return t.id;
}
async function job(taskId: string, state: "claimed" | "reported", executionId: string | null) {
  await db.query(
    `INSERT INTO atlas.runtime_jobs (idempotency_key, mission_id, task_id, agent_id, work, envelope, state, worker_id, deadline, execution_id)
     VALUES ($1, $2, $3, $4, 'operations.crew_health', '{}', $5, $6, now() + interval '1 hour', $7)`,
    [`practice-${taskId}-${state}`, missionId, taskId, ANDRE, state, WORKER, executionId],
  );
}
async function file(taskId: string, key: string, summary: string, evidence: unknown[]): Promise<string> {
  const [d] = await db.query<{ id: string }>(
    `INSERT INTO atlas.mission_deliverables (mission_id, task_id, deliverable_key, version, title, format, summary, evidence, verified, verification, dry_run, created_by, content_sha256)
     VALUES ($1, $2, $3, (SELECT count(*) + 1 FROM atlas.mission_deliverables WHERE task_id = $2 AND deliverable_key = $3), $3, 'md', $4, $5::jsonb, false, '{}', false, $6, $7) RETURNING id`,
    [missionId, taskId, key, summary, JSON.stringify(evidence), ANDRE, "c".repeat(64)],
  );
  return d.id;
}
const failed = async (id: string) => (await gateFor(db, id)).failures.map((f) => f.id);
// What Atlas records on arrival: the review's findings name the reason in words.
const sourcesDetail = async (id: string) => {
  await checkOnArrival(db, id, { test: true });
  const [r] = await db.query<{ findings: unknown }>("SELECT findings FROM atlas.deliverable_reviews WHERE deliverable_id = $1", [id]);
  return JSON.stringify(r?.findings ?? []);
};

// What ATLAS-021 stored: the crew's one-line summary (99 characters), not its report.
const STORED_ONE_LINER = "Atlas is degraded: 8 finding(s), 5 security risk(s), 10 action(s) for Khaneil. Nothing was changed.";
// What the crew files once #921 (labels, confidence, recommendation) and #900 (findings list) are live.
const FULL_REPORT = [
  "Atlas is degraded: 8 finding(s), 5 security risk(s), 10 action(s) for Khaneil [verified: counted from the crew's answers, which passed their checks]. Nothing was changed.",
  "Confidence: medium (a Claude crew reading Atlas's own records; every check passed).",
  "Recommendation: start with action 1: group the failed cloud jobs by cause. Read-only.",
  "Findings:",
  "- 1. Group the failed cloud jobs by cause. Read-only.",
  "- 2. Look for a shared cause in one agent group's failed runs. Read-only.",
].join("\n");
const RUN = { kind: "run", ref: `oracle:${WORKER}:${EXEC}`, title: "Cloud worker" };
const LIBRARY = { kind: "file", ref: "out_0123456789abcdef0123", title: "Report in the Intelligence Library" };

beforeEach(async () => {
  await pg.exec("DROP SCHEMA IF EXISTS atlas CASCADE");
  for (const f of MIGRATIONS) await pg.exec(readFileSync(new URL(f, dir), "utf8"));
  [{ id: missionId }] = await db.query<{ id: string }>(
    `INSERT INTO atlas.missions (title, objective, sponsor, mode, budget_usd, correlation_id, created_by, state) VALUES ('Practice crew health', 'Practice objective for tests', 'owner', 'live', 0.5, 'corr-practice-ops', 'test', 'RUNNING') RETURNING id`,
  );
  await task("plan", "mission.plan", "plan");
  crewTask = await task("crew", "operations.crew_health", "ops-health-action-plan");
  reportTask = await task("report", "mission.report", "executive-report");
});

describe("records-only sources (ATLAS-021 shape, controlled fixtures)", () => {
  it("root cause: the stored one-liner fails content, labels, confidence and recommendation even with a real run", async () => {
    await job(crewTask, "claimed", null);
    const f = await failed(await file(crewTask, "ops-health-action-plan", STORED_ONE_LINER, [RUN, LIBRARY]));
    expect(f).toEqual(expect.arrayContaining(["content-present", "labelled-figures", "confidence-stated", "recommendation"]));
    expect(f).not.toContain("sources");
  });

  it("the full crew report with its real, held cloud job passes the gate on arrival", async () => {
    await job(crewTask, "claimed", null); // execution ids are written when the job finishes, after filing
    const id = await file(crewTask, "ops-health-action-plan", FULL_REPORT, [RUN, LIBRARY]);
    expect(await checkOnArrival(db, id, { test: true })).toMatchObject({ passed: true, failures: [] });
  });

  it("an invented run, a bare label, another task's run or a Library id alone is never proof", async () => {
    await job(crewTask, "reported", EXEC);
    const invented = await file(crewTask, "ops-health-action-plan", FULL_REPORT, [{ kind: "run", ref: `oracle:${WORKER}:made-up-execution` }]);
    expect(await sourcesDetail(invented)).toMatch(/Unverifiable evidence/);
    expect(await failed(await file(crewTask, "ops-health-action-plan", FULL_REPORT, [{ kind: "run", ref: "trust me" }]))).toContain("sources");
    expect(await failed(await file(crewTask, "ops-health-action-plan", FULL_REPORT, [LIBRARY]))).toContain("sources");
    const other = await task("other", "operations.cloud_review", "operational-readiness");
    expect(await failed(await file(other, "operational-readiness", FULL_REPORT, [RUN]))).toContain("sources");
  });

  it("no evidence at all reads as missing evidence, not as a quality failure", async () => {
    await job(crewTask, "reported", EXEC);
    const id = await file(crewTask, "ops-health-action-plan", FULL_REPORT, []);
    const f = await failed(id);
    expect(f).toEqual(expect.arrayContaining(["evidence-listed", "sources"]));
    expect(f).not.toEqual(expect.arrayContaining(["labelled-figures"]));
    expect(await sourcesDetail(id)).toMatch(/Missing evidence/);
  });

  it("the executive report of an operations-only mission may cite its own mission once a step's job reported", async () => {
    const REPORT = `${FULL_REPORT}\nNext step: review the plan in Mission Control.`;
    const self = { kind: "task", ref: `mission:${missionId}` };
    expect(await failed(await file(reportTask, "executive-report", REPORT, [self]))).toContain("sources"); // no reported job yet
    await job(crewTask, "reported", EXEC);
    expect(await failed(await file(reportTask, "executive-report", REPORT, [self]))).not.toContain("sources");
    // Another mission's id is not its provenance.
    expect(await failed(await file(reportTask, "executive-report", REPORT, [{ kind: "task", ref: "mission:00000000-0000-4000-8000-000000000000" }]))).toContain("sources");
  });

  it("a mixed mission (research plus operations) keeps the https rule for its report", async () => {
    await task("market", "research.market", "market-research");
    await job(crewTask, "reported", EXEC);
    const id = await file(reportTask, "executive-report", FULL_REPORT, [{ kind: "task", ref: `mission:${missionId}` }]);
    expect(await failed(id)).toContain("sources");
    expect(await sourcesDetail(id)).toMatch(/https source/);
  });
});
