import { describe, expect, it } from "vitest";
import { needsYouCount, needsYouList, OUTSIDE_KINDS } from "./needsYouList";
import { needsYou, type Source, type TodayInputs } from "./today";
import type { MissionView } from "../missions/types";
import type { DecisionView } from "../decisions/types";
import type { PendingApprovalRow } from "../strategy/decisions";
import type { AttentionItem } from "../lib/derive";
import type { Proposal } from "../approvals/proposals";

const NOW = new Date("2026-12-21T12:00:00Z");
const ok = <T,>(rows: T[]): Source<T> => ({ ok: true, rows });
const off = { ok: false as const, why: "Only on the web page" };

const mission = (o: Partial<MissionView>): MissionView =>
  ({ id: "m1", code: "ATLAS-009", title: "Etsy listing refresh", state: "AWAITING_APPROVAL", approvalId: "ap-m1", coordinator: "agent-operations-lead", mode: "live", budgetUsd: 3, goalId: "g1", deadline: null, stateReason: null, progress: { done: 0, total: 4, blocked: 0, awaitingApproval: 0 }, updatedAt: "2026-12-21T10:00:00Z", completedAt: null, tasks: [], ...o }) as MissionView;
const decision = (o: Partial<DecisionView>): DecisionView =>
  ({ id: "d1", code: "DEC-004", title: "Launch price", state: "awaiting_approval", stateLabel: "Awaiting approval", proposingAgent: "trade-desk", goalId: "g1", createdAt: "2026-12-21T07:00:00Z", updatedAt: "2026-12-21T07:00:00Z", ...o }) as DecisionView;
const approval = (o: Partial<PendingApprovalRow>): PendingApprovalRow => ({ id: "a1", kind: "other", proposed_action: "Archive the old draft", context: null, area: "business", requested_by: "benjaire-ops-monitor", goal_code: null, created_at: "2026-12-20T12:00:00Z", expires_at: null, ...o });
const attention = (o: Partial<AttentionItem>): AttentionItem => ({ id: "x1", severity: "high", title: "CI failing", detail: "benjaire.com", ...o }) as AttentionItem;
const rerun = { id: "r1", title: "Re-run failed jobs", repo: "benjaire.com", at: "2026-12-21T09:00:00Z" } as Proposal;

const inputs = (o: Partial<TodayInputs> = {}): TodayInputs => ({
  now: NOW,
  goals: ok([]),
  measurements: ok([]),
  approvals: ok([]),
  missions: ok([]),
  decisions: ok([]),
  reruns: [],
  attention: [],
  ...o,
});

describe("Needs you list", () => {
  it("is Today's own list, minus the Fix items that belong to the alert pills", () => {
    const i = inputs({ decisions: ok([decision({})]), missions: ok([mission({})]), approvals: ok([approval({})]), reruns: [rerun], attention: [attention({})] });
    const list = needsYouList(i);
    const today = needsYou(i).filter((l) => l.verb !== "Fix");
    expect(list.items.map((x) => x.id)).toEqual(today.map((x) => x.id));
    expect(list.items.some((x) => x.id.startsWith("attention:"))).toBe(false);
    expect(list.counts).toEqual({ Approve: 3, Decide: 1, Review: 0 });
    expect(needsYouCount(list)).toBe("4");
  });

  it("approves a mission plan in place with the same two calls as the mission card", () => {
    const [it0] = needsYouList(inputs({ missions: ok([mission({})]) })).items;
    expect(it0.inline).toEqual({ kind: "mission-plan", approvalId: "ap-m1", missionId: "m1" });
    expect(it0.leavesAtlas).toBe(false);
    expect(it0.detail).toBe("Mission plan · 4 steps · Live, up to $3.00");
    expect(it0.agentId).toBe("agent-operations-lead");
  });

  it("opens step approvals and reviews instead of approving them in place", () => {
    const running = mission({ state: "RUNNING", approvalId: null, progress: { done: 2, total: 4, blocked: 0, awaitingApproval: 1 } });
    const review = mission({ id: "m2", code: "ATLAS-008", state: "REVIEW", approvalId: null });
    const items = needsYouList(inputs({ missions: ok([running, review]) })).items;
    expect(items.map((x) => [x.verb, x.inline])).toEqual([["Approve", null], ["Review", null]]);
  });

  it("never offers one-tap approval for anything that leaves Atlas", () => {
    for (const kind of OUTSIDE_KINDS) {
      const [it0] = needsYouList(inputs({ approvals: ok([approval({ kind })]) })).items;
      expect(it0.leavesAtlas).toBe(true);
      expect(it0.inline).toBeNull();
    }
    // A change to a fact Khaneil owns stays in Atlas but still opens, so the change is read first.
    const [fact] = needsYouList(inputs({ approvals: ok([approval({ kind: "fact_change" })]) })).items;
    expect([fact.leavesAtlas, fact.inline]).toEqual([false, null]);
    const [other] = needsYouList(inputs({ approvals: ok([approval({ context: "Old draft from Dec 2" })]) })).items;
    expect(other.inline).toEqual({ kind: "approval", approvalId: "a1" });
    expect(other.detail).toBe("Old draft from Dec 2");
    expect(other.agentId).toBe("benjaire-ops-monitor");
  });

  it("decisions open their card and name the agent that proposed them", () => {
    const [d] = needsYouList(inputs({ decisions: ok([decision({})]) })).items;
    expect([d.verb, d.inline, d.agentId]).toEqual(["Decide", null, "trade-desk"]);
  });

  it("says when it can't read anything instead of showing zero", () => {
    const list = needsYouList(inputs({ missions: off, decisions: off, approvals: off }));
    expect(list.readable).toBe(false);
    expect(list.missing).toHaveLength(3);
    expect(needsYouCount(list)).toBe("–");
    const partial = needsYouList(inputs({ decisions: off }));
    expect([partial.readable, partial.missing]).toEqual([true, ["Decisions: Only on the web page"]]);
    expect(needsYouCount(partial)).toBe("0");
  });
});
