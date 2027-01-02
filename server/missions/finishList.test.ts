import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../data/db";
import { businessData, checkList, failedOwnChecks, missionResults, unfixableByRetry } from "./engine";
import { judgeResults, parseForecast, parseGoal } from "../../src/missions/results";

// "Finish what's missing" (Khaneil, 2026-12-17): Benjaire's own figures for the money steps (#1), refusals that a
// retry can't fix (#8) and the goal vs forecast vs Stripe sales check (#9), against every migration in PGlite.

let pg: PGlite;
let db: Db;
const pgliteDb = (p: PGlite): Db => ({ query: async <T,>(t: string, params: unknown[] = []) => (await p.query<T>(t, params)).rows, tx: async (fn) => p.transaction((t) => fn({ query: async <T,>(q: string, ps: unknown[] = []) => (await t.query<T>(q, ps)).rows, tx: async (f) => f(db) })) });

beforeAll(async () => {
  pg = new PGlite();
  const dir = new URL("../../db/migrations/", import.meta.url);
  for (const f of readdirSync(dir).filter((f) => /^\d{4}_.*\.sql$/.test(f) && !f.endsWith(".down.sql")).sort()) await pg.exec(readFileSync(new URL(f, dir), "utf8"));
  db = pgliteDb(pg);
});
afterAll(async () => pg.close());

const COSTING = "Computed by Atlas from the inputs below (code, not the model):\nWeekly Content Planner: price $6.00, fees $1.02 a sale, net $4.98 a sale (83% margin). Start-up $15.00. Break-even 4 sales. 90 days [assumption]: conservative 5 sales, revenue $30.00, profit $9.90; baseline 15 sales, revenue $90.00, profit $59.70; optimistic 40 sales, revenue $240.00, profit $184.20.\nHabit Tracker: price $4.00, net $3.30 a sale. Break-even 5 sales. 90 days [assumption]: conservative 3 sales, revenue $12.00, profit -$5.10; baseline 10 sales, revenue $40.00, profit $18.00; optimistic 20 sales, revenue $80.00, profit $51.00.\n\nProse.";

describe("results: goal, forecast and verdict", () => {
  it("reads the goal from the plan's words", () => {
    expect(parseGoal(["x", "Goal of $100 from 5 paying customers within 30 days of launch"])).toEqual({ amountUsd: 100, customers: 5, days: 30 });
    expect(parseGoal(["no goal here"])).toBeNull();
  });
  it("takes the forecast for the recommended product from the computed table", () => {
    expect(parseForecast(COSTING, "We recommend the Habit Tracker.")).toEqual({ product: "Habit Tracker", baselineSales: 10, baselineRevenueUsd: 40, breakEvenSales: 5 });
    expect(parseForecast(COSTING)).toMatchObject({ product: "Weekly Content Planner", baselineSales: 15 });
    expect(parseForecast("prose only")).toBeNull();
  });
  it("judges met, behind, missed and not started", () => {
    const goal = { amountUsd: 100, customers: 5, days: 30 };
    expect(judgeResults(goal, null, { customers: 6, netUsd: 120, firstPaidOn: "2026-12-20" }, 12).status).toBe("met");
    expect(judgeResults(goal, null, { customers: 0, netUsd: 0, firstPaidOn: null }, 20).status).toBe("behind");
    expect(judgeResults(goal, null, { customers: 0, netUsd: 0, firstPaidOn: null }, 3).status).toBe("on_track");
    expect(judgeResults(goal, null, { customers: 2, netUsd: 30, firstPaidOn: "2026-12-20" }, 31).status).toBe("missed");
    expect(judgeResults(goal, null, { customers: 0, netUsd: 0, firstPaidOn: null }, null).status).toBe("not_started");
  });
});

describe("Benjaire's own figures for the money steps", () => {
  it("sends nothing until Atlas has counts, then the latest count per business source only", async () => {
    expect(await businessData(db)).toBeNull();
    for (const [source, total, day] of [["shop_orders", 3, "2026-12-15"], ["shop_orders", 4, "2026-12-16"], ["commerce_products", 2, "2026-12-16"], ["career_applications", 9, "2026-12-16"]] as const)
      await db.query(
        "INSERT INTO atlas.business_counts (source, total, by_status, figures, counted_at, run_ref, idempotency_key, created_by) VALUES ($1, $2, '{}', '{}', $3::timestamptz, 'run-1', $4, 'test')",
        [source, total, `${day}T08:00:00Z`, `bc-${source}-${day}`],
      );
    const sale = (n: number, gross: number, refund: number, live = true, mission: string | null = null) =>
      db.query(
        "INSERT INTO atlas.commerce_payments (provider, order_ref, paid_on, currency, gross_cents, refund_cents, livemode, mission_code, verified_by, verified_at) VALUES ('stripe', $1, current_date - 2, 'usd', $2, $3, $4, $5, 'stripe-sales-feed', now())",
        [`cs_${live ? "live" : "test"}_${n}`, gross, refund, live, mission],
      );
    await sale(1, 600, 0, true, "MIS-PASSION");
    await sale(2, 600, 600);
    await sale(3, 900, 0, false);
    const data = await businessData(db);
    // Career applications are not business figures for a product mission; sales come in sales_signal (#745).
    expect(data!.counts).toEqual([
      { source: "commerce_products", total: 2, counted_on: "2026-12-16" },
      { source: "shop_orders", total: 4, counted_on: "2026-12-16" },
    ]);
    expect(JSON.stringify(data)).not.toMatch(/cs_live|pi_|@/);
  });

  it("compares the goal, the forecast and Stripe sales tagged with the mission's code", async () => {
    const m = {
      id: "00000000-0000-4000-8000-000000000001", code: "MIS-PASSION", mode: "live", state: "COMPLETED",
      objective: "Path to First Revenue", desired_outcome: null, plan: { notes: ["Goal of $100 from 5 paying customers within 30 days of launch"] },
      completed_at: new Date(Date.now() - 5 * 86_400_000).toISOString(),
    } as unknown as Parameters<typeof missionResults>[1];
    const r = await missionResults(db, m);
    expect(r).toMatchObject({ goal: { amountUsd: 100, customers: 5, days: 30 }, forecast: null, actual: { customers: 1, netUsd: 6 }, day: 5, status: "on_track" });
    expect(await missionResults(db, { ...m, mode: "dry_run" } as typeof m)).toBeNull();
    // A mission no sale is tagged with counts every live Stripe sale since acceptance, and says so.
    const other = await missionResults(db, { ...m, code: "MIS-OTHER" } as typeof m);
    expect(other).toMatchObject({ actual: { customers: 1, netUsd: 6 } });
    expect(other!.summary).toContain("none is tagged with MIS-OTHER yet");
  });
});

describe("refusals a retry can't fix", () => {
  it("recognizes the orchestrator's nothing-ran refusals and nothing else", () => {
    expect(unfixableByRetry("No product_growth adapter is built in n8n yet, so nothing ran.")).toBe(true);
    expect(unfixableByRetry('benjaire-product-lab is not granted making files (design.render) in Atlas, so nothing ran for "Make".')).toBe(true);
    expect(unfixableByRetry("The task budget ($0.05) is too small for one model call, so nothing ran.")).toBe(true);
    expect(unfixableByRetry("Anthropic error: overloaded_error")).toBe(false);
    expect(unfixableByRetry("The research found no sources Atlas can check.")).toBe(false);
  });
});

describe("a crew that failed its own checks (VELOCITY-001)", () => {
  it("recognizes the worker's two quality failures and nothing else", () => {
    expect(failedOwnChecks("The crew finished but 7 check(s) failed, so nothing is offered as a result.")).toBe(true);
    expect(failedOwnChecks("Stopped before the crew finished: steps: niche_scout used all 3 steps without an answer that passed its checks.")).toBe(true);
    expect(failedOwnChecks("Stopped before the crew finished: refused: Atlas did not answer: failed Gemini was still busy (2 tries).")).toBe(false);
    expect(failedOwnChecks("Not claimed before the task deadline.")).toBe(false);
    expect(failedOwnChecks("No report before the task's time limit.")).toBe(false);
  });

  it("names the checks, folds repeats on numbered items, and caps the list", () => {
    const summary = "The crew finished but 8 check(s) failed, so nothing is offered as a result.";
    const f = [summary, ...[1, 2, 4, 5, 6, 7, 8].map((n) => `security_review: security_review.F${n}.evidence: cite the data blocks Atlas sent`), "action_plan: action_plan.3: a step that changes production, access or spending must say needs_approval"];
    expect(checkList(summary, f)).toBe(
      "Failed checks: security_review evidence: cite the data blocks Atlas sent (7 times); action_plan: a step that changes production, access or spending must say needs_approval.",
    );
    expect(checkList(summary, [summary])).toBe("");
    expect(checkList("x", ["ops_review: no JSON answer"])).toBe("Failed checks: ops_review: no JSON answer.");
    const many = Array.from({ length: 8 }, (_, i) => `step${i}: wrong ${i}`);
    expect(checkList("x", many)).toMatch(/; and 3 more\.$/);
  });
});
