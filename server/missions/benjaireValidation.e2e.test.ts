import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../data/db";
import { rosterFromFiles } from "../executive/roster";
import { acceptMission, advance, createMission, missionDeliverables, missionEvents, missionHandoffs, missionReceiptOf, missionView, receiveMessage, startMission, type Deps } from "./engine";
import { SCHEMA_VERSION } from "../../src/missions/protocol";
import { DEFAULT_SETTINGS } from "../../src/intelligenceCore/autonomy";
import { missionBody, newConversation, respond, type Context } from "../../src/intelligenceCore/conversation";
import { checkResult } from "../../src/intelligenceCore/resultCheck";

// ATLAS-FACTORY-006 (Khaneil, 2026-12-26): one bounded Benjaire research-to-product-validation
// mission, offline, through the objective-to-mission lifecycle Atlas already has (the same engine,
// planner and harness as missionControl.e2e.test.ts; nothing new is built). It proves the approval
// gate, dispatch to Leila, recovery from a failed step, the evidence and fact checks, Khaneil's
// acceptance, the Mission Receipt (traces, cost, links) and that nothing is published, paid or sent.
// Simulated: the orchestrator is a mock and the reports are scripted, so this proves Atlas's handling,
// never that the research is right, and it claims no revenue. The read-only live pilot is a separate plan.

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
const WORDS = "Research demand and competitors to validate a night-city digital wallpaper pack for Benjaire on Etsy, under $1.50, without publishing";

async function sendFromConversation() {
  const conv = respond(newConversation("research", NOW), WORDS, "research", ctx);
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
    summary: `Sourced ${e.task_key} for a night-city digital wallpaper pack.`,
    findings: ["Comparable 4K night-city wallpaper packs list at $3 to $9.", "Buyers ask for phone and desktop sizes in one download."],
    deliverable_ids: deliverables,
    evidence_refs: [
      { kind: "url", ref: "https://help.etsy.com/hc/en-us/articles/360035587493", title: "Etsy fees (scripted reference)" },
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

async function finish(m: { id: string }, d: Deps, sent: Sent[], over: (e: Sent) => Record<string, unknown> = () => ({})) {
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
  if (v.state === "REVIEW") await acceptMission(d, m.id, OWNER);
}

// Agents that could publish, take payment or email buyers (catalog: Shop, Commerce, Inquiry handling
// of real buyers). The validation mission may ask Claire for product requirements from records, but
// none of these may be sent a publishing, payment or sending step.
const SIDE_EFFECT = /publish|listing|checkout|payment|charge|refund|send|email|post\b/i;

describe("ATLAS-FACTORY-006: Benjaire research-to-product-validation, offline", () => {
  it("waits at Khaneil's approval: nothing is sent before it, and the plan has no publishing, payment or sending step", async () => {
    const conv = respond(newConversation("research", NOW), WORDS, "research", ctx);
    const draft = conv.draft!;
    const { d, sent } = deps();
    const m = await createMission(d, missionBody(draft, draft.check.engineAutonomy, { noGoalReason: "an offline acceptance test." }), OWNER);
    expect(m.state).toBe("AWAITING_APPROVAL");
    await advance(d, m.id);
    expect(sent).toEqual([]);
    const pending = await db.query<{ status: string }>("SELECT status FROM atlas.approvals WHERE status = 'pending'");
    expect(pending.length).toBeGreaterThan(0);
    expect(m.plan!.tasks.map((t) => [t.key, t.agentId])).toEqual([
      ["plan", "agent-operations-lead"],
      ["market", "benjaire-product-lab"],
      ["competitors", "benjaire-product-lab"],
      ["customer", "benjaire-inquiry-manager"],
      ["report", "agent-operations-lead"],
    ]);
    for (const t of m.plan!.tasks) expect(`${t.key} ${t.deliverables.join(" ")}`).not.toMatch(SIDE_EFFECT);
    expect(m.budgetUsd).toBeLessThanOrEqual(1.5);
  });

  it("recovers from a failed step, then ends validated, accepted and on the receipt with traces, cost and evidence", async () => {
    const { m, d, sent } = await sendFromConversation();
    expect(new Set(sent.map((e) => e.agent_id))).toEqual(new Set(["benjaire-product-lab", "benjaire-inquiry-manager"]));
    // The competitor scan fails on its first attempt (a page that didn't load); Atlas retries it once.
    const first = sent.find((e) => e.task_key === "competitors")!;
    const failed = await receiveMessage(d, report(first, [], { status: "failed", summary: "The marketplace search page didn't load.", findings: [], evidence_refs: [], fact_check: undefined, cost_usd: 0 }), { role: "agent" });
    expect(failed.status, JSON.stringify(failed.body)).toBe(200);
    sent.splice(sent.indexOf(first), 1);
    await advance(d, m.id);
    const retry = sent.find((e) => e.task_key === "competitors");
    expect(retry?.attempt).toBe(2);
    await finish(m, d, sent);
    const dd = await detail(m.id);
    const r = checkResult(dd);
    expect(r.checks.filter((c) => !c.ok)).toEqual([]);
    expect(r.status).toBe("validated");
    const receipt = await missionReceiptOf(db, m.id);
    expect(receipt.outcome).toBe("successful");
    // Traces: every outside step names its n8n execution; the retry is recorded as a recovery.
    expect(receipt.actions.filter((a) => a.tool === "n8n").every((a) => !!a.executionId)).toBe(true);
    expect(receipt.recoveries.map((x) => x.detail)).toEqual(["Failed; retrying (attempt 1 of 3)"]);
    // Cost stays inside the cap Khaneil approved; the failed attempt cost nothing.
    expect(receipt.resources.spentUsd).toBeLessThanOrEqual(1.5);
    // Every deliverable from an outside step is verified and carries a source link.
    expect(receipt.evidence.length).toBeGreaterThan(0);
    expect(receipt.evidence.filter((x) => x.refs.some((e) => e.kind === "url")).every((x) => x.verified)).toBe(true);
    // No revenue or business result is claimed: impact needs a measured outcome, which an offline run never has.
    expect(receipt.impact.measured).toBe(false);
    // Nothing was published, paid or sent: no dispatched step names a side effect.
    expect(dd.mission.tasks.map((t) => t.key).join(" ")).not.toMatch(SIDE_EFFECT);
  });

  it("stays unverified when a report's claims fail the fact check, so a weak validation can't pass", async () => {
    const { m, d, sent } = await sendFromConversation();
    await finish(m, d, sent, (e) => (e.task_key === "market" ? { fact_check: { checked: 2, supported: 1, unsupported: ["Wallpaper packs sell 500 a month."], unclear: 0 } } : {}));
    expect(checkResult(await detail(m.id)).status).not.toBe("validated");
    expect((await missionReceiptOf(db, m.id)).outcome).not.toBe("successful");
  });
});
