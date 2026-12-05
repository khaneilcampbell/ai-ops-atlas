import { describe, expect, it } from "vitest";
import { emptyState, processEvent, type EngineContext, type EngineState } from "./engine";
import { FIXTURE_GOAL, FIXTURE_KNOWLEDGE, FIXTURE_MEETUP, FIXTURE_NOW, FIXTURE_PEOPLE } from "./fixtures";
import { DEFAULT_POLICY, effectivePolicy, REASONING_LIMITS, SERVER_CEILING, type IntelligencePolicy } from "./policy";
import { overviewOf } from "./metrics";
import type { Reasoner } from "./protocol";
import type { EncounterEvent, KnowledgeItem } from "./types";

// The end-to-end acceptance scenario Khaneil set (docs/social-intelligence/acceptance.md), on clearly labelled
// demonstration data, then the negative scenarios. Each `it` names the step or case it proves.

const people = new Map(FIXTURE_PEOPLE.map((p) => [p.id, p]));
const DAY = "2026-12-05";
const ctx = (over: Partial<EngineContext> = {}): EngineContext => ({
  participants: people,
  knowledge: FIXTURE_KNOWLEDGE,
  goals: [FIXTURE_GOAL],
  policy: effectivePolicy(DEFAULT_POLICY),
  now: FIXTURE_NOW,
  day: DAY,
  localHour: 10,
  sleep: async () => {},
  ...over,
});
/** Levels 2 and 3 as they will be once Khaneil raises the budget (still off in SERVER_CEILING). */
const reasoningOn = (): IntelligencePolicy => effectivePolicy({ ...DEFAULT_POLICY, mode: "balanced", ...REASONING_LIMITS }, { ...SERVER_CEILING, mode: "balanced", ...REASONING_LIMITS });

async function meet(state = emptyState(DAY), c = ctx(), event: EncounterEvent = FIXTURE_MEETUP) {
  return processEvent(state, event, c);
}

describe("acceptance: Nina, Grace and Elijah at the café", () => {
  it("1-4: detects the meetup, checks relevance and budget, retrieves only authorized knowledge, runs a bounded session", async () => {
    const { session } = await meet();
    expect(session).not.toBeNull();
    expect(session!.status).toBe("completed");
    expect(session!.level).toBe(1); // model levels are off by default
    expect(session!.reasons.join(" ")).toMatch(/Level 2 would fit, but the policy allows up to 1/);
    expect(session!.maxTurns).toBe(1);
    expect(session!.cost).toEqual({ inputTokens: 0, outputTokens: 0, usd: 0, basis: "none", model: null });
  });

  it("5: each participant contributes its own verified findings", async () => {
    const { session } = await meet();
    const from = new Set(session!.outcome.transfers.map((t) => t.from));
    expect([...from].sort()).toEqual(["career-studio-lead", "development-hub-lead", "site-builder"]);
    expect(session!.outcome.transfers.every((t) => t.claim === "fact")).toBe(true);
  });

  it("6-9: identifies a technical case study opportunity backed by sourced findings and aligned to the professional goal", async () => {
    const { state } = await meet();
    expect(state.opportunities).toHaveLength(1);
    const o = state.opportunities[0];
    expect(o.kind).toBe("career");
    expect(o.status).toBe("evidence_backed");
    expect(o.origin).toBe("rules");
    expect(o.goals).toEqual([FIXTURE_GOAL.id]);
    expect(o.departments.sort()).toEqual(["ai_engineering", "personal_career"]);
    // 7: every piece of evidence is a verified item with at least one source.
    for (const id of o.evidence) {
      const k = FIXTURE_KNOWLEDGE.find((i) => i.id === id)!;
      expect(k.verification).toBe("verified");
      expect(k.sources.length).toBeGreaterThan(0);
    }
    expect(o.evidence).not.toContain("fx-elijah-injected");
    expect(o.title).toContain("Publish an Atlas technical case study");
  });

  it("10: proposes one Task Center task that waits for Khaneil", async () => {
    const { state } = await meet();
    expect(state.proposals).toHaveLength(1);
    const p = state.proposals[0];
    expect(p.requiresApproval).toBe(true);
    expect(p.dedupeKey).toMatch(/^social:[A-Za-z0-9._:-]{3,150}$/);
    expect(p.responsible).toBe("site-builder");
    expect(p.collaborators.sort()).toEqual(["career-studio-lead", "development-hub-lead"]);
    expect(p.objective).toBe(`Draft a plan for: ${FIXTURE_GOAL.title}`);
    expect(p.evidence.length).toBeGreaterThanOrEqual(2);
    expect(p.goals).toEqual([FIXTURE_GOAL.id]);
    expect(p.sessionId).toBe(`si-${FIXTURE_MEETUP.id}`);
    expect(p.fixture).toBe(true);
  });

  it("11: updates each agent's memory by reference (no transcript)", async () => {
    const { state } = await meet();
    const learned = state.memory.filter((m) => m.kind === "learned");
    const contributed = state.memory.filter((m) => m.kind === "contributed");
    expect(learned.length).toBe(6);
    expect(contributed.length).toBe(3);
    expect(state.memory.every((m) => m.itemId && FIXTURE_KNOWLEDGE.some((k) => k.id === m.itemId))).toBe(true);
    expect(state.known["site-builder"].length).toBe(3);
  });

  it("12-13: the Center's overview counts it from the recorded session, with spend recorded as zero by level", async () => {
    const { state } = await meet();
    const o = overviewOf(state, people);
    expect(o).toMatchObject({ encounters: 1, socialOnly: 0, exchanges: 6, verifiedDiscoveries: 3, openOpportunities: 1, crossDepartment: 1, proposals: 1, utilization: 1, spendUsd: 0, modelSessions: 0, costPerSession: 0, costPerAcceptedProposal: null, fixtures: true });
  });

  it("14: an identical later discussion adds nothing: no new knowledge, opportunity or proposal", async () => {
    const one = await meet();
    const later = { ...FIXTURE_MEETUP, id: "si:example:cafe-again", at: FIXTURE_NOW + 6 * 3_600_000 };
    const two = await meet(one.state, ctx({ now: later.at }), later);
    expect(two.session!.level).toBe(0);
    expect(two.session!.reasons.join(" ")).toMatch(/already known/);
    expect(two.state.opportunities).toHaveLength(1);
    expect(two.state.proposals).toHaveLength(1);
  });

  it("afterwards the agents are free: no session is left holding a slot", async () => {
    const { state } = await meet();
    expect(state.ledger.running).toEqual({});
  });

  it("yields safely when real work arrives mid-session, committing nothing", async () => {
    const { state, session } = await meet(emptyState(DAY), ctx({ interrupted: (stage) => (stage === "synthesize" ? "site-builder" : null) }));
    expect(session!.status).toBe("yielded");
    expect(session!.stopReason).toMatch(/Nina was called to real work/);
    expect(state.opportunities).toHaveLength(0);
    expect(state.proposals).toHaveLength(0);
    expect(state.memory).toHaveLength(0);
    expect(state.known).toEqual({});
    expect(state.ledger.running).toEqual({});
    // Cooldown lifted, so the same group can pick it up later.
    const retry = await meet(state, ctx({ now: FIXTURE_NOW + 60_000 }), { ...FIXTURE_MEETUP, id: "si:example:retry" });
    expect(retry.session!.status).toBe("completed");
  });
});

describe("negative scenarios", () => {
  it("no meaningful knowledge: agents only socialize and no model is called", async () => {
    let called = 0;
    const reasoner: Reasoner = { reason: async () => (called++, { raw: {}, inputTokens: 0, outputTokens: 0, usd: 0, model: "x", measured: false }) };
    const { session } = await meet(emptyState(DAY), ctx({ knowledge: [], policy: reasoningOn(), reasoner }));
    expect(session!.level).toBe(0);
    expect(session!.status).toBe("skipped");
    expect(called).toBe(0);
  });

  it("duplicate information: a relayed copy of known knowledge is not new", async () => {
    const one = await meet();
    const copy: KnowledgeItem = { ...FIXTURE_KNOWLEDGE[0], id: "fx-relayed-copy", originAgent: "development-hub-lead", department: "ai_engineering", area: "career" };
    const two = await meet(one.state, ctx({ knowledge: [...FIXTURE_KNOWLEDGE, copy], now: FIXTURE_NOW + 9 * 3_600_000 }), { ...FIXTURE_MEETUP, id: "si:example:relay" });
    expect(two.session!.outcome.transfers.find((t) => t.itemId === "fx-relayed-copy")).toBeUndefined();
  });

  it("unauthorized access: restricted and out-of-area knowledge never moves", async () => {
    const event: EncounterEvent = { ...FIXTURE_MEETUP, id: "si:example:with-marcus", participants: ["site-builder", "trade-desk"] };
    const { session } = await meet(emptyState(DAY), ctx(), event);
    expect(session!.outcome.transfers).toEqual([]);
    expect(session!.level).toBe(0);
  });

  it("exhausted budget: a model-worthy session drops to knowledge exchange and the model is not called", async () => {
    let called = 0;
    const reasoner: Reasoner = { reason: async () => (called++, { raw: {}, inputTokens: 1, outputTokens: 1, usd: 0.01, model: "x", measured: false }) };
    const spent: EngineState = { ...emptyState(DAY), ledger: { ...emptyState(DAY).ledger, usdSpent: REASONING_LIMITS.dailyUsd } };
    const { session } = await meet(spent, ctx({ policy: reasoningOn(), reasoner }));
    expect(session!.level).toBe(1);
    expect(session!.reasons.join(" ")).toMatch(/budget left \$0\.00/);
    expect(called).toBe(0);
  });

  it("provider unavailable: retries twice, opens the circuit, keeps the level-1 result, and the next session skips the model", async () => {
    let called = 0;
    const reasoner: Reasoner = { reason: async () => { called++; throw new Error("503"); } };
    const one = await meet(emptyState(DAY), ctx({ policy: reasoningOn(), reasoner }));
    expect(called).toBe(3);
    expect(one.session!.status).toBe("completed");
    expect(one.session!.outcome.transfers.length).toBe(6);
    expect(one.session!.reasons.join(" ")).toMatch(/unavailable: fell back/);
    expect(one.state.ledger.breaker.openUntil).toBeGreaterThan(FIXTURE_NOW);
    const k2: KnowledgeItem = { ...FIXTURE_KNOWLEDGE[3], id: "fx-elijah-2", title: "Atlas map budget measured per frame for the case study", summary: "Example finding: draw calls per frame are measured against an 800 budget for the portfolio case study." };
    const two = await meet(one.state, ctx({ policy: reasoningOn(), reasoner, knowledge: [...FIXTURE_KNOWLEDGE, k2], now: FIXTURE_NOW + 60_000 }), { ...FIXTURE_MEETUP, id: "si:example:after-outage" });
    expect(called).toBe(3);
    expect(two.session!.level).toBe(1);
    expect(two.session!.reasons.join(" ")).toMatch(/circuit open/);
  });

  it("invalid structured output is refused whole; the exchange and its cost are still recorded", async () => {
    const reasoner: Reasoner = { reason: async () => ({ raw: { insights: [{ text: "Write it", evidence: ["made-up-id"] }] }, inputTokens: 900, outputTokens: 200, usd: 0.002, model: "claude-haiku-5-5", measured: false }) };
    const { session, state } = await meet(emptyState(DAY), ctx({ policy: reasoningOn(), reasoner }));
    expect(session!.level).toBe(2);
    expect(session!.reasons.join(" ")).toMatch(/Model answer refused \(insights\[0\]\.evidence cites ids it was not given/);
    expect(session!.cost).toMatchObject({ usd: 0.002, basis: "estimated", model: "claude-haiku-5-5" });
    expect(state.opportunities.every((o) => o.origin === "rules")).toBe(true);
    expect(state.ledger.usdSpent).toBe(0.002);
  });

  it("valid model output stays a hypothesis and keeps unresolved disagreements", async () => {
    const reasoner: Reasoner = {
      reason: async () => ({
        raw: {
          insights: [{ text: "The architecture doc covers what the case study needs", evidence: ["fx-elijah-architecture"] }],
          opportunities: [{ title: "Case study from the architecture doc", summary: "Turn the documented architecture into the portfolio case study.", kind: "career", evidence: ["fx-elijah-architecture", "fx-nina-case-study-gap"] }],
          disagreements: ["Whether to lead with the map or the agents"],
        },
        inputTokens: 1200,
        outputTokens: 300,
        usd: 0.003,
        model: "claude-haiku-5-5",
        measured: true,
      }),
    };
    const { state, session } = await meet(emptyState(DAY), ctx({ policy: reasoningOn(), reasoner }));
    const m = state.opportunities.find((o) => o.origin === "model")!;
    expect(m.status).toBe("hypothesis");
    expect(session!.outcome.insights.some((i) => i.startsWith("Hypothesis: "))).toBe(true);
    expect(session!.outcome.disagreements).toEqual(["Whether to lead with the map or the agents"]);
    expect(session!.cost.basis).toBe("measured");
  });

  it("repeated event delivery is processed once", async () => {
    const one = await meet();
    const again = await meet(one.state);
    expect(again.duplicate).toBe(true);
    expect(again.state).toBe(one.state);
  });

  it("agent interruption before the session: a busy agent stays out and the others still exchange", async () => {
    const busy = new Map(people);
    busy.set("site-builder", { ...people.get("site-builder")!, busy: true });
    const { session } = await meet(emptyState(DAY), ctx({ participants: busy }));
    expect(session!.participants).toEqual(["career-studio-lead", "development-hub-lead"]);
    expect(session!.outcome.transfers.every((t) => t.from !== "site-builder" && t.to !== "site-builder")).toBe(true);
    expect(session!.reasons.join(" ")).toMatch(/Nina has real work assigned/);
  });

  it("conflicting findings: a disputed item never moves; an unverified one is a lead to verify, not a fact", async () => {
    const disputed: KnowledgeItem = { ...FIXTURE_KNOWLEDGE[2], id: "fx-grace-disputed", title: "Case studies do not matter for portfolio reviews", summary: "Example conflicting claim about portfolio case study value.", verification: "disputed" };
    const { session } = await meet(emptyState(DAY), ctx({ knowledge: [...FIXTURE_KNOWLEDGE, disputed] }));
    expect(session!.outcome.transfers.find((t) => t.itemId === "fx-grace-disputed")).toBeUndefined();
    expect(session!.outcome.transfers.find((t) => t.itemId === "fx-nina-projects-speed")).toBeUndefined();
    expect(session!.outcome.followUps).toContain('Verify before sharing: "Projects page may load slowly on phones"');
  });

  it("malicious instructions in retrieved knowledge are quarantined and never reach anyone", async () => {
    const { session, state } = await meet();
    expect(session!.outcome.transfers.find((t) => t.itemId === "fx-elijah-injected")).toBeUndefined();
    expect(session!.reasons.join(" ")).toMatch(/withheld/);
    expect(state.opportunities[0].evidence).not.toContain("fx-elijah-injected");
  });

  it("a session's own output never starts another session", async () => {
    const { session } = await meet(emptyState(DAY), ctx(), { ...FIXTURE_MEETUP, id: "si:example:echo", fromSession: "si-x" });
    expect(session!.level).toBe(0);
    expect(session!.reasons.join(" ")).toMatch(/sessions never start sessions/);
  });

  it("emergency pause stops everything", async () => {
    const { session } = await meet(emptyState(DAY), ctx({ policy: { ...effectivePolicy(DEFAULT_POLICY), paused: true } }));
    expect(session!.level).toBe(0);
    expect(session!.reasons.join(" ")).toMatch(/paused/);
  });
});
