import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { forAgent, forOwner, type DataEnv } from "./api";
import type { Db } from "./db";

// Life Strategy Phase 3 routes against a real PostgreSQL in PGlite: only Khaneil can confirm, change
// or measure a goal; confirming stores the vision and domain above it; the wording comes from the
// draft, not the request; personal goals never show to an agent key.

const MIG = (f: string) => readFileSync(new URL(`../../db/migrations/${f}`, import.meta.url), "utf8");
const KEY = "k".repeat(40);
const ENV: DataEnv = { ATLAS_DATA_KEYS: `task-writer:${KEY}` };
const BASE = "https://atlas.test";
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
  await pg.exec(MIG("0001_atlas_core.sql"));
  await pg.exec(MIG("0007_life_strategy.sql"));
  db = pgliteDb(pg, pg);
  // Before 0010 the journal answers 503 and the snapshot has no decisions.
  expect((await owner("POST", "strategy/decisions", DECISION)).status).toBe(503);
  expect((await owner("GET", "strategy")).json.decisions).toBeNull();
  await pg.exec(MIG("0010_decision_journal.sql"));
});
afterAll(async () => pg.close());

const DECISION = {
  goalCode: "LS-002",
  decision: "Price the first Benjaire product at $49",
  options: [{ label: "$29", costUsd: 0, risk: "Too cheap to signal quality" }, { label: "$49", risk: "Fewer buyers", evidence: "Three comparable products sell at $45 to $59" }],
  chosenOption: "$49",
  recommendation: "Recommendation (Chief of Staff): $49, from the comparable prices.",
  expectedOutcome: "At least 10 sales in the first month.",
  reviewOn: "2027-01-31",
};
type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let n = 0;
async function owner(method: string, path: string, body?: unknown): Promise<{ status: number; json: J }> {
  const req = new Request(`${BASE}/api/data/${path}`, { method, headers: { "content-type": "application/json", "cf-access-authenticated-user-email": "khaneil@example.com", "idempotency-key": `strategy-test-${++n}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  const res = await forOwner(req, ENV, path, { db, sink: () => {} });
  return { status: res.status, json: (await res.json()) as J };
}
async function agent(method: string, path: string, body?: unknown): Promise<number> {
  const req = new Request(`${BASE}/api/hooks/data/${path}`, { method, headers: { "content-type": "application/json", authorization: `Bearer ${KEY}`, "idempotency-key": `strategy-agent-${++n}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  return (await forAgent(req, ENV, path, { db, sink: () => {} })).status;
}

describe("Life Strategy routes", () => {
  it("are Khaneil's only", async () => {
    expect(await agent("GET", "strategy")).toBe(403);
    expect(await agent("POST", "strategy/LS-004/confirm", { targetDate: "2027-06-30" })).toBe(403);
  });

  it("confirm a draft with its target, storing the vision and domain above it", async () => {
    const r = await owner("POST", "strategy/LS-004/confirm", { targetDate: "2027-06-30", baselineValue: 0, budgetUsd: 50 });
    expect(r.status).toBe(201);
    expect(r.json.goal).toMatchObject({ code: "LS-004", status: "active", target_value: "1000.00", baseline_value: "0.00", budget_limit_usd: "50.00" });
    const rows = await db.query<{ code: string; parent: string | null; owner_confirmed_at: string | null }>(
      "SELECT g.code, p.code AS parent, g.owner_confirmed_at FROM atlas.goals g LEFT JOIN atlas.goals p ON p.id = g.parent_id ORDER BY g.code",
    );
    expect(rows.map((x) => [x.code, x.parent])).toEqual([["LS-004", "LSD-002"], ["LSD-002", "LSV-001"], ["LSV-001", null]]);
    expect(rows.every((x) => x.owner_confirmed_at)).toBe(true);
  });

  it("refuse unknown fields, past dates, a second confirm and goals that aren't drafts", async () => {
    expect((await owner("POST", "strategy/LS-002/confirm", { area: "life" })).status).toBe(400);
    expect((await owner("POST", "strategy/LS-002/confirm", { targetDate: "2020-01-01", targetValue: 5000 })).status).toBe(400);
    expect((await owner("POST", "strategy/LS-002/confirm", {})).json.message).toMatch(/needs a target/);
    expect((await owner("POST", "strategy/LS-004/confirm", {})).status).toBe(409);
    expect((await owner("POST", "strategy/BJR-001/confirm", {})).status).toBe(404);
    expect((await owner("POST", "strategy/LS-011/confirm", {})).status).toBe(404); // removed 2026-12-08
  });

  it("store Khaneil's own wording for a draft and for the vision", async () => {
    const v = await owner("POST", "strategy/LSV-001/confirm", { title: "A calm, owned life", description: "Mine, in my words." });
    expect(v.status).toBe(200);
    expect(v.json.goal).toMatchObject({ code: "LSV-001", title: "A calm, owned life", description: "Mine, in my words." });
    expect((await owner("POST", "strategy/LSV-001/confirm", { targetValue: 5 })).status).toBe(400);
  });

  it("reword a confirmed goal without touching its target, and only for Khaneil", async () => {
    expect(await agent("POST", "strategy/LS-004/wording", { title: "x" })).toBe(403);
    expect((await owner("POST", "strategy/LS-005/wording", { title: "Not confirmed yet" })).status).toBe(409);
    expect((await owner("POST", "strategy/LS-004/wording", { title: "  " })).status).toBe(400);
    expect((await owner("POST", "strategy/LS-004/wording", { title: "New words", targetValue: 5 })).status).toBe(400);
    const r = await owner("POST", "strategy/LS-004/wording", { title: "Reach $1,000 a month from Benjaire", description: null });
    expect(r.status).toBe(200);
    expect(r.json.goal).toMatchObject({ code: "LS-004", title: "Reach $1,000 a month from Benjaire", description: null, target_value: "1000.00", budget_limit_usd: "50.00" });
  });

  it("keep Khaneil's stored wording when a draft or its domain is confirmed without new words", async () => {
    // His wording lives only in the database (2026-12-08); the drafts in source are placeholders.
    const [vision] = await db.query<{ id: string }>("SELECT id FROM atlas.goals WHERE code = 'LSV-001'");
    await db.query(
      `INSERT INTO atlas.goals (code, title, description, success_criteria, area, level, domain, priority, status, progress_method, sensitivity, parent_id, origin, created_by, updated_by)
       VALUES ('LSD-004', 'My well-being domain', 'Private summary', 'Private domain criteria', 'life', 'domain', 'wellbeing', 'medium', 'proposed', 'milestones', 'personal', $1, 'owner', 'owner', 'owner'),
              ('LS-010', 'My private well-being goal', 'Private description', 'Private criteria', 'life', 'annual', 'wellbeing', 'high', 'proposed', 'owner_confirmation', 'personal', NULL, 'owner', 'owner', 'owner')`,
      [vision.id],
    );
    const r = await owner("POST", "strategy/LS-010/confirm", {});
    expect(r.status).toBe(200);
    expect(r.json.goal).toMatchObject({ code: "LS-010", title: "My private well-being goal", description: "Private description", success_criteria: "Private criteria", status: "active" });
    const [d] = await db.query<{ title: string; description: string; owner_confirmed_at: string | null }>("SELECT title, description, owner_confirmed_at FROM atlas.goals WHERE code = 'LSD-004'");
    expect(d).toMatchObject({ title: "My well-being domain", description: "Private summary" });
    expect(d.owner_confirmed_at).toBeTruthy();
    // Agents: the life-area goal stays out of reach; a business goal they work on is still readable.
    const [life] = await db.query<{ id: string }>("SELECT id FROM atlas.goals WHERE code = 'LS-010'");
    const [biz] = await db.query<{ id: string }>("SELECT id FROM atlas.goals WHERE code = 'LS-004'");
    expect(await agent("GET", `records/goals/${life.id}`)).toBe(404);
    expect(await agent("GET", `records/goals/${biz.id}`)).toBe(200);
  });

  it("keep personal figures in the database and out of agents' reach", async () => {
    const r = await owner("POST", "strategy/LS-002/confirm", { targetValue: 12345, baselineValue: 20000 });
    expect(r.status).toBe(201);
    const [g] = await db.query<{ area: string; sensitivity: string }>("SELECT area, sensitivity FROM atlas.goals WHERE code = 'LS-002'");
    expect(g).toEqual({ area: "finance", sensitivity: "personal" });
    expect(await agent("GET", `records/goals/${r.json.goal.id}`)).toBe(404);
  });

  it("record verified measurements and refuse future or unsourced ones", async () => {
    expect((await owner("POST", "strategy/LS-004/measurements", { value: 240, measuredAt: "2026-12-01T12:00:00Z", source: "Stripe payouts for November" })).status).toBe(201);
    expect((await owner("POST", "strategy/LS-004/measurements", { value: 1, measuredAt: "2999-01-01T00:00:00Z", source: "future" })).status).toBe(400);
    expect((await owner("POST", "strategy/LS-004/measurements", { value: 1, measuredAt: "2026-12-01T12:00:00Z", source: "" })).status).toBe(400);
    expect((await owner("POST", "strategy/LS-005/measurements", { value: 1, measuredAt: "2026-12-01T12:00:00Z", source: "not confirmed yet" })).status).toBe(409);
    const s = await owner("GET", "strategy");
    expect(s.json.measurements).toEqual([expect.objectContaining({ goal_code: "LS-004", value: "240.00", origin: "owner", owner_verified_at: expect.any(String) })]);
  });

  it("pause, resume, achieve and archive, but never skip the draft step", async () => {
    expect((await owner("POST", "strategy/LS-005/status", { status: "paused" })).json.message).toMatch(/Confirm the draft/);
    expect((await owner("POST", "strategy/LS-004/status", { status: "paused" })).json.goal.status).toBe("paused");
    expect((await owner("POST", "strategy/LS-004/status", { status: "active" })).json.goal.status).toBe("active");
    expect((await owner("POST", "strategy/LS-004/status", { status: "achieved" })).json.goal.status).toBe("achieved");
    expect((await owner("POST", "strategy/LS-004/status", { status: "active" })).status).toBe(409);
    expect((await owner("POST", "strategy/LS-004/status", { status: "archived" })).json.goal.archived_at).toBeTruthy();
    expect((await owner("POST", "strategy/LS-004/status", { status: "archived" })).status).toBe(409);
  });

  it("journal a decision with its options, then record what happened once", async () => {
    expect(await agent("POST", "strategy/decisions", DECISION)).toBe(403);
    expect((await owner("POST", "strategy/decisions", { ...DECISION, chosenOption: "$99" })).status).toBe(400);
    expect((await owner("POST", "strategy/decisions", { ...DECISION, options: [DECISION.options[0]] })).status).toBe(400);
    const r = await owner("POST", "strategy/decisions", DECISION);
    expect(r.status).toBe(201);
    const s = await owner("GET", "strategy");
    expect(s.json.decisions[0]).toMatchObject({ goal_code: "LS-002", area: "finance", chosen_option: "$49", review_on: "2027-01-31", outcome: null });
    expect(s.json.decisions[0].options).toHaveLength(2);
    const personal = await owner("POST", "strategy/decisions", { ...DECISION, goalCode: null, decision: "Take a week off in March" });
    expect(personal.status).toBe(201);
    const [row] = await db.query<{ area: string }>("SELECT area FROM atlas.decisions WHERE id = $1", [personal.json.id]);
    expect(row.area).toBe("life");
    expect((await owner("POST", `strategy/decisions/${r.json.id}/outcome`, { outcome: "12 sales", lessons: "Comparable prices were a good guide." })).status).toBe(200);
    expect((await owner("POST", `strategy/decisions/${r.json.id}/outcome`, { outcome: "again" })).status).toBe(409);
  });

  it("list pending approvals for the decision queue", async () => {
    await db.query("INSERT INTO atlas.approvals (kind, proposed_action, area, requested_by) VALUES ('financial', 'Buy a domain for $12', 'business', 'agent:task-writer')");
    const s = await owner("GET", "strategy");
    expect(s.json.approvals).toEqual([expect.objectContaining({ kind: "financial", proposed_action: "Buy a domain for $12", goal_code: null })]);
  });

  it("undo 0010 and keep every decision's 0001 columns", async () => {
    await pg.exec(MIG("0010_decision_journal.down.sql"));
    const [n] = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM atlas.decisions");
    expect(n.n).toBe(2);
    expect((await owner("GET", "strategy")).json.decisions).toBeNull();
    await pg.exec(MIG("0010_decision_journal.sql"));
  });

  it("hardening: every route refuses agent keys, and a retried request never writes twice", async () => {
    for (const [m, path] of [["GET", "strategy"], ["POST", "strategy/LS-002/confirm"], ["POST", "strategy/LS-002/status"], ["POST", "strategy/LS-002/measurements"], ["POST", "strategy/decisions"], ["POST", "strategy/decisions/x/outcome"]] as const)
      expect(await agent(m, path, m === "GET" ? undefined : {})).toBe(403);
    const send = async () => {
      const req = new Request(`${BASE}/api/data/strategy/LS-002/measurements`, { method: "POST", headers: { "content-type": "application/json", "cf-access-authenticated-user-email": "khaneil@example.com", "idempotency-key": "strategy-retry-1" }, body: JSON.stringify({ value: 3, measuredAt: "2026-12-02T12:00:00Z", source: "Stripe dashboard" }) });
      return (await forOwner(req, ENV, "strategy/LS-002/measurements", { db, sink: () => {} })).status;
    };
    const first = await send();
    expect(first).toBe(201);
    expect(await send()).toBe(first);
    const [c] = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM atlas.goal_measurements m JOIN atlas.goals g ON g.id = m.goal_id WHERE g.code = 'LS-002' AND m.source = 'Stripe dashboard'");
    expect(c.n).toBe(1);
  });

  it("show stored goals in the overview for the Mac app", async () => {
    const o = await owner("GET", "overview");
    expect(o.json.strategy.goals.map((g: J) => g.code)).toEqual(expect.arrayContaining(["LS-002", "LS-004", "LSD-002", "LSD-003", "LSV-001"]));
  });
});

describe("Mission Control objectives saved as proposed goals (Atlas Intelligence 2.0 Phase 1b)", () => {
  const SAVE = {
    fingerprint: "0a1b2c3d",
    title: "Validate a new Benjaire product idea",
    request: "Research and validate a new Benjaire product idea, no publishing",
    targetOutcome: "A go or no-go recommendation with evidence",
    successCriteria: ["Market size estimated with sources", "Three competitors compared"],
    domain: "business",
    priority: "medium",
    deadline: null,
    budgetUsd: 2,
  };
  it("stores it once as a proposed OBJ goal in the business area, runs nothing", async () => {
    const first = await owner("POST", "strategy/objectives", SAVE);
    expect(first.status).toBe(201);
    expect(first.json.objective).toMatchObject({ code: "OBJ-001", status: "proposed", title: SAVE.title });
    const again = await owner("POST", "strategy/objectives", SAVE);
    expect(again.json).toMatchObject({ alreadySaved: true, objective: { code: "OBJ-001" } });
    const [row] = await db.query<{ area: string; level: string; origin: string; owner_confirmed_at: string | null }>("SELECT area, level, origin, owner_confirmed_at FROM atlas.goals WHERE code = 'OBJ-001'");
    expect(row).toMatchObject({ area: "business", level: "initiative", origin: "owner", owner_confirmed_at: null });
    const snap = await owner("GET", "strategy");
    expect(snap.json.objectives.map((o: { code: string }) => o.code)).toEqual(["OBJ-001"]);
    expect(snap.json.goals.some((g: { code: string }) => g.code.startsWith("OBJ-"))).toBe(false);
  });
  it("an unclassified objective has no level; bad input is refused; agents can't save", async () => {
    const r = await owner("POST", "strategy/objectives", { ...SAVE, fingerprint: "ffffffff", domain: null });
    expect(r.json.objective.code).toBe("OBJ-002");
    expect((await owner("POST", "strategy/objectives", { ...SAVE, fingerprint: "nothex!!" })).status).toBe(400);
    expect((await owner("POST", "strategy/objectives", { ...SAVE, fingerprint: "12345678", deadline: "2001-01-01" })).status).toBe(400);
    expect((await owner("POST", "strategy/objectives", { ...SAVE, fingerprint: "12345678", domain: "health" })).status).toBe(400);
    expect(await agent("POST", "strategy/objectives", { ...SAVE, fingerprint: "abcdef12" })).toBeGreaterThanOrEqual(401);
  });
});

describe("Saved objectives: confirm and change status (Phase 9)", () => {
  it("Khaneil confirms a proposed OBJ goal, then can pause or drop it like any goal", async () => {
    const save = { fingerprint: "c0ffee00", title: "Confirm me", request: "Plan a Benjaire launch for my product", targetOutcome: "A launch plan", successCriteria: [], domain: "business", priority: "medium", deadline: null, budgetUsd: null };
    const code = (await owner("POST", "strategy/objectives", save)).json.objective.code as string;
    const c = await owner("POST", `strategy/${code}/confirm`, {});
    expect(c.json).toMatchObject({ result: "confirmed", goal: { status: "active" } });
    expect((await owner("POST", `strategy/${code}/confirm`, {})).status).toBe(409);
    expect((await owner("POST", `strategy/${code}/status`, { status: "paused" })).json.goal.status).toBe("paused");
    expect((await owner("POST", "strategy/OBJ-998/confirm", {})).status).toBe(404);
    expect(await agent("POST", `strategy/${code}/confirm`, {})).toBeGreaterThanOrEqual(401);
  });
});
