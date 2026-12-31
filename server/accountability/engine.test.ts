import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../data/db";
import { accountabilityQueues, checkOnArrival, decideGoalLink, defaultReviewerContext, proposeGoalLink, recordMeasurement, recordVerdict, requestReview, reviewsOf } from "./engine";
import { deliverableStage } from "../../src/accountability/lifecycle";
import { accountabilityRoute } from "./routes";
import { missionReceiptOf, missionReviews } from "../missions/engine";

// The accountability engine against a real PostgreSQL (PGlite running every migration up to 0022).
// Every row here is a CONTROLLED FIXTURE (practice data, test = true where the table has the flag),
// never production evidence.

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
beforeAll(async () => {
  pg = new PGlite();
  db = pgliteDb(pg, pg);
});
afterAll(async () => {
  await pg.close();
});

const COSTING = [
  "Computed by Atlas from the inputs below (code, not the model):",
  "Practice planner pack (Etsy): price $19.00, fees $3.00 a sale (Etsy transaction fee 6.5% [S1]; Etsy payment processing (US) 3% + $0.25 [S1]; Refund/chargeback allowance 5% [assumption]), delivery $0.00, net $16.00 a sale (84% margin). Start-up $0.20 (listing). Break-even 1 sale. 90 days [assumption]: conservative 1 sales, revenue $19.00, profit $15.80; baseline 3 sales, revenue $57.00, profit $47.78; optimistic 8 sales, revenue $152.00, profit $127.76.",
  "Recommendation: validate demand before any spend. Confidence: low. 3 checked sources.",
].join("\n");
const ANDRE = "benjaire-ops-monitor";
const MARCUS = "trade-desk";
const SOFIA = "commerce-operations-manager";
const EVIDENCE = JSON.stringify([{ kind: "n8n_execution", ref: "1" }, { kind: "url", ref: "https://example.com/fees" }]);
const FACT_OK = JSON.stringify({ verified: true, factCheck: { checked: 2, supported: 2, unclear: 0, unsupported: [] } });

let missionId: string;
let taskId: string;
let goalId: string;

async function submit(version: number, summary = COSTING, evidence = EVIDENCE): Promise<string> {
  const [d] = await db.query<{ id: string }>(
    `INSERT INTO atlas.mission_deliverables (mission_id, task_id, deliverable_key, version, title, format, summary, evidence, verified, verification, dry_run, created_by, kind, content_sha256)
     VALUES ($1, $2, 'unit-economics', $3, 'Unit economics', 'md', $4, $5, false, $6, false, $7, 'financial_analysis', $8) RETURNING id`,
    [missionId, taskId, version, summary, evidence, FACT_OK, ANDRE, "b".repeat(64)],
  );
  return d.id;
}

beforeEach(async () => {
  await pg.exec("DROP SCHEMA IF EXISTS atlas CASCADE");
  for (const f of MIGRATIONS) await pg.exec(readFileSync(new URL(f, dir), "utf8"));
  [{ id: goalId }] = await db.query<{ id: string }>(`INSERT INTO atlas.goals (code, title, area, status, origin, created_by, updated_by) VALUES ('LS-004', 'Practice goal', 'business', 'active', 'owner', 'test', 'test') RETURNING id`);
  [{ id: missionId }] = await db.query<{ id: string }>(
    `INSERT INTO atlas.missions (title, objective, sponsor, mode, budget_usd, correlation_id, created_by, state) VALUES ('Practice mission', 'Practice objective for tests', 'owner', 'live', 3, 'corr-practice-1', 'test', 'RUNNING') RETURNING id`,
  );
  [{ id: taskId }] = await db.query<{ id: string }>(
    `INSERT INTO atlas.mission_tasks (mission_id, plan_key, title, kind, department, work, agent_id, deliverables, acceptance, state, work_class, accountable_manager)
     VALUES ($1, 'economics', 'Model economics', 'work', 'business_operations', 'business.profitability', $2, '["unit-economics"]', '["Break-even against the goal"]', 'completed', 'strategic', $3) RETURNING id`,
    [missionId, ANDRE, SOFIA],
  );
});

const ctx = defaultReviewerContext();

describe("accountability engine (controlled fixtures)", () => {
  it("registers a submitted deliverable and assigns independent reviewers, once", async () => {
    const id = await submit(1);
    const first = await requestReview(db, id, ctx, { test: true });
    expect(first.assignments.map((a) => a.reviewer)).toEqual([MARCUS, SOFIA]);
    await requestReview(db, id, ctx, { test: true }); // duplicate event
    const rows = await db.query(`SELECT reviewer FROM atlas.deliverable_reviews WHERE verdict = 'assigned'`);
    expect(rows).toHaveLength(2);
    const events = await db.query(`SELECT kind FROM atlas.accountability_events ORDER BY id`);
    expect(events.map((e) => (e as { kind: string }).kind)).toEqual(["deliverable_submitted", "review_requested"]);
  });

  it("prevents self-approval in the engine and in the database", async () => {
    const id = await submit(1);
    await requestReview(db, id, ctx, { test: true });
    await expect(recordVerdict(db, { deliverableId: id, lens: "financial", reviewer: ANDRE, verdict: "passed", findings: [], evidence: [{ kind: "url", ref: "x" }], method: "agent", idempotencyKey: "verdict-self-1", test: true })).rejects.toThrow(/own work/);
    await expect(db.query(`INSERT INTO atlas.deliverable_reviews (deliverable_id, mission_id, lens, reviewer, verdict, method, idempotency_key, correlation_id) VALUES ($1, $2, 'financial', $3, 'assigned', 'rules', 'self-raw-1', 'corr-practice-1')`, [id, missionId, ANDRE])).rejects.toThrow(/own deliverable/);
  });

  it("requires evidence and the deterministic gate to pass", async () => {
    const id = await submit(1);
    await requestReview(db, id, ctx, { test: true });
    await expect(recordVerdict(db, { deliverableId: id, lens: "financial", reviewer: MARCUS, verdict: "passed", findings: [], evidence: [], method: "agent", idempotencyKey: "verdict-noev-1", test: true })).rejects.toThrow(/evidence/);
    const bad = await submit(2, COSTING.replace("profit $47.78", "profit $60.00"));
    const r = await requestReview(db, bad, ctx, { test: true });
    expect(r.returned).toBe(true);
    expect(r.checks.failures.map((f) => f.id)).toContain("calculations");
    // Even Khaneil can't pass a version whose figures don't recompute.
    await expect(recordVerdict(db, { deliverableId: bad, lens: "financial", reviewer: "owner", verdict: "passed", findings: [], evidence: [{ kind: "recompute", ref: "costing" }], method: "owner", idempotencyKey: "verdict-bad-1", test: true })).rejects.toThrow(/accuracy calculations/);
  });

  it("a rejection opens a remediation task; the revised version keeps the first one's history", async () => {
    const v1 = await submit(1);
    await requestReview(db, v1, ctx, { test: true });
    const sent = await recordVerdict(db, { deliverableId: v1, lens: "financial", reviewer: MARCUS, verdict: "changes_required", findings: [{ finding: "Shop setup fee not costed", severity: "medium", remediation: "Add it or state the shop exists" }], evidence: [{ kind: "url", ref: "https://example.com/fees" }], method: "agent", idempotencyKey: "verdict-cr-1", test: true });
    expect(sent.remediationTaskId).toBeTruthy();
    const [task] = await db.query<{ title: string; description: string }>(`SELECT title, description FROM atlas.tasks WHERE id = $1`, [sent.remediationTaskId]);
    expect(task.description).toMatch(/Shop setup fee/);
    const again = await recordVerdict(db, { deliverableId: v1, lens: "financial", reviewer: MARCUS, verdict: "changes_required", findings: [{ finding: "dup", severity: "low" }], evidence: [], method: "agent", idempotencyKey: "verdict-cr-1", test: true });
    expect(again.duplicate).toBe(true);

    const v2 = await submit(2);
    await requestReview(db, v2, ctx, { test: true });
    await recordVerdict(db, { deliverableId: v2, lens: "financial", reviewer: MARCUS, verdict: "passed", findings: [], evidence: [{ kind: "recompute", ref: "costing" }], method: "agent", idempotencyKey: "verdict-p-1", test: true });
    await recordVerdict(db, { deliverableId: v2, lens: "commercial", reviewer: "owner", verdict: "passed", findings: [], evidence: [{ kind: "read", ref: "unit-economics@2" }], method: "owner", idempotencyKey: "verdict-p-2", test: true });
    const history = await reviewsOf(db, missionId);
    expect(history.filter((r) => r.version === 1).map((r) => r.verdict)).toContain("changes_required");
    const facts = history.map((r) => ({ deliverableKey: r.deliverable_key, version: r.version, reviewer: r.reviewer, verdict: r.verdict, counts: r.checks_passed }));
    // Sofia was assigned the commercial lens; Khaneil's owner review stands in for her.
    expect(deliverableStage({ key: "unit-economics", version: 1, createdBy: ANDRE, dryRun: false }, facts, [MARCUS], 2, false)).toBe("SUPERSEDED");
    expect(deliverableStage({ key: "unit-economics", version: 2, createdBy: ANDRE, dryRun: false }, facts, [MARCUS, "owner"], 2, false)).toBe("VERIFIED");
  });

  it("a deliverable that fails the gate goes straight back to its author with the fixes", async () => {
    const id = await submit(1, COSTING, JSON.stringify([{ kind: "n8n_execution", ref: "1" }]));
    const r = await requestReview(db, id, ctx, { test: true });
    expect(r.returned).toBe(true);
    expect(r.assignments).toEqual([]);
    const [task] = await db.query<{ description: string }>(`SELECT description FROM atlas.tasks WHERE id = $1`, [r.remediationTaskId]);
    expect(task.description).toMatch(/https source/);
    await expect(db.query(`INSERT INTO atlas.deliverable_reviews (deliverable_id, mission_id, lens, reviewer, verdict, checks_passed, evidence, method, idempotency_key, correlation_id) VALUES ($1, $2, 'financial', 'atlas-rules', 'passed', true, '[{"kind":"x","ref":"y"}]', 'rules', 'rules-pass-1', 'corr-practice-1')`, [id, missionId])).rejects.toThrow();
  });

  it("the free check on arrival records a failure without assigning anyone or opening a Task Center item", async () => {
    const bad = await submit(1, COSTING, JSON.stringify([{ kind: "n8n_execution", ref: "1" }]));
    const first = await checkOnArrival(db, bad, { test: true });
    expect(first).toMatchObject({ checked: true, passed: false });
    expect(first.failures.length).toBeGreaterThan(0);
    await checkOnArrival(db, bad, { test: true }); // a repeat changes nothing
    const rows = await db.query<{ reviewer: string; verdict: string; remediation_task_id: string | null }>(`SELECT reviewer, verdict, remediation_task_id FROM atlas.deliverable_reviews`);
    expect(rows).toEqual([{ reviewer: "atlas-rules", verdict: "verification_failed", remediation_task_id: null }]);
    expect(await db.query(`SELECT id FROM atlas.tasks`)).toEqual([]);
    // A review started by hand later keeps the same gate verdict, not a second one.
    await requestReview(db, bad, ctx, { test: true });
    expect(await db.query(`SELECT id FROM atlas.deliverable_reviews`)).toHaveLength(1);
  });

  it("the free check records nothing for work that passes, and skips dry runs", async () => {
    const good = await submit(1);
    expect(await checkOnArrival(db, good, { test: true })).toEqual({ checked: true, passed: true, failures: [] });
    const [{ id: dry }] = await db.query<{ id: string }>(
      `INSERT INTO atlas.mission_deliverables (mission_id, task_id, deliverable_key, version, title, format, summary, evidence, verified, verification, dry_run, created_by)
       VALUES ($1, $2, 'unit-economics', 2, 'Unit economics', 'md', 'Dry run placeholder', '[]', false, '{}', true, $3) RETURNING id`,
      [missionId, taskId, ANDRE],
    );
    expect(await checkOnArrival(db, dry, { test: true })).toMatchObject({ checked: false });
    expect(await db.query(`SELECT id FROM atlas.deliverable_reviews`)).toEqual([]);
    expect(await db.query(`SELECT id FROM atlas.tasks`)).toEqual([]);
  });

  it("only an assigned reviewer records a verdict", async () => {
    const id = await submit(1);
    await requestReview(db, id, ctx, { test: true });
    await expect(recordVerdict(db, { deliverableId: id, lens: "financial", reviewer: "soc-detection-lead", verdict: "passed", findings: [], evidence: [{ kind: "x", ref: "y" }], method: "agent", idempotencyKey: "verdict-na-1", test: true })).rejects.toThrow(/assigned/);
  });

  it("only Khaneil links a mission to a goal; the link is proposed first", async () => {
    const p = await proposeGoalLink(db, missionId, goalId, "accountability-engine", "Mission models economics for first revenue.", [{ kind: "template", ref: "PASSION-001" }]);
    let [m] = await db.query<{ goal_id: string | null }>(`SELECT goal_id FROM atlas.missions WHERE id = $1`, [missionId]);
    expect(m.goal_id).toBeNull();
    await expect(decideGoalLink(db, p.id, ANDRE, true, "x")).rejects.toThrow(/Only Khaneil/);
    await decideGoalLink(db, p.id, "owner", true, "Approved in thread");
    [m] = await db.query<{ goal_id: string | null }>(`SELECT goal_id FROM atlas.missions WHERE id = $1`, [missionId]);
    expect(m.goal_id).toBe(goalId);
  });

  it("missing revenue evidence stays unavailable; outcomes aren't counted twice", async () => {
    const base = { category: "commercial" as const, metric: "revenue_reconciled_usd", source: "atlas.commerce_payments", periodStart: "2026-12-01T00:00:00Z", periodEnd: "2026-12-17T00:00:00Z", method: "sum of verified payments", measuredBy: "atlas-health-monitor", test: true };
    const a = await recordMeasurement(db, { ...base, value: null, status: "unavailable", confidence: "none", idempotencyKey: "rev:dec:1" });
    const b = await recordMeasurement(db, { ...base, value: null, status: "unavailable", confidence: "none", idempotencyKey: "rev:dec:1" });
    expect(a.duplicate).toBe(false);
    expect(b.duplicate).toBe(true);
    await expect(recordMeasurement(db, { ...base, value: 19, status: "measured", confidence: "low", source: "atlas.mission_deliverables", idempotencyKey: "rev:dec:2" })).rejects.toThrow(/reconciled/);
    await expect(db.query(`INSERT INTO atlas.outcome_measurements (category, metric, value, value_status, source, period_start, period_end, method, confidence, measured_by, idempotency_key) VALUES ('commercial', 'revenue_reconciled_usd', 19, 'measured', 'n8n', now() - interval '1 day', now(), 'model said so', 'low', 'x', 'raw-rev-1')`)).rejects.toThrow();
  });

  it("the queues show what needs action, and a completed task isn't a verified outcome", async () => {
    const id = await submit(1);
    await requestReview(db, id, ctx, { test: true });
    const q = await accountabilityQueues(db, true);
    expect(q.awaitingReview).toHaveLength(2);
    expect(q.completedUnverified).toHaveLength(1);
    expect(q.missionsWithoutGoal).toHaveLength(1);
  });

  it("routes: queues read, owner verdicts checked on the server", async () => {
    const id = await submit(1);
    const r = await accountabilityRoute(db, "POST", ["accountability", "review"], { deliverableId: id });
    expect(r.status).toBe(200);
    const q = await (await accountabilityRoute(db, "GET", ["accountability"], {})).json();
    expect(q.awaitingReview).toHaveLength(2);
    const bad = await accountabilityRoute(db, "POST", ["accountability", "verdict"], { deliverableId: id, lens: "financial", verdict: "passed", evidence: [] });
    expect(bad.status).toBe(403);
    const ok = await accountabilityRoute(db, "POST", ["accountability", "verdict"], { deliverableId: id, lens: "financial", verdict: "passed", evidence: [{ kind: "recompute", ref: "costing" }] });
    expect(ok.status).toBe(200);
  });
});

describe("Mission Receipt reads the independent reviews (controlled fixtures)", () => {
  it("counts a review that sent the latest version back, leaves test rows out, and so never calls the mission successful", async () => {
    const v1 = await submit(1);
    await requestReview(db, v1, ctx, { test: true });
    const back = { deliverableId: v1, lens: "financial" as const, reviewer: MARCUS, verdict: "changes_required" as const, findings: [{ finding: "Shop setup fee not costed", severity: "medium" as const, remediation: "Add it" }], evidence: [{ kind: "url", ref: "https://example.com/fees" }], method: "agent" as const };
    await recordVerdict(db, { ...back, idempotencyKey: "receipt-test-row-1", test: true });
    expect(await missionReviews(db, missionId)).toEqual([]);
    await recordVerdict(db, { ...back, idempotencyKey: "receipt-real-row-1", test: false });
    const reviews = await missionReviews(db, missionId);
    expect(reviews.map((r) => [r.deliverableKey, r.version, r.verdict])).toEqual([["unit-economics", 1, "changes_required"]]);
    await db.query("UPDATE atlas.missions SET state = 'COMPLETED', completed_at = now() WHERE id = $1", [missionId]);
    const receipt = await missionReceiptOf(db, missionId);
    expect(receipt.verification.reviews.failed).toBe(1);
    expect(receipt.outcome).toBe("unverified");
    expect(receipt.reasons).toContain("1 independent review sent work back.");
  });
});

describe("workforce mission scorecard route (ATLAS-AUTO-002, controlled fixtures)", () => {
  it("scores agents from mission records: completed work with an unverified deliverable stays at L1", async () => {
    await submit(1);
    await db.query(`INSERT INTO atlas.mission_events (mission_id, task_id, kind, actor, detail) VALUES ($1, $2, 'message.completion_report', $3, 'Done')`, [missionId, taskId, ANDRE]);
    const res = await accountabilityRoute(db, "GET", ["accountability", "workforce"], {});
    expect(res.status).toBe(200);
    const body = (await res.json()) as { metrics: { liveMissionsFinished: number; verifiedMissions: number }; agents: { facts: { agentId: string; liveTasks: number; liveCompleted: number; deliverables: number; deliverablesVerified: number; reports: number }; autonomy: { level: number }; scores: Record<string, number | null> }[] };
    // The mission is still running and nothing is verified: no finished or verified mission.
    expect(body.metrics).toMatchObject({ liveMissionsFinished: 0, verifiedMissions: 0 });
    // The 18 professional agents only: no skills, automations or retired entries.
    expect(body.agents).toHaveLength(18);
    const andre = body.agents.find((a) => a.facts.agentId === ANDRE)!;
    expect(andre.facts).toMatchObject({ liveTasks: 1, liveCompleted: 1, deliverables: 1, deliverablesVerified: 0, reports: 1 });
    expect(andre.autonomy.level).toBe(1);
    expect(andre.scores.mission_execution).toBe(50);
    // An agent with no records has nothing scored.
    const marcus = body.agents.find((a) => a.facts.agentId === MARCUS)!;
    expect(Object.values(marcus.scores).every((v) => v === null)).toBe(true);
  });

  it("credits owned automation runs, independently graded exams and measured outcomes to their agent", async () => {
    await submit(1);
    await db.query("INSERT INTO atlas.agent_runs (agent_id, idempotency_key, status, started_at) VALUES ('andre-daily-check', 'wf-run-1', 'succeeded', now()), ('andre-daily-check', 'wf-run-2', 'failed', now())");
    await db.query(`INSERT INTO atlas.academy_assessments (agent_id, competency_id, competency_version, scenario_id, level, mode, answer, checks, score, pass, grader, idempotency_key) VALUES ($1, 'x-comp', '1.0.0', 'x-scn', 1, 'baseline', '{}', '[]', 0.8, true, 'rules', 'wf-acad-1')`, [ANDRE]);
    await db.query(`INSERT INTO atlas.outcome_measurements (category, metric, value, value_status, source, period_start, period_end, method, confidence, attribution, measured_by, idempotency_key) VALUES ('operational', 'tasks_completed', 3, 'measured', 'atlas', now() - interval '1 day', now(), 'counted rows', 'high', $1, 'atlas', 'wf-out-1')`, [JSON.stringify({ [ANDRE]: 1 })]);
    const roster = async () => [{ id: "andre-daily-check", name: "Daily check", status: "active", projectId: "benjaire", ownedBy: ANDRE }];
    const res = await accountabilityRoute(db, "GET", ["accountability", "workforce"], {}, roster);
    const body = (await res.json()) as { method: string; limitations: string[]; agents: { facts: { agentId: string }; scores: Record<string, number | null> }[] };
    expect(body.method).toBe("atlas-auto002@2");
    expect(body.limitations).toEqual([]);
    const andre = body.agents.find((a) => a.facts.agentId === ANDRE)!;
    // One of two owned runs succeeded; the exam was graded by rules, not by Andre.
    expect(andre.scores.reliability).toBe(50);
    expect(andre.scores.reasoning).toBe(80);
    // Without the catalog, owned runs are not guessed, and the answer says so.
    const blind = (await (await accountabilityRoute(db, "GET", ["accountability", "workforce"], {}, async () => { throw new Error("offline"); })).json()) as { limitations: string[]; agents: { facts: { agentId: string }; scores: Record<string, number | null> }[] };
    expect(blind.limitations).toHaveLength(1);
    expect(blind.agents.find((a) => a.facts.agentId === ANDRE)!.scores.reliability).not.toBe(50);
  });
});
