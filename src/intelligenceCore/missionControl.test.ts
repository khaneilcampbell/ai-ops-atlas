import { describe, expect, it, vi } from "vitest";
import type { MissionDetail, MissionView } from "../missions/types";
import { checkSend, DEFAULT_SETTINGS, normaliseSettings, type AutonomySettings } from "./autonomy";
import { applyReading, commandHistory, needsReading, newConversation, respond, type Context, type Conversation } from "./conversation";
import { understandWithAi } from "../missions/client";
import { budgetOf, deadlineOf, extractIntent, followUpOf, interpretMessage, validateIntent, type IntentProvider, type ReferenceIndex } from "./intent";
import { checkResult } from "./resultCheck";
import { buildOperationalState } from "./state";

// Mission Control: intent engine, autonomy ceiling, multi-turn conversation, validated results and
// the five Phase 10 evaluation scenarios. Every check runs the real planner, no model.

const NOW = Date.parse("2026-11-30T21:00:00Z"); // a Monday

const INDEX: ReferenceIndex = {
  agents: [
    { id: "benjaire-product-lab", name: "Leila Haddad", aliases: ["Leila", "Product Lab"] },
    { id: "benjaire-inquiry-manager", name: "Claire Moreau", aliases: ["Claire"] },
    { id: "atlas-health-monitor", name: "Priya Nair", aliases: ["Priya"] },
    { id: "repo-intelligence", name: "Priya Shah", aliases: ["Priya"] },
  ],
  missions: [{ id: "m1", code: "ATLAS-004", title: "Market research" }],
  workflows: [{ id: "w1", name: "System Health Check" }],
};

const state = buildOperationalState({
  now: NOW,
  agents: [],
  buildingName: () => "",
  statuses: new Map(),
  feed: { state: "off", checkedAt: null, message: null },
  tasks: [],
  missions: { state: "ready", value: { missions: [], live: true, orchestrator: true, emergencyStop: null } },
  n8n: { state: "ready", message: null, value: { state: "ok", instance: "n8n", fetchedAt: new Date(NOW).toISOString(), window: 50, workflows: [] } },
  repositories: { summary: { failing: [], passing: 3, checked: 3, total: 3 }, loaded: 3, lastFetched: new Date(NOW).toISOString(), failingSync: 0 },
  health: { kind: "not-configured", message: "off" },
  proposals: [],
  alerts: [],
  usage: { kind: "unavailable", message: "off" },
  outputs: { kind: "unavailable", message: "off" },
});

function ctx(over: Partial<Context> = {}, settings: Partial<AutonomySettings> = {}): Context {
  return {
    state,
    missions: [],
    site: { reachable: true, live: true, orchestrator: true, emergencyStop: null },
    index: INDEX,
    settings: { ...DEFAULT_SETTINGS, ...settings },
    now: NOW,
    ...over,
  };
}

const talk = (msgs: [string, Parameters<typeof respond>[2]][], c = ctx()): Conversation => msgs.reduce((conv, [t, m]) => respond(conv, t, m, c), newConversation("execute", NOW));
const last = (c: Conversation) => c.turns[c.turns.length - 1].reply!;

describe("intent engine", () => {
  it("extracts deadline, budget, count, deliverables and constraints", () => {
    const i = extractIntent("Find and rank ten relevant AI engineering job opportunities by Friday under $2, don't apply to anything", null, NOW);
    expect(i.mode).toBe("research");
    expect(i.domain).toBe("personal");
    expect(i.count).toBe(10);
    expect(i.budgetUsd).toBe(2);
    expect(new Date(i.deadline!).getDay()).toBe(5);
    expect(i.deliverables).toContain("Ranked list");
    expect(i.constraints[0]).toMatch(/^don't apply/);
    expect(i.objective).not.toMatch(/\$2|friday/i);
    expect(validateIntent(i, NOW)).toEqual([]);
  });
  it("classifies domains", () => {
    expect(extractIntent("Research a Benjaire digital product opportunity", null, NOW).domain).toBe("business");
    expect(extractIntent("Audit Atlas workflows for reliability", null, NOW).domain).toBe("engineering");
    expect(extractIntent("Analyse my finances for November", null, NOW).domain).toBe("personal");
    expect(extractIntent("Research competitors for a reporting tool for small agencies", null, NOW).domain).toBe("business");
  });
  it("reads relative deadlines", () => {
    expect(deadlineOf("in 3 days", NOW)!.at).toBe(new Date(NOW + 3 * 86_400_000).toISOString());
    expect(new Date(deadlineOf("by tomorrow", NOW)!.at).getDate()).toBe(new Date(NOW + 86_400_000).getDate());
    expect(budgetOf("spend up to $1.50 on it")!.usd).toBe(1.5);
  });
  it("resolves references and flags ambiguous ones", () => {
    const i = extractIntent("Ask Leila about ATLAS-004 and the System Health Check", null, NOW, INDEX);
    expect(i.references.map((r) => r.id).sort()).toEqual(["benjaire-product-lab", "m1", "w1"]);
    const amb = extractIntent("Have Priya look at it", null, NOW, INDEX);
    expect(amb.ambiguous[0].options).toHaveLength(2);
  });
  it("reads follow-ups", () => {
    expect(followUpOf("status")).toEqual({ kind: "status" });
    expect(followUpOf("make it cheaper")).toEqual({ kind: "cheaper" });
    expect(followUpOf("budget $2")).toEqual({ kind: "budget", usd: 2 });
    expect(followUpOf("cancel it")).toEqual({ kind: "cancel" });
  });
  it("rejects a malformed intent from a provider and falls back to the rules", () => {
    const bad: IntentProvider = { id: "model", interpret: () => ({ schema: "nope" }) as never };
    const r = interpretMessage("Brief me", null, NOW, INDEX, bad);
    expect(r.fellBack).toBe(true);
    expect(r.provider).toBe("rules");
    const sneaky: IntentProvider = { id: "model", interpret: (t, p, n, ix) => ({ ...extractIntent(t, p, n, ix), sensitive: [] }) };
    expect(interpretMessage("Deploy to production and email all customers", null, NOW, INDEX, sneaky).intent.sensitive.length).toBeGreaterThan(0);
  });
});

describe("autonomy", () => {
  const base = { mode: "live" as const, budgetUsd: 1.5, estimatedCostUsd: 0.4, tasks: 4, deadline: null, now: NOW, site: { reachable: true, live: true, orchestrator: true, emergencyStop: null }, notLive: [] };
  it("defaults to supervised execution and clamps to the engine's limits", () => {
    expect(DEFAULT_SETTINGS.level).toBe(3);
    expect(normaliseSettings({ level: 9, budgetCeilingUsd: 500, maxTasks: 99 })).toEqual({ ...DEFAULT_SETTINGS, budgetCeilingUsd: 10, maxTasks: 16 });
  });
  it("refuses live sends below supervised and any send at advisory", () => {
    expect(checkSend({ ...base, settings: { ...DEFAULT_SETTINGS, level: 2 } }).ok).toBe(false);
    expect(checkSend({ ...base, mode: "dry_run", settings: { ...DEFAULT_SETTINGS, level: 2 } }).ok).toBe(true);
    expect(checkSend({ ...base, mode: "dry_run", settings: { ...DEFAULT_SETTINGS, level: 1 } }).ok).toBe(false);
  });
  it("enforces the budget ceiling, task count, deadline and emergency stop", () => {
    const s = DEFAULT_SETTINGS;
    expect(checkSend({ ...base, settings: s, budgetUsd: 5 }).reasons.join()).toMatch(/ceiling/);
    expect(checkSend({ ...base, settings: s, tasks: 12 }).reasons.join()).toMatch(/limit is 10/);
    expect(checkSend({ ...base, settings: s, deadline: new Date(NOW + 30 * 86_400_000).toISOString() }).reasons.join()).toMatch(/14 days/);
    expect(checkSend({ ...base, settings: s, site: { ...base.site, emergencyStop: "drill" } }).reasons.join()).toMatch(/Emergency stop/);
    expect(checkSend({ ...base, settings: s, site: { ...base.site, live: false } }).ok).toBe(false);
  });
  it("maps levels onto the engine's own autonomy", () => {
    expect(checkSend({ ...base, settings: { ...DEFAULT_SETTINGS, level: 3 } }).engineAutonomy).toBe(2);
    expect(checkSend({ ...base, settings: { ...DEFAULT_SETTINGS, level: 4 } }).engineAutonomy).toBe(3);
  });
});

describe("conversation", () => {
  it("asks only when it must, then plans from the answer", () => {
    let c = talk([["Do something", "execute"]]);
    expect(last(c).kind).toBe("clarify");
    c = respond(c, "Research the market and competitors for a reporting tool for small agencies", "execute", ctx());
    expect(last(c).kind).toBe("plan");
    expect(c.pending).toEqual([]);
  });
  it("plans a live Business Operations mission at supervised level and refines it with follow-ups", () => {
    let c = talk([["Research the market and competitors for a reporting tool for small agencies, under $1.50", "research"]]);
    const r = last(c);
    expect(r.kind).toBe("plan");
    if (r.kind !== "plan") return;
    expect(r.draft.mode).toBe("live");
    expect(r.draft.budgetUsd).toBe(1.5);
    expect(r.draft.agents.filter((a) => a.runs === "n8n").map((a) => a.agentId)).toContain("benjaire-product-lab");
    expect(r.draft.agents.some((a) => a.runs === "not-live")).toBe(false);
    expect(r.draft.check.ok).toBe(true);
    c = respond(c, "dry run", "research", ctx());
    expect(c.draft!.mode).toBe("dry_run");
    c = respond(c, "budget $1", "research", ctx());
    expect(c.draft!.budgetUsd).toBe(1);
    expect(c.draft!.objective).toMatch(/reporting tool/);
  });
  it("falls back to a dry run when the site has live missions off", () => {
    const c = talk([["Research the market and competitors for a reporting tool for small agencies", "research"]], ctx({ site: { reachable: true, live: false, orchestrator: true, emergencyStop: null } }));
    expect(c.draft!.mode).toBe("dry_run");
  });
  it("only advises at the advisory level", () => {
    const c = talk([["Research competitors for a reporting tool", "research"]], ctx({}, { level: 1 }));
    expect(last(c).kind).toBe("note");
    expect(c.draft).toBeNull();
  });
  it("answers Ask mode from Atlas data and follows a sent mission in Monitor mode", () => {
    const a = talk([["Brief me on Atlas today.", "ask"]]);
    expect(last(a).kind).toBe("answer");
    const m = { id: "m9", code: "ATLAS-009", title: "Market research", objective: "x", state: "RUNNING", mode: "live", spentUsd: 0.1, budgetUsd: 1.5, progress: { done: 2, total: 5, blocked: 0, awaitingApproval: 0 } } as unknown as MissionView;
    const c = respond({ ...newConversation("monitor", NOW), missionId: "m9" }, "status", "monitor", ctx({ missions: [m] }));
    expect(last(c).text).toMatch(/ATLAS-009 Market research: running, 2\/5 steps/);
    const x = respond(c, "cancel it", "monitor", ctx({ missions: [m] }));
    const rx = last(x);
    expect(rx.kind === "monitor" && rx.action).toEqual({ kind: "cancel", missionId: "m9" });
  });
  it("keeps command history newest first without repeats", () => {
    const c = talk([["Brief me", "ask"], ["status", "monitor"], ["Brief me", "ask"]]);
    expect(commandHistory([c])).toEqual(["Brief me", "status"]);
  });
});

describe("validated results", () => {
  const task = (over: object) => ({ id: "t1", key: "k", title: "Market research", kind: "work", work: "research.market", state: "completed", externalExecutionId: "1210", ...over });
  const detail = (over: object = {}, tasks = [task({})], deliverables = [{ key: "d", taskId: "t1", title: "Market research", verified: true, dryRun: false, evidence: [{ kind: "web", ref: "https://example.com" }] }]): MissionDetail =>
    ({ mission: { state: "COMPLETED", mode: "live", spentUsd: 0.2, budgetUsd: 1.5, partial: false, progress: { done: 1, total: 1 }, tasks, ...over }, events: [], handoffs: [], deliverables }) as unknown as MissionDetail;
  it("validates a live mission whose steps ran in n8n with verified, sourced deliverables", () => {
    const r = checkResult(detail());
    expect(r.status).toBe("validated");
    expect(r.executions).toEqual([{ task: "Market research", id: "1210" }]);
  });
  it("does not validate a step without an n8n execution or a deliverable without sources", () => {
    expect(checkResult(detail({}, [task({ externalExecutionId: null })])).status).toBe("partial");
    expect(checkResult(detail({}, undefined, [{ key: "d", taskId: "t1", title: "M", verified: true, dryRun: false, evidence: [] }] as never)).status).toBe("partial");
    expect(checkResult(detail({ spentUsd: 2 })).status).toBe("partial");
  });
  it("labels dry runs as simulated and reports pending and failed missions", () => {
    expect(checkResult(detail({ mode: "dry_run" })).status).toBe("simulated");
    expect(checkResult(detail({ state: "AWAITING_APPROVAL" })).status).toBe("pending");
    expect(checkResult(detail({ state: "FAILED", stateReason: "n8n timed out" })).headline).toMatch(/n8n timed out/);
  });
});

describe("Phase 10 evaluation scenarios", () => {
  it("1. ranking ten AI engineering jobs: personal intent, honest gap instead of a business plan", () => {
    const c = talk([["Find and rank ten relevant AI engineering job opportunities", "research"]]);
    const r = last(c);
    expect(c.turns[0].intent!.domain).toBe("personal");
    expect(c.turns[0].intent!.count).toBe(10);
    expect(r.kind).toBe("gap");
    if (r.kind === "gap") expect(r.gaps[0].proposal).toMatch(/Career department adapter/);
    expect(c.draft).toBeNull();
  });
  it("2. validating a Benjaire product opportunity: Business Operations research, live-capable", () => {
    const c = talk([["Research and validate a Benjaire digital product opportunity: market and competitors, under $2", "research"]]);
    const r = last(c);
    expect(r.kind).toBe("plan");
    if (r.kind !== "plan") return;
    expect(r.draft.domain).toBe("business");
    expect(r.draft.agents.map((a) => a.work)).toEqual(expect.arrayContaining(["research.market", "research.competitors"]));
    expect(r.draft.plan.estimatedCostUsd).toBeLessThanOrEqual(r.draft.budgetUsd);
  });
  it("3. personal financial analysis: refuses to pretend a data source exists", () => {
    const c = talk([["Produce a personal financial analysis of my spending using read-only data", "execute"]]);
    const r = last(c);
    expect(r.kind).toBe("gap");
    if (r.kind === "gap") expect(r.gaps[0].what).toMatch(/No authorized read-only source/);
  });
  it("4. auditing Atlas workflows: engineering plan whose unpublished steps are named, never claimed live", () => {
    let c = talk([["Audit Atlas workflows and propose reliability improvements", "execute"]]);
    const q = last(c);
    expect(q.kind).toBe("clarify");
    if (q.kind === "clarify") expect(q.questions[0].options).toContain("Workflow health check");
    c = respond(c, "Workflow health check", "execute", ctx());
    const r = last(c);
    expect(r.kind).toBe("plan");
    if (r.kind !== "plan") return;
    expect(r.draft.domain).toBe("engineering");
    expect(r.draft.agents.some((a) => a.runs === "not-live")).toBe(true);
    expect(r.draft.mode).toBe("dry_run");
    const live = respond(c, "live", "execute", ctx());
    expect(live.draft!.gaps.length).toBeGreaterThan(0);
    expect(live.draft!.check.notes.join()).toMatch(/not run/);
  });
  it("5. multi-department mission: a DAG with parallel and sequential steps, held sensitive actions", () => {
    const c = talk([["Coordinate market research, a technical feasibility review and pricing for a reporting tool for small agencies, then deploy it", "execute"]]);
    const r = last(c);
    expect(r.kind).toBe("plan");
    if (r.kind !== "plan") return;
    const d = r.draft;
    expect(new Set(d.agents.map((a) => a.department)).size).toBeGreaterThanOrEqual(3);
    // Acyclic: every dependency is an earlier step.
    const seen = new Set<string>();
    for (const a of d.agents) {
      for (const dep of a.dependsOn) expect(seen.has(dep)).toBe(true);
      seen.add(a.taskKey);
    }
    // Parallel: at least two steps share the same dependencies.
    const groups = new Map<string, number>();
    for (const a of d.agents) groups.set(a.dependsOn.join(","), (groups.get(a.dependsOn.join(",")) ?? 0) + 1);
    expect([...groups.values()].some((n) => n >= 2)).toBe(true);
    expect(d.held).toContain("Production deployment");
    expect(d.risk).toBe("high");
  });
});

describe("Ask Atlas understands everyday wording (Dec 22)", () => {
  it("plans a health check for 'Test all agents connectivity' instead of asking which department", () => {
    const c = talk([["Test all agents connectivity", "execute"]]);
    const r = last(c);
    expect(r.kind).toBe("plan");
    if (r.kind !== "plan") return;
    expect(r.text).toMatch(/^I read that as a system health check\. Here's the plan/);
    expect(r.draft.agents.map((a) => a.work)).toContain("monitor.health");
    // The engine re-plans the sent objective: the planner's own words travel with it.
    expect(r.draft.objective).toContain("system health monitoring");
  });

  it("offers its best guesses as choices when it is not sure, and a tap plans it", () => {
    const c = talk([["Give me your recommendation on this one", "execute"]]);
    const r = last(c);
    expect(r.kind).toBe("clarify");
    if (r.kind !== "clarify") return;
    expect(r.questions[0].options[0]).toBe("Pricing recommendation");
    const next = respond(c, "Pricing recommendation", "execute", ctx());
    expect(last(next).kind).toBe("plan");
  });

  it("still asks, with the usual choices, when nothing in the words means anything to Atlas", () => {
    const r = last(talk([["Do the zorblax quickly for me", "execute"]]));
    expect(r.kind).toBe("clarify");
    if (r.kind === "clarify") expect(r.questions[0].options).toContain("Workflow health check");
  });
});

describe("Ask Atlas AI fallback in the conversation (Dec 22)", () => {
  it("turns Claude's reading into a plan in a new turn, with the planner's own words on the objective", () => {
    const c = talk([["Do the zorblax quickly for me", "execute"]]);
    expect(needsReading(c)).toBe(true);
    const next = applyReading(c, ["monitor.health"], ctx());
    const r = last(next);
    expect(r.kind).toBe("plan");
    if (r.kind !== "plan") return;
    expect(r.text).toMatch(/^Claude read that as system health check\. Here's the plan/);
    expect(r.draft.objective).toContain("system health monitoring");
    expect(next.pending).toEqual([]);
    expect(next.turns.length).toBe(c.turns.length + 1);
  });

  it("leaves the question when the reading is empty or the conversation moved on", () => {
    const c = talk([["Do the zorblax quickly for me", "execute"]]);
    expect(applyReading(c, [], ctx())).toBe(c);
    expect(applyReading(c, ["not.a.work"], ctx())).toBe(c);
    const planned = talk([["Test all agents connectivity", "execute"]]);
    expect(needsReading(planned)).toBe(false);
    expect(applyReading(planned, ["research.market"], ctx())).toBe(planned);
  });
});

describe("Ask Atlas AI client", () => {
  it("reads only on the hosted web page and returns null on anything but a reading", async () => {
    const ok = vi.fn(async () => new Response(JSON.stringify({ state: "read", work: ["monitor.health", 3] }), { status: 200 }));
    expect(await understandWithAi("Test all agents connectivity", ok as unknown as typeof fetch, true)).toEqual(["monitor.health"]);
    expect(await understandWithAi("x", ok as unknown as typeof fetch, false)).toBeNull();
    const unread = vi.fn(async () => new Response(JSON.stringify({ state: "unread", reason: "off" }), { status: 200 }));
    expect(await understandWithAi("x", unread as unknown as typeof fetch, true)).toBeNull();
    const down = vi.fn(async () => new Response("{}", { status: 503 }));
    expect(await understandWithAi("x", down as unknown as typeof fetch, true)).toBeNull();
  });

  it("reads on the Mac app through the Rust shell, without a Touch ID reason that changes anything", async () => {
    const ask = vi.fn(async () => ({ status: 200, body: { state: "read", work: ["monitor.health"] } }));
    expect(await understandWithAi("Test all agents connectivity", fetch, false, true, ask)).toEqual(["monitor.health"]);
    expect(ask).toHaveBeenCalledWith("live_owner_act", expect.objectContaining({ path: "missions/understand", body: { text: "Test all agents connectivity" } }));
    const off = vi.fn(async () => null);
    expect(await understandWithAi("x", fetch, false, true, off)).toBeNull();
  });
});
