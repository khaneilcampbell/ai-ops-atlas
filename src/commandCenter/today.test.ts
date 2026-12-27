import { describe, expect, it } from "vitest";
import { buildToday, type Source, type TodayInputs } from "./today";
import type { MissionView } from "../missions/types";
import type { DecisionView } from "../decisions/types";
import type { StoredGoalRow, StoredMeasurementRow } from "../strategy/stored";
import type { PendingApprovalRow } from "../strategy/decisions";
import type { AttentionItem } from "../lib/derive";

const NOW = new Date("2026-12-14T12:00:00Z");
const ok = <T,>(rows: T[]): Source<T> => ({ ok: true, rows });
const off = { ok: false as const, why: "Only on the web page" };

const goal = (o: Partial<StoredGoalRow>): StoredGoalRow =>
  ({ id: "g1", code: "LS-001", title: "Career goal", description: null, status: "active", target_date: null, target_value: null, baseline_value: null, budget_limit_usd: null, owner_confirmed_at: null, archived_at: null, version: 1, ...o }) as StoredGoalRow;
const mission = (o: Partial<MissionView>): MissionView =>
  ({ id: "m1", code: "ATLAS-002", title: "Mission", state: "REVIEW", goalId: null, deadline: null, stateReason: null, progress: { done: 1, total: 3, blocked: 0, awaitingApproval: 0 }, updatedAt: "2026-12-04T12:00:00Z", completedAt: null, ...o }) as MissionView;
const decision = (o: Partial<DecisionView>): DecisionView =>
  ({ id: "d1", code: "DEC-001", title: "Case-study page", state: "awaiting_approval", stateLabel: "Awaiting approval", goalId: null, createdAt: "2026-12-11T10:00:00Z", updatedAt: "2026-12-11T10:00:00Z", ...o }) as DecisionView;
const measure = (o: Partial<StoredMeasurementRow>): StoredMeasurementRow => ({ goal_code: "LS-001", value: 0, unit: "USD", measured_at: "2026-12-13T08:00:00Z", source: "Stripe", evidence_url: null, origin: "n8n", owner_verified_at: null, ...o });

const base = (o: Partial<TodayInputs> = {}): TodayInputs => ({
  now: NOW,
  goals: ok([goal({})]),
  measurements: ok([]),
  approvals: ok([]),
  missions: ok([]),
  decisions: ok([]),
  reruns: [],
  attention: [],
  ...o,
});

describe("Today", () => {
  it("says nothing waits when every source is empty", () => {
    const t = buildToday(base());
    expect(t.needs).toEqual([]);
    expect(t.answers.needs).toBe("Nothing waits for you");
    expect(t.answers.happened).toBe("No result measured this week");
    expect(t.goals?.[0].latest).toBeNull();
    // An idle active goal becomes the next action instead of an invented task.
    expect(t.next?.verb).toBe("Plan");
  });

  it("lists production as it is on Dec 14: one decision and one mission in review, neither with a goal", () => {
    const t = buildToday(base({ missions: ok([mission({})]), decisions: ok([decision({})]) }));
    expect(t.needs.map((n) => n.verb)).toEqual(["Decide", "Review"]);
    expect(t.needs[0].detail).toContain("no goal linked");
    expect(t.needs[1].detail).toContain("for 10 days");
    expect(t.noGoal).toHaveLength(2);
    expect(t.next?.title).toContain("DEC-001");
  });

  it("asks to link only unlinked missions, not standalone ones that say why they have no goal (UX-003A)", () => {
    const t = buildToday(
      base({
        missions: ok([
          mission({ id: "p", code: "ATLAS-016", state: "RUNNING", constraints: ["No goal, because it is a standing Operations & Governance program mission (ATLAS-CONT-001)."] }),
          mission({ id: "u", code: "ATLAS-017", state: "RUNNING", constraints: [] }),
        ]),
      }),
    );
    expect(t.noGoal.map((l) => l.title)).toEqual(["ATLAS-017 · Mission"]);
  });

  it("puts urgent items first: high attention and approvals about to expire", () => {
    const attention: AttentionItem[] = [{ id: "a", severity: "high", title: "CI failing", detail: "main", target: { kind: "repo", id: "o/r" } }, { id: "b", severity: "low", title: "Minor", detail: "" }];
    const approvals: PendingApprovalRow[] = [{ id: "p", kind: "spend", proposed_action: "Raise cap", context: null, area: "finance", requested_by: "andre", goal_code: null, created_at: "2026-12-14T00:00:00Z", expires_at: "2026-12-14T18:00:00Z" }];
    const t = buildToday(base({ attention, approvals: ok(approvals), decisions: ok([decision({})]) }));
    expect(t.needs.map((n) => n.verb)).toEqual(["Fix", "Approve", "Decide"]);
    expect(t.needs.filter((n) => n.urgent)).toHaveLength(2);
    expect(t.needs[0].open).toEqual({ to: "repo", id: "o/r" });
    expect(t.answers.needs).toBe("3 things, 2 urgent");
    expect(t.results?.exceptions).toBe(1);
  });

  it("ties missions and decisions to their goal and shows the latest measurement", () => {
    const t = buildToday(
      base({
        missions: ok([mission({ goalId: "g1", state: "RUNNING" })]),
        decisions: ok([decision({ goalId: "g1" })]),
        measurements: ok([measure({ value: 0, measured_at: "2026-12-01T00:00:00Z" }), measure({ value: 50, measured_at: "2026-12-13T00:00:00Z", owner_verified_at: "2026-12-13T01:00:00Z" })]),
      }),
    );
    expect(t.goals?.[0].work.map((w) => w.code)).toEqual(["ATLAS-002", "DEC-001"]);
    expect(t.goals?.[0].latest).toMatchObject({ value: "50 USD", verified: true });
    expect(t.noGoal).toEqual([]);
    expect(t.results).toMatchObject({ measured: 1, verified: 1 });
    expect(t.answers.matters).toBe("Career goal");
  });

  it("finds blocked, failed and overdue missions", () => {
    const t = buildToday(base({ missions: ok([mission({ id: "a", state: "FAILED" }), mission({ id: "b", state: "RUNNING", progress: { done: 0, total: 2, blocked: 1, awaitingApproval: 0 } }), mission({ id: "c", state: "RUNNING", deadline: "2026-12-01T00:00:00Z" }), mission({ id: "d", state: "COMPLETED", deadline: "2026-12-01T00:00:00Z" })]) }));
    expect(t.blocked.map((b) => b.id)).toEqual(["blocked:a", "blocked:b", "blocked:c"]);
    expect(t.blocked[0].urgent).toBe(true);
  });

  it("never shows zero for a source it couldn't read", () => {
    const t = buildToday(base({ goals: off, measurements: off, missions: off, decisions: off, approvals: off }));
    expect(t.goals).toBeNull();
    expect(t.results).toBeNull();
    // A dash, with the source named; the page's banner says why (Dec 21).
    expect(t.answers.matters).toBe("—");
    expect(t.answers.mattersNote).toBe("Goals not reached");
    expect(t.answers.happened).toBe("—");
    expect(t.answers.happenedNote).toBe("Results not reached");
    // Never "Nothing waits for you" when the sources weren't read.
    expect(t.answers.needs).toBe("—");
    expect(t.answers.needsNote).toBe("Not every source was reached");
    expect(t.missing).toHaveLength(4);
  });

  it("ignores archived and proposed goals", () => {
    const t = buildToday(base({ goals: ok([goal({ id: "a", status: "proposed" }), goal({ id: "b", archived_at: "2026-12-01" })]) }));
    expect(t.goals).toEqual([]);
    expect(t.answers.matters).toBe("No active goal yet");
  });
});
