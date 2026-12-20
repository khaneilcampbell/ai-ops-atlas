import { describe, expect, it } from "vitest";
import { decideOn, fetchDecisions, postDecision } from "./client";
import { canMove, actionsUnlocked, DECISION_STATES, verdictTarget, isTerminal } from "./lifecycle";
import { operationRule } from "./actions";
import { decisionBinding, materialChanges, parseProposal, planHash, planMaxCost } from "./proposal";
import { bindingHash } from "../executive/control/policy";
import { sampleProposal } from "./fixtures";

describe("decision lifecycle", () => {
  it("has the twelve states of the brief", () => {
    expect(DECISION_STATES).toHaveLength(12);
  });
  it("never jumps from draft to approved", () => {
    expect(canMove("draft", "approved")).toBe(false);
    expect(canMove("awaiting_approval", "approved")).toBe(true);
  });
  it("unlocks actions only when approved or executing", () => {
    for (const s of DECISION_STATES) expect(actionsUnlocked(s)).toBe(["approved", "approved_with_conditions", "executing"].includes(s));
  });
  it("rejected and closed are final", () => {
    expect(isTerminal("rejected")).toBe(true);
    expect(isTerminal("closed")).toBe(true);
  });
  it("refuses verdicts that don't fit the state", () => {
    expect(verdictTarget("draft", "approve").ok).toBe(false);
    expect(verdictTarget("executed", "cancel").ok).toBe(false);
    expect(verdictTarget("approved", "cancel")).toEqual({ ok: true, to: "closed" });
    expect(verdictTarget("awaiting_approval", "defer")).toEqual({ ok: true, to: "awaiting_approval" });
  });
});

describe("decision proposals", () => {
  it("accepts a complete proposal", () => {
    const p = parseProposal(sampleProposal());
    expect(p.ok).toBe(true);
  });
  it("lists every missing part at once", () => {
    const p = parseProposal({ title: "x" });
    expect(p.ok).toBe(false);
    if (!p.ok) expect(p.problems.length).toBeGreaterThan(8);
  });
  it("refuses an agent reviewing its own proposal", () => {
    const p = parseProposal(sampleProposal({ reviewers: ["agent-operations-lead"] }));
    expect(p.ok).toBe(false);
  });
  it("refuses figures without a basis, and unknown figures with a value", () => {
    expect(parseProposal(sampleProposal({ costs: [{ label: "Fees", value: 1, unit: "USD" }] })).ok).toBe(false);
    expect(parseProposal(sampleProposal({ costs: [{ label: "Fees", value: 1, unit: "USD", basis: "unknown" }] })).ok).toBe(false);
  });
  it("refuses operations and targets outside the rules", () => {
    const plan = (params: Record<string, unknown>, tool = "github", operation = "open_draft_pr") => sampleProposal({ actionPlan: [{ key: "a1", tool, operation, params }] });
    const good = (sampleProposal().actionPlan as { params: Record<string, unknown> }[])[0].params;
    expect(parseProposal(plan(good, "github", "merge_pr")).ok).toBe(false);
    expect(parseProposal(plan({ ...good, repo: "khaneilcampbell/ai-ops-atlas" })).ok).toBe(false);
    expect(parseProposal(plan({ ...good, draft: false })).ok).toBe(false);
    expect(parseProposal(plan({ ...good, path: "index.html" })).ok).toBe(false);
    expect(parseProposal(plan({ ...good, extra: "x" })).ok).toBe(false);
  });
  it("binds approval to the exact plan", async () => {
    const p = parseProposal(sampleProposal());
    if (!p.ok) throw new Error("bad sample");
    const h1 = await planHash(p.value.actionPlan);
    const changed = structuredClone(p.value.actionPlan);
    changed[0].params.title = "Add a different page title here";
    const h2 = await planHash(changed);
    expect(h1).not.toBe(h2);
    const b = (h: string) => bindingHash(decisionBinding({ id: "d1", planHash: h, maxCostUsd: planMaxCost(p.value.actionPlan), version: 1, proposingAgent: "agent-operations-lead" }));
    expect(await b(h1)).not.toBe(await b(h2));
  });
  it("tells material changes from wording", () => {
    const a = parseProposal(sampleProposal());
    const b = parseProposal(sampleProposal({ benefits: "Different wording of the same benefit." }));
    const c = parseProposal(sampleProposal({ risks: [{ risk: "New risk found", likelihood: "high", mitigation: "Stop and ask Khaneil." }] }));
    if (!a.ok || !b.ok || !c.ok) throw new Error("bad sample");
    expect(materialChanges(a.value, b.value)).toEqual([]);
    expect(materialChanges(a.value, c.value)).toEqual(["risks"]);
  });
  it("takes the spend cap from the operation rules, not the agent", () => {
    expect(operationRule("github", "open_draft_pr")?.maxCostUsd).toBe(0);
    expect(operationRule("github", "open_draft_pr")?.status).toBe("documented");
  });
});

describe("decisions in the Mac app", () => {
  const never = (() => {
    throw new Error("no fetch");
  }) as unknown as typeof fetch;
  const id = "0b9c8f4e-3d2a-4c1b-9e8f-7a6b5c4d3e2f";

  it("reads the list and each decision's history with the sync key, never the page's fetch", async () => {
    const asked: string[] = [];
    const ask = async (_c: string, a?: Record<string, unknown>) => {
      const kind = String(a?.kind);
      asked.push(kind);
      if (kind === "missions/decisions") return { decisions: [{ id, code: "DEC-1" }] };
      return { decision: { id }, events: [], actions: [] };
    };
    const r = await fetchDecisions(never, false, true, ask);
    expect(asked).toEqual(["missions/decisions", `missions/decisions/${id}`]);
    expect(r.state === "ready" && Object.keys(r.details)).toEqual([id]);
    expect((await fetchDecisions(never, false, true, async () => ({ nope: 1 }))).state).toBe("error");
    expect((await fetchDecisions(never, false, true, async () => null)).state).toBe("off");
  });

  it("decides and checks through the Rust shell, which asks for Touch ID before a verdict", async () => {
    const asked: unknown[] = [];
    const ask = async (c: string, a?: Record<string, unknown>) => (asked.push([c, a]), { status: 200, body: { message: "Approved." } });
    expect(await postDecision(`${id}/decide`, { verdict: "approve" }, never, true, ask)).toEqual({ ok: true, message: "Approved." });
    expect(asked).toEqual([["live_owner_act", { path: `missions/decisions/${id}/decide`, body: { verdict: "approve" }, reason: "decide a proposal", idempotencyKey: null }]]);
    const refused = await postDecision("verify", {}, never, true, async () => ({ status: 409, body: { message: "Stale.", problems: ["Plan changed."] } }));
    expect(refused).toEqual({ ok: false, message: "Stale. Plan changed." });
    expect(typeof decideOn).toBe("function");
  });
});
