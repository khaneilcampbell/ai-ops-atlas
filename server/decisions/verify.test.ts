import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../data/db";
import { sampleProposal } from "../../src/decisions/fixtures";
import { createProposal, decide, getDecision, recordReview, submitProposal } from "./engine";
import { actionsFor, authorizeApproved, receiveActionResult, sendAction, sha256Hex, type ActionAdapter, type ActionEnvelope } from "./actions";
import { judgeDraftPr, verifyPending, type DraftPrFacts } from "./verify";
import type { WebhookAnswer } from "../n8nWebhook";

// Independent verification (verify.ts) against a real PostgreSQL (PGlite, every migration). GitHub is a fake.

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


const HEAD = "a".repeat(40);
const PARAMS = { repo: "khaneilcampbell/khaneilcampbell.com", base: "main", branch: "atlas-decision/mission-engine-case-study", path: "case-studies/mission-engine.html", content_sha256: "" };

interface Fake {
  pull: Record<string, unknown>;
  files: { filename: string; status: string }[];
  content: string;
  checks: { name: string; status: string; conclusion: string | null }[];
}
let gh: Fake;
let calls: { url: string; method: string }[];
const fakeFetch = (async (url: string, init?: RequestInit) => {
  calls.push({ url, method: init?.method ?? "GET" });
  const path = url.replace("https://api.github.com/repos/khaneilcampbell/khaneilcampbell.com", "");
  const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
  if (path === "/pulls/60") return ok(gh.pull);
  if (path.startsWith("/pulls/60/files")) return ok(gh.files);
  if (path.startsWith("/contents/case-studies/mission-engine.html?ref=")) return ok({ encoding: "base64", content: btoa(gh.content) });
  if (path.startsWith(`/commits/${HEAD}/check-runs`)) return ok({ check_runs: gh.checks });
  return new Response("{}", { status: 404 });
}) as unknown as typeof fetch;

const vdeps = () => ({ db, env: { GITHUB_TOKEN: "read-only" }, fetcher: fakeFetch, now: NOW });

beforeEach(() => {
  calls = [];
  gh = {
    pull: { number: 60, state: "open", draft: true, merged: false, merged_by: null, head: { ref: PARAMS.branch, sha: HEAD }, base: { ref: "main" }, html_url: "https://github.com/khaneilcampbell/khaneilcampbell.com/pull/60" },
    files: [{ filename: PARAMS.path, status: "added" }],
    content: PAGE,
    checks: [{ name: "Site CI", status: "completed", conclusion: "success" }, { name: "Site Checks", status: "completed", conclusion: "success" }],
  };
});

async function reported() {
  const { d, a } = await approvedDecision();
  await sendAction(deps(), a.id, PAGE, "Khaneil", "Body");
  const res = await receiveActionResult(db, {
    contract: "ATLAS_ACTION_RESULT", version: 1, actionId: a.id, idempotencyKey: a.idempotencyKey, nonce: "nonce-0123456789", executionId: "3001", kind: "succeeded",
    artifact: { repo: PARAMS.repo, prNumber: 60, prUrl: "https://github.com/khaneilcampbell/khaneilcampbell.com/pull/60", branch: PARAMS.branch, headSha: HEAD },
  }, NOW);
  expect(res.status).toBe(200);
  return { d, a };
}
const levels = async (id: string) => (await actionsFor(db, id))[0].verifications.map((v) => `${v.level}:${v.passed}`);

describe("independent verification", () => {
  it("confirms the draft PR on GitHub, reading only", async () => {
    const { d } = await reported();
    expect(await verifyPending(vdeps())).toEqual([expect.objectContaining({ result: "confirmed" })]);
    expect(calls.every((c) => c.method === "GET")).toBe(true);
    expect(await levels(d.id)).toEqual(["attempted:true", "reported_succeeded:true", "state_confirmed:true"]);
    expect((await actionsFor(db, d.id))[0].state).toBe("verified");
    const g = await getDecision(db, d.id);
    expect(g.decision.state).toBe("outcome_evaluation");
    expect(g.events.map((e) => e.to_state)).toContain("executed");
  });

  it("refuses when the page is not the approved content", async () => {
    gh.content = PAGE + "<p>changed</p>";
    const { d } = await reported();
    expect((await verifyPending(vdeps()))[0].result).toBe("not_confirmed");
    const [a] = await actionsFor(db, d.id);
    expect(a.state).toBe("verification_failed");
    expect(a.error).toMatch(/not the content Khaneil approved/);
    expect((await getDecision(db, d.id)).decision.state).toBe("executing");
  });

  it("refuses an extra file and a non-draft PR", async () => {
    gh.files.push({ filename: "index.html", status: "modified" });
    gh.pull.draft = false;
    const { d } = await reported();
    await verifyPending(vdeps());
    const [a] = await actionsFor(db, d.id);
    expect(a.state).toBe("verification_failed");
    expect(a.error).toMatch(/2 files/);
    expect(a.error).toMatch(/not a draft/);
  });

  it("waits while site checks are running, fails when they fail", async () => {
    gh.checks[1] = { name: "Site Checks", status: "in_progress", conclusion: null };
    const { d } = await reported();
    expect((await verifyPending(vdeps()))[0].result).toBe("pending");
    expect((await actionsFor(db, d.id))[0].state).toBe("reported");
    gh.checks[1] = { name: "Site Checks", status: "completed", conclusion: "failure" };
    expect((await verifyPending(vdeps()))[0].result).toBe("not_confirmed");
  });

  it("records Khaneil's merge as accepted, then closes with an unverified lesson", async () => {
    const { d } = await reported();
    await verifyPending(vdeps());
    expect(await verifyPending(vdeps())).toEqual([expect.objectContaining({ result: "pending" })]);
    gh.pull = { ...gh.pull, state: "closed", merged: true, merged_by: { login: "khaneilcampbell" } };
    expect((await verifyPending(vdeps()))[0].result).toBe("accepted");
    expect(await levels(d.id)).toContain("accepted:true");
    const [row] = await db.query<{ state: string; outcome: string; lessons: string }>("SELECT state, outcome, lessons FROM atlas.decisions WHERE id = $1", [d.id]);
    expect(row.state).toBe("closed");
    expect(row.outcome).toMatch(/^Accepted: Khaneil merged/);
    expect(row.lessons).toMatch(/^Unverified lesson:/);
    expect(await verifyPending(vdeps())).toEqual([]);
  });

  it("a PR closed without merging is turned down", async () => {
    const { d } = await reported();
    gh.pull = { ...gh.pull, state: "closed" };
    expect((await verifyPending(vdeps()))[0].result).toBe("turned_down");
    const [row] = await db.query<{ state: string; outcome: string }>("SELECT state, outcome FROM atlas.decisions WHERE id = $1", [d.id]);
    expect(row).toMatchObject({ state: "closed" });
    expect(row.outcome).toMatch(/^Turned down/);
  });

  it("never reads a repository outside the allowlist", async () => {
    const { d } = await reported();
    await db.query("UPDATE atlas.mission_actions SET params = jsonb_set(params, '{repo}', '\"khaneilcampbell/ai-ops-atlas\"') WHERE decision_id = $1", [d.id]);
    expect((await verifyPending(vdeps()))[0].result).toBe("unreadable");
    expect(calls).toHaveLength(0);
  });

  it("judges merged-by-someone-else as not accepted", () => {
    const f: DraftPrFacts = {
      pull: { number: 1, state: "closed", draft: false, merged: true, mergedBy: "someone", headRef: PARAMS.branch, headSha: HEAD, baseRef: "main", url: "" },
      files: [{ filename: PARAMS.path, status: "added" }], contentSha256: "x", checks: [],
    };
    expect(judgeDraftPr({ ...PARAMS, content_sha256: "x" }, HEAD, f)).toMatchObject({ confirmed: true, accepted: false });
  });
});
