import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../data/db";
import { sampleProposal } from "../../src/decisions/fixtures";
import {
  authorizationFor,
  createProposal,
  decide,
  getDecision,
  listDecisions,
  markExecution,
  OWNER,
  reconcile,
  recordReview,
  reviseProposal,
  submitProposal,
} from "./engine";

// The decision engine against a real PostgreSQL (PGlite running every migration up to 0017).

const dir = new URL("../../db/migrations/", import.meta.url);
const MIGRATIONS = readdirSync(dir)
  .filter((f) => /^\d{4}_.*\.sql$/.test(f) && !f.endsWith(".down.sql"))
  .sort();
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
beforeEach(async () => {
  await pg.exec("DROP SCHEMA IF EXISTS atlas CASCADE");
  for (const f of MIGRATIONS) await pg.exec(readFileSync(new URL(f, dir), "utf8"));
});

const NOW = Date.parse("2026-12-11T12:00:00Z");
const AGENT = "agent-operations-lead";

async function awaiting() {
  const d = await createProposal(db, sampleProposal(), AGENT, NOW);
  await submitProposal(db, d.id, AGENT, NOW);
  return recordReview(db, d.id, "atlas-health-monitor", "passed", "Claims match merged PRs.", NOW);
}

describe("decision engine", () => {
  it("drafts a proposal with a code, plan hash and history", async () => {
    const d = await createProposal(db, sampleProposal(), AGENT, NOW);
    expect(d.code).toBe("DEC-001");
    expect(d.state).toBe("draft");
    expect(d.actionPlan[0].targetSystem).toContain("khaneilcampbell.com");
    const { events } = await getDecision(db, d.id);
    expect(events.map((e) => e.event)).toEqual(["proposal.created"]);
  });

  it("refuses an incomplete proposal with every problem", async () => {
    await expect(createProposal(db, { title: "x" }, AGENT, NOW)).rejects.toMatchObject({ status: 422 });
  });

  it("refuses an agent filing in another agent's name", async () => {
    await expect(createProposal(db, sampleProposal(), "site-builder", NOW)).rejects.toMatchObject({ status: 403 });
  });

  it("goes draft -> review -> one bound approval for Khaneil", async () => {
    const d = await createProposal(db, sampleProposal(), AGENT, NOW);
    expect((await submitProposal(db, d.id, AGENT, NOW)).state).toBe("under_review");
    await expect(recordReview(db, d.id, AGENT, "passed", "self", NOW)).rejects.toMatchObject({ status: 403 });
    const after = await recordReview(db, d.id, "atlas-health-monitor", "passed", "Checked.", NOW);
    expect(after.state).toBe("awaiting_approval");
    const [a] = await db.query<{ status: string; target_table: string; kind: string; requested_by: string }>(
      "SELECT status, target_table, kind, requested_by FROM atlas.approvals WHERE id = $1",
      [after.approvalId],
    );
    expect(a).toMatchObject({ status: "pending", target_table: "decisions", kind: "external_write", requested_by: AGENT });
    expect((await authorizationFor(db, d.id, NOW)).ok).toBe(false);
  });

  it("a reviewer asking for changes sends it back", async () => {
    const d = await createProposal(db, sampleProposal(), AGENT, NOW);
    await submitProposal(db, d.id, AGENT, NOW);
    const r = await recordReview(db, d.id, "atlas-health-monitor", "changes_requested", "Claim 2 isn't on main.", NOW);
    expect(r.state).toBe("revision_requested");
  });

  it("approval unlocks exactly this plan and is persisted on both sides", async () => {
    const d = await awaiting();
    const ok = await decide(db, d.id, { verdict: "approve", note: "Go" }, "Khaneil", NOW);
    expect(ok.state).toBe("approved");
    const [a] = await db.query<{ status: string; reviewer: string }>("SELECT status, reviewer FROM atlas.approvals WHERE id = $1", [d.approvalId]);
    expect(a).toEqual({ status: "approved", reviewer: "Khaneil" });
    expect((await authorizationFor(db, d.id, NOW)).ok).toBe(true);
  });

  it("a material change after approval cancels it and needs a new one", async () => {
    const d = await awaiting();
    await decide(db, d.id, { verdict: "approve" }, "Khaneil", NOW);
    const plan = structuredClone(sampleProposal().actionPlan) as { params: Record<string, unknown> }[];
    plan[0].params.path = "case-studies/another-page.html";
    const r = await reviseProposal(db, d.id, sampleProposal({ actionPlan: plan }), AGENT, NOW);
    expect(r.state).toBe("under_review");
    expect(r.version).toBe(2);
    expect((await authorizationFor(db, d.id, NOW)).ok).toBe(false);
    const [old] = await db.query<{ status: string }>("SELECT status FROM atlas.approvals WHERE id = $1", [d.approvalId]);
    expect(old.status).toBe("cancelled");
    // The old version's review doesn't count for the new plan.
    const again = await recordReview(db, d.id, "atlas-health-monitor", "passed", "Rechecked.", NOW);
    expect(again.state).toBe("awaiting_approval");
    expect(again.approvalId).not.toBe(d.approvalId);
  });

  it("a wording change keeps the approval", async () => {
    const d = await awaiting();
    await decide(db, d.id, { verdict: "approve" }, "Khaneil", NOW);
    const r = await reviseProposal(db, d.id, sampleProposal({ benefits: "Same benefit, clearer words." }), AGENT, NOW);
    expect(r.state).toBe("approved");
    expect((await authorizationFor(db, d.id, NOW)).ok).toBe(true);
  });

  it("approve with conditions can only lower the cap", async () => {
    const d = await awaiting();
    await expect(decide(db, d.id, { verdict: "approve_with_conditions", conditions: { note: "Only after review", maxCostUsd: 5 } }, "Khaneil", NOW)).rejects.toMatchObject({ status: 422 });
    const r = await decide(db, d.id, { verdict: "approve_with_conditions", conditions: { note: "Keep the title as written" } }, "Khaneil", NOW);
    expect(r.state).toBe("approved_with_conditions");
    expect(r.conditions?.note).toBe("Keep the title as written");
  });

  it("records the agent's confidence and when the outcome is reviewed, and refuses a proposal without them", async () => {
    const d = await createProposal(db, sampleProposal({ confidence: "low", reviewInDays: 45 }), AGENT, NOW);
    expect(d.confidence).toBe("low");
    expect(d.reviewOn).toBe(new Date(NOW + 45 * 86_400_000).toISOString().slice(0, 10));
    const bare: Record<string, unknown> = { ...sampleProposal() };
    delete bare.confidence;
    delete bare.reviewInDays;
    await expect(createProposal(db, bare, AGENT, NOW)).rejects.toMatchObject({ status: 422, problems: expect.arrayContaining([expect.stringMatching(/Confidence/), expect.stringMatching(/reviewInDays/)]) });
    await expect(createProposal(db, sampleProposal({ reviewInDays: 3 }), AGENT, NOW)).rejects.toMatchObject({ status: 422 });
  });

  it("revision, rejection, deferral and cancel all change the lifecycle", async () => {
    const a = await awaiting();
    await expect(decide(db, a.id, { verdict: "request_revision" }, "Khaneil", NOW)).rejects.toMatchObject({ status: 422 });
    expect((await decide(db, a.id, { verdict: "request_revision", note: "Shorter page" }, "Khaneil", NOW)).state).toBe("revision_requested");

    // An agent's recommendation needs an independent reviewer; Khaneil's own proposal may go straight to him.
    await expect(createProposal(db, sampleProposal({ reviewers: [] }), AGENT, NOW)).rejects.toMatchObject({ status: 422 });
    const b = await createProposal(db, sampleProposal({ reviewers: [] }), OWNER, NOW);
    expect((await submitProposal(db, b.id, AGENT, NOW)).state).toBe("awaiting_approval");
    const deferred = await decide(db, b.id, { verdict: "defer", deferDays: 2 }, "Khaneil", NOW);
    expect(deferred.state).toBe("awaiting_approval");
    expect(deferred.deferredUntil).toBe(new Date(NOW + 2 * 86_400_000).toISOString());
    expect((await decide(db, b.id, { verdict: "reject", note: "Not now" }, "Khaneil", NOW)).state).toBe("rejected");
    await expect(decide(db, b.id, { verdict: "approve" }, "Khaneil", NOW)).rejects.toMatchObject({ status: 409 });

    const c = await awaiting();
    await decide(db, c.id, { verdict: "approve" }, "Khaneil", NOW);
    const closed = await decide(db, c.id, { verdict: "cancel", note: "Changed my mind" }, "Khaneil", NOW);
    expect(closed.state).toBe("closed");
    expect((await authorizationFor(db, c.id, NOW)).ok).toBe(false);
  });

  it("picks up a Task Center approval only while the hash matches", async () => {
    const d = await awaiting();
    await db.query("UPDATE atlas.approvals SET status = 'approved', reviewer = 'Khaneil', decided_at = now() WHERE id = $1", [d.approvalId]);
    await reconcile(db, NOW);
    expect((await getDecision(db, d.id)).decision.state).toBe("approved");

    const e = await awaiting();
    // Someone edits the plan behind the engine's back: the hash no longer matches.
    await db.query("UPDATE atlas.decisions SET plan_hash = $2 WHERE id = $1", [e.id, "b".repeat(64)]);
    await db.query("UPDATE atlas.approvals SET status = 'approved', reviewer = 'Khaneil', decided_at = now() WHERE id = $1", [e.approvalId]);
    await reconcile(db, NOW);
    expect((await getDecision(db, e.id)).decision.state).toBe("revision_requested");
  });

  it("an agent can never approve its own request", async () => {
    const d = await awaiting();
    await expect(decide(db, d.id, { verdict: "approve" }, AGENT, NOW)).rejects.toMatchObject({ status: 409 });
    expect((await getDecision(db, d.id)).decision.state).toBe("awaiting_approval");
  });

  it("expires proposals nobody decided", async () => {
    const d = await awaiting();
    await reconcile(db, NOW + 8 * 86_400_000);
    expect((await getDecision(db, d.id)).decision.state).toBe("expired");
    const [a] = await db.query<{ status: string }>("SELECT status FROM atlas.approvals WHERE id = $1", [d.approvalId]);
    expect(a.status).toBe("expired");
  });

  it("execution states follow approval and the history is append-only", async () => {
    const d = await awaiting();
    await expect(markExecution(db, d.id, "executing", "decision-engine", "x")).rejects.toMatchObject({ status: 409 });
    await decide(db, d.id, { verdict: "approve" }, "Khaneil", NOW);
    expect((await markExecution(db, d.id, "executing", "decision-engine", "Sending")).state).toBe("executing");
    await expect(db.query("DELETE FROM atlas.decision_events WHERE decision_id = $1", [d.id])).rejects.toThrow();
    expect((await listDecisions(db))[0].id).toBe(d.id);
  });

  it("leaves the decision journal working", async () => {
    await db.query("INSERT INTO atlas.decisions (decision, area, origin, created_by, updated_by) VALUES ('Owner note', 'career', 'owner', 'Khaneil', 'Khaneil')");
    const [j] = await db.query<{ kind: string; state: string | null }>("SELECT kind, state FROM atlas.decisions WHERE decision = 'Owner note'");
    expect(j).toEqual({ kind: "journal", state: null });
    expect(await listDecisions(db)).toHaveLength(0);
    expect(OWNER).toBe("owner");
  });
});
