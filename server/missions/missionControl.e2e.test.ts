import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../data/db";
import { rosterFromFiles } from "../executive/roster";
import { acceptMission, advance, createMission, missionDeliverables, missionEvents, missionHandoffs, missionReceiptOf, missionView, missionViews, receiveMessage, startMission, type Deps } from "./engine";
import { SCHEMA_VERSION } from "../../src/missions/protocol";
import { DEFAULT_SETTINGS } from "../../src/intelligenceCore/autonomy";
import { missionBody, newConversation, respond, type Context } from "../../src/intelligenceCore/conversation";
import { checkResult } from "../../src/intelligenceCore/resultCheck";
import { missionOutcome } from "../../src/missions/outcome";
import type { IngestBody } from "../../src/library/model";
import { fileMissionReport, missionReportFile, missionReportKey } from "./libraryFiling";
import { forOwner } from "./api";

// The Mission Control vertical slice end to end, against the real missions engine on PostgreSQL
// (PGlite, migrations 0001-0005): plain words -> intent -> plan with agents -> the exact body the
// palette sends -> the engine's own approval -> start -> dispatch to a mock orchestrator (never n8n
// or the network here) -> n8n-shaped completion reports -> validated result. The one thing this
// can't prove is the real n8n run; that is the first live mission on the hosted page.

const MIG = (f: string) => readFileSync(new URL(`../../db/migrations/${f}`, import.meta.url), "utf8");
const catalogDir = new URL("../../catalog/", import.meta.url).pathname;
const ROSTER = rosterFromFiles(Object.fromEntries(readdirSync(catalogDir).filter((f) => f.endsWith(".yaml")).map((f) => [f, readFileSync(join(catalogDir, f), "utf8")])));
const OWNER = "khaneil@example.com";
const NOW = Date.parse("2026-11-30T21:00:00Z");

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
  for (const f of ["0001_atlas_core.sql", "0002_executive.sql", "0003_agent_memory.sql", "0004_engineering.sql", "0005_missions.sql", "0006_departments.sql"]) await pg.exec(MIG(f));
});

type Sent = { task_key: string; department: string; nonce: string; idempotency_key: string; attempt: number; task_id: string; agent_id: string; mission_id: string; correlation_id: string };

function deps() {
  const sent: Sent[] = [];
  const d: Deps = {
    db,
    roster: async () => ROSTER,
    stop: async () => null,
    now: () => NOW,
    live: true,
    adapter: { configured: true, dispatch: async (e: Sent) => (sent.push(e), { state: "accepted" as const }) } as unknown as Deps["adapter"],
  };
  return { d, sent };
}
const approvePending = () => db.query("UPDATE atlas.approvals SET status = 'approved', reviewer = $1, decided_at = now() WHERE status = 'pending' RETURNING id", [OWNER]);

const ctx: Context = {
  state: null,
  missions: [],
  site: { reachable: true, live: true, orchestrator: true, emergencyStop: null },
  index: { agents: [], missions: [], workflows: [] },
  settings: DEFAULT_SETTINGS,
  now: NOW,
};

async function detail(id: string) {
  return { mission: await missionView(db, id), events: await missionEvents(db, id), handoffs: await missionHandoffs(db, id), deliverables: await missionDeliverables(db, id) };
}

/** Plain words to a live mission that has dispatched its Business Operations work. */
async function sendFromConversation() {
  const conv = respond(newConversation("research", NOW), "Research the market and competitors for a reporting tool for small agencies, under $1.50", "research", ctx);
  const draft = conv.draft!;
  expect(draft.mode).toBe("live");
  expect(draft.check.ok).toBe(true);
  const { d, sent } = deps();
  const m = await createMission(d, missionBody(draft, draft.check.engineAutonomy, { noGoalReason: "it is a test mission for the engine." }), OWNER);
  // The engine re-plans the same words with the same planner: the plan Khaneil saw is the plan approved.
  expect(m.plan!.tasks.map((t) => [t.key, t.agentId, t.dependsOn])).toEqual(draft.plan.tasks.map((t) => [t.key, t.agentId, t.dependsOn]));
  expect(m.state).toBe("AWAITING_APPROVAL");
  expect(m.mode).toBe("live");
  expect(m.autonomy).toBe(2);
  expect(checkResult(await detail(m.id)).status).toBe("pending");
  await approvePending();
  await advance(d, m.id);
  await startMission(d, m.id, OWNER);
  for (let n = 0; n < 6; n++) {
    await approvePending();
    await advance(d, m.id);
  }
  return { m, d, sent };
}

function report(e: Sent, deliverables: string[], over: Record<string, unknown> = {}) {
  return {
    schema_version: SCHEMA_VERSION,
    message_id: `n8n-${e.task_key}-${e.attempt}`,
    mission_id: e.mission_id,
    task_id: e.task_id,
    source_department: e.department,
    source_agent: e.agent_id,
    target_department: "agent_operations",
    target_agent: "agent-operations-lead",
    message_type: "completion_report",
    objective: e.task_key,
    status: "completed",
    summary: `Sourced ${e.task_key} for a reporting tool for small agencies.`,
    findings: ["Three established competitors price per client seat.", "Agencies ask for white-label PDF reports."],
    deliverable_ids: deliverables,
    evidence_refs: [
      { kind: "url", ref: "https://example.com/agency-reporting-market", title: "Agency reporting market" },
      { kind: "n8n_execution", ref: `12${e.attempt}0` },
    ],
    dependencies: [],
    approval_required: false,
    correlation_id: e.correlation_id,
    attempt: e.attempt,
    idempotency_key: e.idempotency_key,
    nonce: e.nonce,
    execution_id: `12${e.attempt}0`,
    cost_usd: 0.14,
    fact_check: { checked: 2, supported: 2, unsupported: [], unclear: 0 },
    dry_run: false,
    sent_at: new Date(NOW).toISOString(),
    ...over,
  };
}

async function finish(m: { id: string }, d: Deps, sent: Sent[], over: (e: Sent) => Record<string, unknown> = () => ({}), accept = true) {
  for (let round = 0; round < 6; round++) {
    const v = await missionView(db, m.id);
    if (["REVIEW", "COMPLETED", "FAILED", "BLOCKED"].includes(v.state)) break;
    for (const e of sent.splice(0)) {
      const want = v.plan!.tasks.find((x) => x.key === e.task_key)!.deliverables;
      const r = await receiveMessage(d, report(e, want, over(e)), { role: "agent" });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    }
    await approvePending();
    await advance(d, m.id);
  }
  const v = await missionView(db, m.id);
  if (accept && v.state === "REVIEW") await acceptMission(d, m.id, OWNER);
}

describe("Mission Control vertical slice", () => {
  it("goes from plain words to a validated live result through the real engine", async () => {
    const { m, d, sent } = await sendFromConversation();
    expect(sent.length).toBeGreaterThan(0);
    expect(new Set(sent.map((e) => e.agent_id))).toEqual(new Set(["benjaire-product-lab"]));
    expect(checkResult(await detail(m.id)).status).toBe("running");
    await finish(m, d, sent);
    const dd = await detail(m.id);
    const r = checkResult(dd);
    expect(r.checks.filter((c) => !c.ok)).toEqual([]);
    expect(r.status).toBe("validated");
    expect(r.executions.length).toBe(2);
    expect(dd.mission.spentUsd).toBeCloseTo(0.28);
    // The Mission Receipt reads the same records: accepted, every step ran in n8n, sourced and checked.
    const receipt = await missionReceiptOf(db, m.id);
    expect(receipt.outcome).toBe("successful");
    expect(receipt.actions.filter((a) => a.tool === "n8n").map((a) => a.executionId)).toEqual(r.executions.map((x) => x.id));
    expect(receipt.agents.map((a) => a.id).sort()).toEqual(["agent-operations-lead", "benjaire-product-lab"]);
    expect(receipt.actions.find((a) => a.agentId === "agent-operations-lead")?.tool).toBe("atlas");
    expect(receipt.resources.spentUsd).toBeCloseTo(0.28);
    const n8nTasks = new Set(dd.mission.tasks.filter((t) => t.externalExecutionId).map((t) => t.key));
    const sourced = receipt.evidence.filter((x) => receipt.actions.some((a) => n8nTasks.has(a.task) && a.deliverables.includes(x.deliverable)));
    expect(sourced.length).toBeGreaterThan(0);
    expect(sourced.every((x) => x.verified && x.refs.some((e) => e.kind === "url"))).toBe(true);
    expect(receipt.impact.measured).toBe(false);
  });

  it("files one mission report in the Library after acceptance and the outcome card opens that document", async () => {
    const { m, d, sent } = await sendFromConversation();
    await finish(m, d, sent);
    const calls: IngestBody[] = [];
    const ingest = async (_env: unknown, body: IngestBody) => (calls.push(body), [{ artifact: body.artifacts[0]!.id, outputId: "out_0123456789abcdef0123", version: 1, storage: "saved" as const }]);
    const env = { LIVE: {} as never };
    expect(await fileMissionReport(env, db, m.id, new Map(), { ingest })).toEqual({ outputId: "out_0123456789abcdef0123" });
    const body = calls[0]!;
    const view = await missionView(db, m.id);
    // Provenance ties the file to this mission, and it keeps one history per mission.
    expect(body.source).toMatchObject({ mission: view.code, via: "mission", agent: view.coordinator });
    expect(body.artifacts[0]).toMatchObject({ mime: "text/markdown", category: "reports", outputKey: missionReportKey(view.code) });
    const text = body.artifacts[0]!.text!;
    // Every line comes from the stored records: each deliverable, its verdict and its sources.
    for (const x of (await detail(m.id)).deliverables) expect(text).toContain(x.title);
    expect(text).toContain("Verified by Atlas");
    expect(text).toContain("https://example.com/agency-reporting-market");
    const dd = await detail(m.id);
    expect(dd.events.filter((e) => e.kind === "mission.filed").map((e) => e.detail)).toEqual(["out_0123456789abcdef0123"]);
    const o = missionOutcome(await missionReceiptOf(db, m.id), dd.deliverables, NOW, dd.events);
    expect(o.report?.id).toBe("out_0123456789abcdef0123");
    // Filing again (a retry) records nothing new.
    await fileMissionReport(env, db, m.id, new Map(), { ingest });
    expect((await detail(m.id)).events.filter((e) => e.kind === "mission.filed").length).toBe(1);
  });

  it("files the report when Khaneil accepts through the mission route, and only then", async () => {
    const { m, d, sent } = await sendFromConversation();
    await finish(m, d, sent, () => ({}), false);
    expect((await missionView(db, m.id)).state).toBe("REVIEW");
    const filed: string[] = [];
    const seams = { db, roster: d.roster, stop: d.stop, ceiling: async () => DEFAULT_SETTINGS, now: d.now, adapter: d.adapter, live: true, fileReport: (async (_e: unknown, _db: unknown, id: string) => (filed.push(id), { outputId: "out_0123456789abcdef0123" })) as never };
    const req = (action: string) => new Request(`https://atlas.test/api/missions/${m.id}/${action}`, { method: "POST", body: "{}", headers: { "cf-access-authenticated-user-email": OWNER } });
    const paused = await forOwner(req("pause"), {}, `${m.id}/pause`, seams);
    expect(paused.status).toBeGreaterThanOrEqual(400);
    expect(filed).toEqual([]);
    const ok = await forOwner(req("accept"), {}, `${m.id}/accept`, seams);
    expect(ok.status, await ok.clone().text()).toBe(200);
    expect((await missionView(db, m.id)).state).toBe("COMPLETED");
    expect(filed).toEqual([m.id]);
    // A filing failure never undoes the acceptance.
    const broken = { ...seams, fileReport: (async () => { throw new Error("Library down"); }) as never };
    const again = await forOwner(req("accept"), {}, `${m.id}/accept`, broken);
    expect((await missionView(db, m.id)).state).toBe("COMPLETED");
    expect(again.status).not.toBe(500);
  });

  it("never files a report for a dry run, an unaccepted mission, or when the Library is not bound", async () => {
    const { m, d, sent } = await sendFromConversation();
    const ingest = async () => {
      throw new Error("must not ingest");
    };
    // Still running: not accepted yet.
    expect(await fileMissionReport({ LIVE: {} as never }, db, m.id, new Map(), { ingest })).toMatchObject({ skipped: expect.any(String) });
    await finish(m, d, sent);
    expect(await fileMissionReport({}, db, m.id, new Map(), { ingest })).toEqual({ skipped: "The Library isn't bound on the site (LIVE)." });
    const dd = await detail(m.id);
    const receipt = await missionReceiptOf(db, m.id);
    expect(missionReportFile({ ...dd, mission: { ...dd.mission, mode: "dry_run" } }, receipt)).toBeNull();
    expect(missionReportFile({ ...dd, deliverables: dd.deliverables.map((x) => ({ ...x, dryRun: true })) }, receipt)).toBeNull();
    // A dry run's outcome never shows a filed report, even if a stray event names one.
    const fake = [{ kind: "mission.filed", detail: "out_0123456789abcdef0123", at: new Date(NOW).toISOString() }];
    expect(missionOutcome({ ...receipt, mode: "dry_run" }, dd.deliverables, NOW, fake).report).toBeNull();
    expect(missionOutcome(receipt, dd.deliverables, NOW, [{ ...fake[0]!, detail: "not-a-library-id" }]).report).toBeNull();
  });

  it("records reported model calls and tokens next to the estimated cost in the event log", async () => {
    const { m, d, sent } = await sendFromConversation();
    await finish(m, d, sent, () => ({ model_calls: 1, input_tokens: 3200, output_tokens: 900 }));
    const usage = (await detail(m.id)).events.filter((e) => e.kind === "task.usage");
    expect(usage.length).toBe(2);
    const u = JSON.parse(usage[0].detail!);
    expect(u).toMatchObject({ model_calls: 1, input_tokens: 3200, output_tokens: 900, cost_usd: 0.14 });
    expect(u.estimated_max_usd).toBeGreaterThan(0);
  });

  it("keeps sourced results unverified when the fact check is missing or finds an unsupported claim", async () => {
    const { m, d, sent } = await sendFromConversation();
    await finish(m, d, sent, (e) => ({
      fact_check: e.task_key === "market" ? undefined : { checked: 2, supported: 1, unsupported: ["Three competitors price per seat."], unclear: 0 },
    }));
    const dd = await detail(m.id);
    expect(dd.deliverables.every((x: { verified: boolean }) => !x.verified)).toBe(true);
    expect(checkResult(dd).status).not.toBe("validated");
    const receipt = await missionReceiptOf(db, m.id);
    expect(receipt.outcome).toBe("unverified");
    expect(receipt.reasons.join(" ")).toMatch(/Deliverables verified by Atlas: Not verified/);
  });

  it("does not validate a result whose reports carry no outside evidence", async () => {
    const { m, d, sent } = await sendFromConversation();
    await finish(m, d, sent, (e) => ({ evidence_refs: [{ kind: "n8n_execution", ref: `12${e.attempt}0` }] }));
    const r = checkResult(await detail(m.id));
    expect(r.status).not.toBe("validated");
  });
});

describe("Atlas's free rules check on live deliverables (Khaneil's pick, 2026-12-31)", () => {
  // Only the tables the check writes (0022 and what it references), so the rest of the engine runs as above.
  const withAccountability = async () => {
    for (const f of ["0007_life_strategy.sql", "0010_decision_journal.sql", "0012_outcome_evaluations.sql", "0016_strategic_foundation.sql", "0017_decisions_actions.sql", "0022_accountability.sql"]) await pg.exec(MIG(f));
  };

  it("records a failed check on the deliverable without opening Task Center items or blocking acceptance", async () => {
    await withAccountability();
    const { m, d, sent } = await sendFromConversation();
    await finish(m, d, sent, (e) => ({ evidence_refs: [{ kind: "n8n_execution", ref: `12${e.attempt}0` }] }));
    const rules = await db.query<{ reviewer: string; verdict: string; remediation_task_id: string | null }>(
      "SELECT reviewer, verdict, remediation_task_id FROM atlas.deliverable_reviews WHERE mission_id = $1",
      [m.id],
    );
    expect(rules.length).toBeGreaterThan(0);
    expect(rules.every((r) => r.reviewer === "atlas-rules" && r.verdict === "verification_failed" && r.remediation_task_id === null)).toBe(true);
    expect(await db.query("SELECT id FROM atlas.tasks WHERE created_by = 'accountability-engine'")).toEqual([]);
    expect(await db.query("SELECT id FROM atlas.deliverable_reviews WHERE verdict = 'assigned'")).toEqual([]);
    const v = await missionView(db, m.id);
    expect(v.state).toBe("COMPLETED");
    const receipt = await missionReceiptOf(db, m.id);
    expect(receipt.outcome).toBe("unverified");
    expect(receipt.reasons.join(" ")).toMatch(/failed Atlas's rules check/);
    // Research reads outside sources: an n8n run is no substitute for an https source (records-only rule, 2027-01-02).
    const [f] = await db.query<{ findings: unknown }>("SELECT findings FROM atlas.deliverable_reviews WHERE mission_id = $1 LIMIT 1", [m.id]);
    expect(JSON.stringify(f.findings)).toMatch(/https source/);
    expect(JSON.stringify(f.findings)).not.toMatch(/Reads only Atlas's records/);
  });
});

describe("Executive report written to the standard (RELIABILITY-001 Phase 3)", () => {
  it("passes Atlas's rules check when its steps cited sources, and says its confidence and next step", async () => {
    for (const f of ["0007_life_strategy.sql", "0010_decision_journal.sql", "0012_outcome_evaluations.sql", "0016_strategic_foundation.sql", "0017_decisions_actions.sql", "0022_accountability.sql"]) await pg.exec(MIG(f));
    const { m, d, sent } = await sendFromConversation();
    await finish(m, d, sent);
    const [report] = await db.query<{ id: string; summary: string; evidence: Array<{ kind: string; ref: string }> }>(
      "SELECT id, summary, evidence FROM atlas.mission_deliverables WHERE mission_id = $1 AND deliverable_key = 'executive-report'",
      [m.id],
    );
    expect(report.summary).toMatch(/Confidence: low \(not every step stated its confidence\)/);
    expect(report.summary).toMatch(/Next step: /);
    expect(report.evidence.some((e) => e.kind === "url" && e.ref.startsWith("https://"))).toBe(true);
    expect(await db.query("SELECT id FROM atlas.deliverable_reviews WHERE deliverable_id = $1", [report.id])).toEqual([]);
  });
});

describe("Mission Control overview reads (Hyperdrive allowance, Khaneil 2026-12-30)", () => {
  it("reads many missions in a fixed number of queries, with the same result as one at a time", async () => {
    const { m } = await sendFromConversation();
    const { d } = deps();
    const conv = respond(newConversation("research", NOW), "Research the market for a habit tracker for students, under $1.00", "research", ctx);
    const other = await createMission(d, missionBody(conv.draft!, conv.draft!.check.engineAutonomy, { noGoalReason: "it is a second test mission." }), OWNER);
    const ids = [other.id, m.id];
    const one = [await missionView(db, other.id), await missionView(db, m.id)];
    let n = 0;
    const counting: Db = { ...db, query: (text, params) => (n++, db.query(text, params)) };
    const many = await missionViews(counting, ids);
    expect(many).toEqual(one);
    expect(n).toBeLessThanOrEqual(8);
    n = 0;
    await missionViews(counting, [...ids, ...ids, ...ids]);
    expect(n, "the count must not grow with the number of missions").toBeLessThanOrEqual(8);
    expect(await missionViews(counting, [])).toEqual([]);
  });
});
