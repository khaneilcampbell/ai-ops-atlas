import { describe, expect, it } from "vitest";
import { needsYouCount, needsYouLabel, needsYouList, OUTSIDE_KINDS } from "./needsYouList";
import { needsYou, type Source, type TodayInputs } from "./today";
import type { MissionView } from "../missions/types";
import type { DecisionView } from "../decisions/types";
import type { PendingApprovalRow } from "../strategy/decisions";
import type { AttentionItem } from "../lib/derive";
import type { Proposal } from "../approvals/proposals";
import type { Watch } from "../alerts/alerts";

const NOW = new Date("2026-12-21T12:00:00Z");
const ok = <T,>(rows: T[]): Source<T> => ({ ok: true, rows });
const off = { ok: false as const, why: "Only on the web page" };

const mission = (o: Partial<MissionView>): MissionView =>
  ({ id: "m1", code: "ATLAS-009", title: "Etsy listing refresh", state: "AWAITING_APPROVAL", approvalId: "ap-m1", coordinator: "agent-operations-lead", mode: "live", budgetUsd: 3, goalId: "g1", deadline: null, stateReason: null, progress: { done: 0, total: 4, blocked: 0, awaitingApproval: 0 }, updatedAt: "2026-12-21T10:00:00Z", completedAt: null, tasks: [], ...o }) as MissionView;
const decision = (o: Partial<DecisionView>): DecisionView =>
  ({ id: "d1", code: "DEC-004", title: "Launch price", state: "awaiting_approval", stateLabel: "Awaiting approval", proposingAgent: "trade-desk", goalId: "g1", createdAt: "2026-12-21T07:00:00Z", updatedAt: "2026-12-21T07:00:00Z", ...o }) as DecisionView;
const approval = (o: Partial<PendingApprovalRow>): PendingApprovalRow => ({ id: "a1", kind: "other", proposed_action: "Archive the old draft", context: null, area: "business", requested_by: "benjaire-ops-monitor", goal_code: null, created_at: "2026-12-20T12:00:00Z", expires_at: null, ...o });
const attention = (o: Partial<AttentionItem>): AttentionItem => ({ id: "x1", severity: "high", title: "CI failing", detail: "benjaire.com", ...o }) as AttentionItem;
const alert = (id: string, state: "failing" | "silent" = "failing"): Watch => ({ agent: { id, name: `Agent ${id}` }, state, detail: "Latest run failed", last: null, key: `${id}:k`, since: "2026-12-21T08:00:00Z" }) as unknown as Watch;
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
  it("is Today's own list, Fix items included, so every view shows one number", () => {
    const i = inputs({ decisions: ok([decision({})]), missions: ok([mission({})]), approvals: ok([approval({})]), reruns: [rerun], attention: [attention({})] });
    const list = needsYouList(i);
    expect(list.items.map((x) => x.id)).toEqual(needsYou(i).map((x) => x.id));
    expect(list.counts).toEqual({ Approve: 3, Decide: 1, Review: 0, Fix: 1 });
    expect(list.kinds).toEqual({ approval: 4, review: 0, intervention: 1, information: 0, recoverable: 0 });
    expect(needsYouCount(list)).toBe("5");
    expect(needsYouLabel(list)).toBe("5 waiting");
  });

  it("nothing waiting, with every source read, is a real zero", () => {
    const list = needsYouList(inputs());
    expect([list.items.length, list.complete, needsYouCount(list), needsYouLabel(list)]).toEqual([0, true, "0", "Nothing waits for you"]);
  });

  it("sorts what doesn't wait on Khaneil into notes that are never counted", () => {
    const list = needsYouList(inputs({ attention: [attention({ id: "agent:a:stale", severity: "medium", title: "Quiet agent" }), attention({ id: "repo:x:error", severity: "medium", title: "x", target: { kind: "repo", id: "x" } })] }));
    expect(needsYouCount(list)).toBe("0");
    expect(list.notes.map((n) => [n.kind, n.title])).toEqual([["information", "Quiet agent"], ["recoverable", "x"]]);
    expect([list.kinds.information, list.kinds.recoverable]).toEqual([1, 1]);
  });

  it("shows a thing reached through two sources once, on the record that owns it", () => {
    const plan = mission({ approvalId: "ap-plan" });
    const dec = decision({ approvalId: "ap-dec" });
    const steps = mission({ id: "m3", code: "ATLAS-010", state: "RUNNING", approvalId: null, progress: { done: 1, total: 3, blocked: 0, awaitingApproval: 1 }, tasks: [{ id: "t1", state: "awaiting_approval", approvalId: "ap-step" }] as MissionView["tasks"] });
    const rows = [approval({ id: "ap-plan" }), approval({ id: "ap-dec" }), approval({ id: "ap-step", proposed_action: "Let Leila run the scan" })];
    const list = needsYouList(inputs({ missions: ok([plan, steps]), decisions: ok([dec]), approvals: ok(rows) }));
    expect(list.items.map((x) => x.id).sort()).toEqual(["approval:ap-step", "decision:d1", "mission:m1"]);
    // The plan still approves the mission's way (decide, then advance), not as a bare approval row.
    expect(list.items.find((x) => x.id === "mission:m1")?.inline).toEqual({ kind: "mission-plan", approvalId: "ap-plan", missionId: "m1" });
    // When the step's approval row can't be read, the mission's own "steps to approve" line stays.
    const unread = needsYouList(inputs({ missions: ok([steps]), approvals: off }));
    expect(unread.items.map((x) => x.id)).toEqual(["mission:m3"]);
  });

  it("an agent with a failed run, an open alert and failing CI is one Fix line", () => {
    const run = attention({ id: "agent:a1:run", title: "Agent a1", target: { kind: "agent", id: "a1" }, repository: "khaneilcampbell/benjaire.com" });
    const ci = attention({ id: "repo:khaneilcampbell/benjaire.com:ci", target: { kind: "repo", id: "khaneilcampbell/benjaire.com" } });
    const list = needsYouList(inputs({ attention: [run, ci], alerts: [alert("a1"), alert("a2", "silent")] }));
    expect(list.items.map((x) => x.id)).toEqual(["attention:agent:a1:run", "alert:a2"]);
    expect(list.items.map((x) => x.agentId)).toEqual(["a1", "a2"]);
    expect(list.items[1].detail).toBe("Silent · Latest run failed");
  });

  it("drops by one in every view once an approval is decided", () => {
    const before = needsYouList(inputs({ approvals: ok([approval({}), approval({ id: "a2" })]) }));
    const after = needsYouList(inputs({ approvals: ok([approval({ id: "a2" })]) }));
    expect([needsYouCount(before), needsYouCount(after)]).toEqual(["2", "1"]);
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
    // One source not reached and nothing in the rest: still a dash, never "0".
    const partial = needsYouList(inputs({ decisions: off }));
    expect([partial.readable, partial.complete, partial.missing]).toEqual([true, false, ["Decisions: Only on the web page"]]);
    expect(needsYouCount(partial)).toBe("–");
    expect(needsYouLabel(partial)).toBe("Can't tell what waits (decisions not reached)");
    // Something found while a source is missing: the number, said as "at least".
    const some = needsYouList(inputs({ decisions: off, approvals: ok([approval({})]) }));
    expect([needsYouCount(some), needsYouLabel(some)]).toEqual(["1", "At least 1 waiting (decisions not reached)"]);
    // Still loading counts as not read yet.
    expect(needsYouCount(needsYouList(inputs({ missions: { ok: false, why: "loading" } })))).toBe("–");
  });
});
