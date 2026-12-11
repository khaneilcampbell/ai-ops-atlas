import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../data/db";
import { sampleProposal } from "../../src/decisions/fixtures";
import { createProposal, decide, getDecision, recordReview, reviseProposal, submitProposal } from "./engine";
import { actionsFor, authorizeApproved, contentProblem, receiveActionResult, sendAction, sha256Hex, type ActionAdapter, type ActionEnvelope } from "./actions";
import type { WebhookAnswer } from "../n8nWebhook";

// The action engine against a real PostgreSQL (PGlite, every migration to 0017). n8n is a mock.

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

const NOW = Date.parse("2026-12-11T12:00:00Z");
const AGENT = "agent-operations-lead";
const PAGE = "<h1>Atlas mission engine</h1><p>How approvals bind to exact actions.</p>";
let sent: ActionEnvelope[];
let answer: WebhookAnswer;
let stopReason: string | null;
const adapter: ActionAdapter = { configured: true, send: async (e) => (sent.push(e), answer) };
const deps = () => ({ db, adapter, stop: async () => stopReason, now: NOW, nonce: () => "nonce-0123456789" });

beforeEach(async () => {
  await pg.exec("DROP SCHEMA IF EXISTS atlas CASCADE");
  for (const f of MIGRATIONS) await pg.exec(readFileSync(new URL(f, dir), "utf8"));
  sent = [];
  answer = { state: "accepted" };
  stopReason = null;
});

async function approvedDecision() {
  const plan = structuredClone(sampleProposal().actionPlan) as { params: Record<string, unknown> }[];
  plan[0].params.content_sha256 = await sha256Hex(PAGE);
  const d = await createProposal(db, sampleProposal({ actionPlan: plan }), AGENT, NOW);
  await submitProposal(db, d.id, AGENT, NOW);
  await recordReview(db, d.id, "atlas-health-monitor", "passed", "Checked", NOW);
  await decide(db, d.id, { verdict: "approve" }, "Khaneil", NOW);
  expect(await authorizeApproved(db, NOW)).toBe(1);
  const [a] = await actionsFor(db, d.id);
  return { d, a, plan };
}

describe("action engine", () => {
  it("writes one contract row per planned action, once", async () => {
    const { a } = await approvedDecision();
    expect(a).toMatchObject({ key: "open-pr", agent: "site-builder", tool: "github", operation: "open_draft_pr", state: "authorized", idempotencyKey: "DEC-001:v1:open-pr" });
    expect(await authorizeApproved(db, NOW)).toBe(0);
  });

  it("authorizes nothing before approval", async () => {
    const d = await createProposal(db, sampleProposal(), AGENT, NOW);
    await submitProposal(db, d.id, AGENT, NOW);
    expect(await authorizeApproved(db, NOW)).toBe(0);
    expect(await actionsFor(db, d.id)).toEqual([]);
  });

  it("refuses a page that isn't the approved one", async () => {
    const { a } = await approvedDecision();
    await expect(sendAction(deps(), a.id, PAGE + " ", "Khaneil", "")).rejects.toMatchObject({ status: 409 });
    expect(sent).toHaveLength(0);
  });

  it("refuses while the emergency stop is on", async () => {
    const { a } = await approvedDecision();
    stopReason = "Emergency stop is on.";
    await expect(sendAction(deps(), a.id, PAGE, "Khaneil", "")).rejects.toThrow(/Emergency stop/);
    expect(sent).toHaveLength(0);
  });

  it("sends once, then takes only the matching report", async () => {
    const { d, a } = await approvedDecision();
    expect(await sendAction(deps(), a.id, PAGE, "Khaneil", "Body")).toEqual({ state: "sent" });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ contract: "ATLAS_ACTION_DISPATCH", operation: "open_draft_pr", idempotencyKey: "DEC-001:v1:open-pr" });
    expect(atob(sent[0].content_base64)).toBe(PAGE);
    expect((await getDecision(db, d.id)).decision.state).toBe("executing");
    await expect(sendAction(deps(), a.id, PAGE, "Khaneil", "")).rejects.toMatchObject({ status: 409 });

    const base = { contract: "ATLAS_ACTION_RESULT", version: 1, actionId: a.id, idempotencyKey: a.idempotencyKey, executionId: "3001", kind: "succeeded",
      artifact: { repo: "khaneilcampbell/khaneilcampbell.com", prNumber: 60, prUrl: "https://github.com/khaneilcampbell/khaneilcampbell.com/pull/60", branch: "atlas-decision/mission-engine-case-study", headSha: "a".repeat(40) } };
    expect((await receiveActionResult(db, { ...base, nonce: "wrong" }, NOW)).status).toBe(403);
    expect((await receiveActionResult(db, { ...base, nonce: "nonce-0123456789" }, NOW)).status).toBe(200);
    expect((await receiveActionResult(db, { ...base, nonce: "nonce-0123456789" }, NOW)).body).toMatchObject({ repeat: true });
    const [after] = await actionsFor(db, d.id);
    expect(after.state).toBe("reported");
    expect(after.verifications.map((v) => `${v.level}:${v.passed}`)).toEqual(["attempted:true", "reported_succeeded:true"]);
  });

  it("an unclear send is blocked and never resent", async () => {
    const { a } = await approvedDecision();
    answer = { state: "unknown", error: "Timed out." };
    expect((await sendAction(deps(), a.id, PAGE, "Khaneil", "")).state).toBe("blocked");
    await expect(sendAction(deps(), a.id, PAGE, "Khaneil", "")).rejects.toThrow(/only sent once/);
    expect(sent).toHaveLength(1);
  });

  it("a material change after authorization stops the old action", async () => {
    const { d, a, plan } = await approvedDecision();
    plan[0].params.title = "Add a differently titled case study";
    await reviseProposal(db, d.id, sampleProposal({ actionPlan: plan }), AGENT, NOW);
    await expect(sendAction(deps(), a.id, PAGE, "Khaneil", "")).rejects.toThrow(/Not sent/);
    expect(sent).toHaveLength(0);
  });

  it("cancelling the decision cancels actions not yet sent", async () => {
    const { d } = await approvedDecision();
    await decide(db, d.id, { verdict: "cancel", note: "Not now" }, "Khaneil", NOW);
    const [a] = await actionsFor(db, d.id);
    expect(a.state).toBe("cancelled");
  });

  it("never publishes secrets or scripts", () => {
    expect(contentProblem("token ghp_abcdefghijklmnopqrstuvwxyz123456")).toMatch(/GitHub token/);
    expect(contentProblem("<script>alert(1)</script>")).toMatch(/script/);
    expect(contentProblem(PAGE)).toBeNull();
  });
});
