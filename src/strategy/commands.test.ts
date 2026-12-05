import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { EMPTY_DATA } from "../business/types";
import { runCommand } from "./commands";
import type { DashboardInput } from "./dashboard";
import { DEFAULT_WEIGHTS } from "./decisions";
import { LIFE_STRATEGY_SEEDS } from "./seeds";
import { withStoredGoals } from "./stored";

const NOW = new Date("2026-12-05T15:00:00Z");
const input = (seeds = LIFE_STRATEGY_SEEDS): DashboardInput => ({ seeds, measurements: [], business: EMPTY_DATA, tasks: [], agents: catalog.agents, now: NOW });
const run = (t: string, i: DashboardInput = input()) => runCommand(t, i, DEFAULT_WEIGHTS);

describe("Life Strategy commands", () => {
  it("answer a brief, the queue, objectives and reports from records, each line with a source", () => {
    for (const q of ["Brief me", "What needs my decision?", "How are my objectives?", "Weekly review", "monthly report", "Show my indicators"]) {
      const a = run(q);
      expect(a.kind, q).toBe("answer");
      if (a.kind === "answer") expect(a.lines.every((l) => l.source.length > 0), q).toBe(true);
    }
    expect(run("Brief me")).toMatchObject({ title: "Daily brief · Yusuf Demir", open: "Intelligence" });
  });

  it("open a page by name", () => {
    expect(run("open settings")).toEqual({ kind: "open", page: "Settings", text: "Opening Settings." });
    expect(run("show my vision")).toMatchObject({ kind: "open", page: "Life Vision" });
  });

  it("never act for Khaneil: approvals, confirmations and money go to the page", () => {
    for (const q of ["approve the domain purchase", "confirm LS-004", "pay the invoice", "send the email", "publish the workflow"]) expect(run(q).kind, q).toBe("refused");
    expect(run("approve it")).toMatchObject({ open: "Decisions" });
  });

  it("keep personal figures off the console", () => {
    const seeds = withStoredGoals(LIFE_STRATEGY_SEEDS, [{ id: "0b8f8a6e-6a51-4c1e-9d43-2f7c9e3b1a10", code: "LS-005", title: "Debt", description: null, status: "active", target_date: null, target_value: "0", baseline_value: "20000", budget_limit_usd: null, owner_confirmed_at: "2026-12-01T00:00:00Z", archived_at: null, version: 1, updated_at: "2026-12-01T00:00:00Z" }]);
    const i = { ...input(seeds), measurements: [{ goalCode: "LS-005", value: 15000, unit: "usd" as const, measuredAt: "2026-12-03T00:00:00Z", source: "Statement", evidenceUrl: null, origin: "owner" as const, ownerVerifiedAt: "2026-12-03T00:00:00Z" }] };
    const a = run("show my numbers", i);
    expect(JSON.stringify(a)).not.toMatch(/15,?000/);
    expect(JSON.stringify(a)).toMatch(/Outstanding debt: recorded/);
  });

  it("say what it can do when it doesn't know", () => {
    expect(run("sing a song")).toMatchObject({ kind: "unknown", text: expect.stringMatching(/Brief me/) });
  });
});
