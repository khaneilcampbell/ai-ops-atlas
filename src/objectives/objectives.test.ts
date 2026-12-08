import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { DEFAULT_SETTINGS } from "../intelligenceCore/autonomy";
import { newConversation, respond, type Context, type Conversation } from "../intelligenceCore/conversation";
import { validateMissionRequest } from "../missions/planner";
import type { MissionPlan } from "../missions/types";
import { alignmentOf, buildObjective, fingerprintOf, matchTeam, milestonesOf, objectiveProblems, reliabilityOf, type AgentFact, type GoalEngineInput } from "./goalEngine";
import { allowedEvents, goalStatusOf, moveObjective, OBJECTIVE_STATES, replay, TERMINAL_OBJECTIVE_STATES } from "./lifecycle";

// Atlas Intelligence 2.0, Phase 1: the objective lifecycle and the goal engine. The end-to-end
// scenarios run Khaneil's words through the real intent engine, the real missions planner and the
// real catalog on this branch, no model and no network.

const NOW = Date.parse("2026-12-05T15:00:00Z");
const AGENTS: AgentFact[] = catalog.agents.map((a) => ({ id: a.id, name: a.name, status: a.status, trigger: a.trigger, lastRun: a.lastRun, history: a.history }));

function ctx(over: Partial<Context> = {}): Context {
  return {
    state: null,
    missions: [],
    site: { reachable: true, live: false, orchestrator: true, emergencyStop: null },
    index: { agents: [], missions: [], workflows: [] },
    settings: { ...DEFAULT_SETTINGS },
    now: NOW,
    agents: AGENTS,
    ...over,
  };
}
const say = (text: string, c = ctx(), mode: Parameters<typeof respond>[2] = "execute"): Conversation => respond(newConversation(mode, NOW), text, mode, c);

describe("objective lifecycle", () => {
  it("has the thirteen states and every non-terminal state can be cancelled", () => {
    expect(OBJECTIVE_STATES).toHaveLength(13);
    for (const s of OBJECTIVE_STATES) expect(allowedEvents(s).includes("cancel")).toBe(!TERMINAL_OBJECTIVE_STATES.has(s));
  });
  it("walks the happy path and refuses skipped steps", () => {
    const r = replay("draft", [
      { kind: "analyze" },
      { kind: "plan" },
      { kind: "plan_ready", approvalReady: true },
      { kind: "approve", by: "Khaneil" },
      { kind: "start", mode: "dry_run" },
      { kind: "submit_for_review" },
      { kind: "accept", by: "Khaneil", criteriaMet: true, verifiedEvidence: 2 },
    ]);
    expect(r).toEqual({ state: "completed", refused: null });
    // A model (or anything else) proposing "completed" straight from planning is refused.
    expect(moveObjective("planning", { kind: "accept", by: "Khaneil", criteriaMet: true, verifiedEvidence: 1 }).ok).toBe(false);
    expect(moveObjective("draft", { kind: "start", mode: "dry_run" }).ok).toBe(false);
  });
  it("only lets Khaneil approve or accept, and acceptance needs verified evidence", () => {
    expect(moveObjective("awaiting_approval", { kind: "approve", by: "atlas-executive" })).toEqual({ ok: false, reason: "Only Khaneil can approve an objective." });
    expect(moveObjective("reviewing", { kind: "accept", by: "Khaneil", criteriaMet: true, verifiedEvidence: 0 }).ok).toBe(false);
    expect(moveObjective("reviewing", { kind: "accept", by: "Khaneil", criteriaMet: false, verifiedEvidence: 3 }).ok).toBe(false);
  });
  it("keeps a blocked plan out of the approval queue and needs reasons and questions", () => {
    expect(moveObjective("planning", { kind: "plan_ready", approvalReady: false }).ok).toBe(false);
    expect(moveObjective("planning", { kind: "plan_blocked", reason: " " }).ok).toBe(false);
    expect(moveObjective("analyzing", { kind: "need_info", questions: [] }).ok).toBe(false);
  });
  it("resumes a paused objective to the step named, and terminal states take nothing", () => {
    expect(moveObjective("paused", { kind: "resume", to: "executing" })).toEqual({ ok: true, to: "executing" });
    for (const s of TERMINAL_OBJECTIVE_STATES) expect(allowedEvents(s)).toEqual([]);
  });
  it("maps to the five atlas.goals statuses without a migration", () => {
    expect(goalStatusOf("awaiting_approval")).toBe("proposed");
    expect(goalStatusOf("executing")).toBe("active");
    expect(goalStatusOf("completed")).toBe("achieved");
    expect(goalStatusOf("cancelled")).toBe("dropped");
  });
});

const plan = (tasks: MissionPlan["tasks"]): MissionPlan => ({
  schema: "atlas-mission-plan/1",
  template: null,
  summary: "test",
  departments: ["business_operations"],
  tasks,
  successCriteria: ["A report"],
  deliverables: [],
  estimatedCostUsd: 0.5,
  risk: { level: "low", items: [] },
});
const task = (key: string, dependsOn: string[] = [], agentId = "benjaire-product-lab", work = "research.market"): MissionPlan["tasks"][number] => ({
  key,
  title: key,
  kind: "work",
  department: "business_operations",
  work,
  agentId,
  dependsOn,
  deliverables: [],
  acceptance: [`${key} done`],
  maxCostUsd: 0.25,
});

describe("plan decomposition", () => {
  it("groups tasks into milestones by dependency level and marks parallel ones", () => {
    const m = milestonesOf(plan([task("a"), task("b"), task("c", ["a", "b"])]))!;
    expect(m.map((x) => x.taskKeys)).toEqual([["a", "b"], ["c"]]);
    expect(m[0].parallel).toBe(true);
    expect(m[1].dependsOn).toBe("M1");
    expect(m[1].verification).toEqual(["c done"]);
  });
  it("detects a dependency loop", () => {
    expect(milestonesOf(plan([task("a", ["b"]), task("b", ["a"])]))).toBeNull();
  });
});

describe("capability matching", () => {
  const p = plan([task("a")]);
  it("explains a ready agent and never invents a reliability score", () => {
    const [m] = matchTeam(p, AGENTS, "dry_run");
    expect(m.agentId).toBe("benjaire-product-lab");
    expect(m.eligible).toBe(true);
    expect(m.why.join(" ")).toMatch(/Leads .* Market research/);
    expect(m.reliability).not.toMatch(/%/);
  });
  it("refuses a paused or unregistered agent", () => {
    const paused = AGENTS.map((a) => (a.id === "benjaire-product-lab" ? { ...a, status: "paused" } : a));
    expect(matchTeam(p, paused, "dry_run")[0].eligible).toBe(false);
    expect(matchTeam(p, [], "dry_run")[0].readiness).toBe("Unconfigured");
    expect(reliabilityOf(undefined)).toBe("Not in the Agent Registry on main.");
    expect(reliabilityOf({ id: "x", name: "x", history: [] })).toMatch(/No run history recorded/);
  });
});

describe("goal engine", () => {
  const base = (over: Partial<GoalEngineInput> = {}): GoalEngineInput => ({
    request: "Research the market for a new product",
    objective: "Research the market for a new product",
    title: "Market research",
    category: "business",
    desiredOutcome: null,
    deliverables: [],
    constraints: [],
    budgetUsd: 3,
    budgetStated: false,
    deadline: null,
    plan: plan([task("a"), task("b", ["a"])]),
    held: [],
    agents: AGENTS,
    now: NOW,
    ...over,
  });
  it("produces an approval-ready dry-run objective with the assumptions it made", () => {
    const o = buildObjective(base());
    expect(o.state).toBe("awaiting_approval");
    expect(o.approval.ready).toBe(true);
    expect(o.approval.missionRequest.mode).toBe("dry_run");
    expect(o.approval.missionRequest.autonomy).toBe(1);
    expect(o.missingInfo.map((m) => m.field)).toEqual(["deadline", "budget"]);
    expect(o.assumptions.join(" ")).toMatch(/Budget ceiling of \$3.00/);
    expect(objectiveProblems(o)).toEqual([]);
    // The prepared request passes the missions engine's own validator.
    expect(validateMissionRequest(o.approval.missionRequest, NOW).ok).toBe(true);
  });
  it("blocks rather than queues when a capability is unavailable", () => {
    const o = buildObjective(base({ agents: [] }));
    expect(o.state).toBe("blocked");
    expect(o.approval.ready).toBe(false);
    expect(o.approval.blockers.join(" ")).toMatch(/can't take this work/);
  });
  it("blocks a plan with a loop or a step no department offers", () => {
    expect(buildObjective(base({ plan: plan([task("a", ["b"]), task("b", ["a"])]) })).executionPlan.problems[0]).toMatch(/loop/);
    const o = buildObjective(base({ plan: plan([task("a", [], "benjaire-product-lab", "magic.teleport")]) }));
    expect(o.state).toBe("blocked");
    expect(o.executionPlan.problems.join(" ")).toMatch(/won't invent the capability/);
  });
  it("asks for the target and baseline of a numeric goal instead of guessing", () => {
    const o = buildObjective(base({ request: "Grow revenue for Benjaire" }));
    expect(o.missingInfo.map((m) => m.field)).toEqual(expect.arrayContaining(["target", "baseline"]));
    expect(o.baseline.value).toBeNull();
    expect(buildObjective(base({ request: "Grow revenue to $5,000 per month" })).missingInfo.map((m) => m.field)).not.toContain("target");
  });
  it("names a budget conflict without blocking a dry run", () => {
    const o = buildObjective(base({ budgetUsd: 0.25, budgetStated: true }));
    expect(o.state).toBe("awaiting_approval");
    expect(o.missingInfo.find((m) => m.field === "budget")?.question).toMatch(/more than the \$0.25 budget/);
  });
  it("fingerprints the exact plan, and a changed plan gets a new fingerprint", () => {
    const a = buildObjective(base());
    expect(buildObjective(base()).approval.fingerprint).toBe(a.approval.fingerprint);
    expect(buildObjective(base({ budgetUsd: 2 })).approval.fingerprint).not.toBe(a.approval.fingerprint);
    expect(fingerprintOf("x")).toMatch(/^[0-9a-f]{8}$/);
  });
  it("rejects a record that claims to be live or approval-ready in the wrong state", () => {
    const o = buildObjective(base());
    expect(objectiveProblems({ ...o, mode: "live" })).toContain("Phase 1 objectives are dry runs.");
    expect(objectiveProblems({ ...o, state: "planning" })).toContain("Only an objective waiting for approval can be approval-ready.");
    expect(objectiveProblems({ ...o, owner: "atlas-executive" }).length).toBe(1);
  });
  it("suggests strategic alignment from shared words only", () => {
    expect(alignmentOf("zzz qqq")).toEqual([]);
  });
});

describe("end to end: words to approval-ready mission (dry run)", () => {
  it("Benjaire product research and validation, the reference scenario", () => {
    const c = say("Research and validate a new Benjaire product idea: market research, competitor analysis and pricing, no purchases and no publishing");
    const o = c.draft?.objectiveRecord;
    expect(o).toBeTruthy();
    if (!o) return;
    expect(o.originalRequest).toMatch(/^Research and validate a new Benjaire product idea/);
    expect(o.domain).toBe("business");
    expect(o.state).toBe("awaiting_approval");
    expect(o.approval.missionRequest.mode).toBe("dry_run");
    expect(o.team.map((m) => m.agentId)).toContain("benjaire-product-lab");
    expect(o.team.every((m) => m.eligible)).toBe(true);
    expect(o.requiredCapabilities.map((x) => x.label)).toEqual(expect.arrayContaining(["Market research"]));
    expect(o.executionPlan.milestones.length).toBeGreaterThan(1);
    expect(o.executionPlan.milestones.at(-1)!.title).toBe("Executive report");
    // Nothing outside Atlas: every approval is Khaneil's and the prepared mission spends nothing.
    expect(o.approval.approvals[0].when).toBe("before any work");
    expect(o.strategicAlignment.some((a) => a.source === "Benjaire objective")).toBe(true);
  });
  it("business: a revenue goal plans and still asks for the number and the baseline", () => {
    const o = say("Build a strategy to grow Benjaire revenue with pricing and a launch plan").draft?.objectiveRecord;
    expect(o?.missingInfo.map((m) => m.field)).toEqual(expect.arrayContaining(["target", "baseline"]));
  });
  it("technical: an engineering feasibility objective gets engineering work and an independent review", () => {
    const o = say("Technical feasibility review and architecture for an n8n reporting prototype").draft?.objectiveRecord;
    expect(o?.requiredCapabilities.some((x) => /feasibility|architecture/i.test(x.label))).toBe(true);
  });
  it("career: Atlas says what it can't do instead of fabricating a capability", () => {
    const c = say("Find ten jobs that fit my career and update my resume");
    expect(c.draft?.objectiveRecord).toBeUndefined();
    const r = c.turns.at(-1)!.reply!;
    expect(r.kind).toBe("gap");
  });
  it("research: competitor research with a stated budget keeps Khaneil's budget", () => {
    const o = say("Competitor analysis for an AI inquiry assistant for small agencies, under $2").draft?.objectiveRecord;
    expect(o?.budget).toMatchObject({ limitUsd: 2, stated: true });
    expect(o?.missingInfo.map((m) => m.field)).not.toContain("budget");
  });
});

describe("journey view (design A)", () => {
  it("rewords the reference objective into three answers, numbered steps and open questions", async () => {
    const { journeyOf } = await import("./journey");
    const c = say("Research and validate a new Benjaire product idea: market research, competitor analysis and pricing, no purchases and no publishing");
    const j = journeyOf(c.draft!.objectiveRecord!, c.draft!.plan);
    expect(j.standing.title).toBe("Planned, not started");
    expect(j.cost.title).toBe("$0 now");
    expect(j.todo).toMatchObject({ title: "Send and approve the plan", urgent: true });
    expect(j.steps.map((s) => s.title)).toEqual(["Plan the work", "3 steps at once", "Pricing recommendation", "Report to you"]);
    expect(j.steps[0].note).toBe("Free · runs in Atlas");
    expect(j.steps[2].tone).toBe("muted");
    expect(j.steps[2].note).toMatch(/^Up to \$/);
    expect(j.steps[1].people).toEqual(["Leila Haddad", "Claire Dubois"]);
    expect(j.questions.length).toBe(2);
    expect(j.doneMeans).toHaveLength(3);
  });
  it("puts blockers first when the plan can't be sent", async () => {
    const { journeyOf } = await import("./journey");
    const c = say("Research and validate a new Benjaire product idea: market research and pricing", ctx({ agents: [] }));
    const j = journeyOf(c.draft!.objectiveRecord!, c.draft!.plan);
    expect(j.standing.title).toBe("Blocked");
    expect(j.todo.title).toMatch(/^Clear \d+ blockers?$/);
  });
});

describe("gap fixes (2026-12-06)", () => {
  it("a sensitive action Khaneil rules out is not held for approval", async () => {
    const { sensitiveActionsAsked, sensitiveActionsIn } = await import("../missions/governance");
    expect(sensitiveActionsAsked("market research and pricing, no purchases and no publishing")).toEqual([]);
    expect(sensitiveActionsAsked("Do not deploy. Don't email customers. Without any purchase.")).toEqual([]);
    // Only the word right before counts, so these still ask.
    expect(sensitiveActionsAsked("don't wait to publish the listing")).toEqual(["publish_external"]);
    expect(sensitiveActionsAsked("no deploying yet, but publish the post")).toEqual(["publish_external"]);
    expect(sensitiveActionsAsked("never publish drafts. Publish the final one")).toEqual(["publish_external"]);
    // Text from outside keeps the strict screen.
    expect(sensitiveActionsIn("no publishing")).toEqual(["publish_external"]);
  });
  it("the reference objective holds nothing and every planned lead holds its tools", async () => {
    const { WORK_KINDS } = await import("../missions/departments");
    const { AGENT_GRANTS } = await import("../intelligence/capabilities");
    const c = say("Research and validate a new Benjaire product idea: market research, competitor analysis and pricing, no purchases and no publishing");
    expect(c.draft?.held).toEqual([]);
    for (const w of WORK_KINDS) {
      const granted = new Set(AGENT_GRANTS[w.lead] ?? []);
      expect([w.id, w.tools.filter((t) => !granted.has(t))]).toEqual([w.id, []]);
    }
  });
});

describe("Phase 1b: saving an objective", () => {
  it("sends what Khaneil saw and the server parser accepts it", async () => {
    const { objectiveSaveOf, parseObjectiveSave, objectiveGoalRow, nextObjectiveCode } = await import("./persist");
    const c = say("Research and validate a new Benjaire product idea: market research, competitor analysis and pricing, no purchases and no publishing");
    const save = objectiveSaveOf(c.draft!.objectiveRecord!);
    const parsed = parseObjectiveSave(JSON.parse(JSON.stringify(save)), "2026-12-06");
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(objectiveGoalRow(parsed.value, "OBJ-001")).toMatchObject({ status: "proposed", area: "business", level: "initiative", approval_required: true });
    expect(nextObjectiveCode(["OBJ-001", "OBJ-003", "LS-001"])).toBe("OBJ-002");
  });
});

describe("Phase 1c: other ways in", () => {
  it("only sentences offer planning, and the words wait for Mission Control once", async () => {
    const { looksLikeObjective, askToPlan, takePendingObjective, buildingObjectiveText } = await import("./entry");
    expect(looksLikeObjective("nina")).toBe(false);
    expect(looksLikeObjective("grow Benjaire revenue this quarter")).toBe(true);
    askToPlan(buildingObjectiveText("Product & Growth Tower"));
    expect(takePendingObjective()).toBe("For Product & Growth Tower: ");
    expect(takePendingObjective()).toBeNull();
  });
});

describe("Phase 2: executive briefing", () => {
  it("the Compass reports add saved objectives and missions, and say nothing about them when absent", async () => {
    const { buildReport } = await import("../strategy/reports");
    const { LIFE_STRATEGY_SEEDS } = await import("../strategy/seeds");
    const base = { seeds: LIFE_STRATEGY_SEEDS, measurements: [], approvals: [], decisions: null, work: { open: 0, completed: 0, failed: 0, unaligned: 0 }, now: new Date("2026-12-06T12:00:00Z") };
    expect(buildReport("daily", base).facts.some((f) => f.section === "Mission Control")).toBe(false);
    const r = buildReport("weekly", {
      ...base,
      objectives: [
        { code: "OBJ-001", status: "proposed", target_date: null },
        { code: "OBJ-002", status: "active", target_date: "2026-12-20" },
      ],
      missions: [
        { state: "AWAITING_APPROVAL", mode: "dry_run" },
        { state: "RUNNING", mode: "live" },
        { state: "COMPLETED", mode: "dry_run" },
      ],
    });
    const f = r.facts.find((x) => x.section === "Mission Control")!;
    expect(f.text).toBe("2 saved objectives (1 waiting for you to confirm, 1 active); 1 mission waiting for approval, 1 under way, 0 blocked or failed, 1 completed (1 live, the rest dry runs). Due within 30 days: OBJ-002.");
  });
});

describe("Phase 3: memory for an objective", () => {
  const hit = (key: string, trust: string, matches: number, extra: object = {}) =>
    ({ key, origin: "organization", id: key, title: key, snippet: "x".repeat(300), source: "Mission ATLAS-002", link: null, trust, trustLabel: trust === "verified" ? "Verified by Khaneil" : "Not verified", at: "2026-12-04T10:00:00Z", matches, stale: false, flags: [], linked: [], sample: false, ...extra }) as never;
  it("facts first, leads labelled, inside the budget, nothing for personal objectives", async () => {
    const { memoryForObjective } = await import("./memory");
    const o = { title: "Validate a Benjaire product", targetOutcome: "A go or no-go", successCriteria: [], domain: "business" as const };
    const m = memoryForObjective(o, [hit("lead", "unverified", 5), hit("fact", "verified", 1), hit("flagged", "verified", 9, { flags: ["instruction-like"] }), hit("none", "verified", 0)], { items: 2, chars: 3000 });
    expect(m.facts.map((f) => f.key)).toEqual(["fact"]);
    expect(m.leads.map((f) => f.key)).toEqual(["flagged"]);
    expect(m.facts[0].provenance).toBe("Verified by Khaneil · Mission ATLAS-002 · 2026-12-04");
    expect(m.left).toBe(2);
    expect(memoryForObjective({ ...o, domain: "wellbeing" }, [hit("fact", "verified", 3)]).closed).toMatch(/Personal/);
  });
});

describe("Phase 4: work kind versions and team selection", () => {
  it("one version per work kind; a changed definition shows as a new version", async () => {
    const { WORK_KIND_VERSIONS, changedWorkKinds, workKindVersionById } = await import("./workKinds");
    const { WORK_KINDS } = await import("../missions/departments");
    expect(WORK_KIND_VERSIONS.map((s) => s.id)).toEqual(WORK_KINDS.map((w) => w.id));
    const v = workKindVersionById("commercial.pricing")!.version;
    expect(v).toMatch(/^[0-9a-f]{8}$/);
    expect(changedWorkKinds({ "commercial.pricing": v, "research.market": "00000000", "no.such": "x" })).toEqual(["research.market"]);
  });
  it("ranks the eligible lead first and explains every alternative", async () => {
    const { teamFor } = await import("./workKinds");
    const team = teamFor("commercial.pricing", AGENTS);
    expect(team[0]).toMatchObject({ agentId: "commerce-operations-manager", role: "lead" });
    for (const c of team) expect(c.why.length).toBeGreaterThan(5);
    expect(team.filter((c) => c.eligible).every((c) => c.missing.length === 0)).toBe(true);
    const preferred = team.find((c) => c.eligible && c.role !== "lead");
    if (preferred) expect(teamFor("commercial.pricing", AGENTS, [preferred.agentId])[0].agentId).toBe(preferred.agentId);
    expect(teamFor("mission.plan", AGENTS)).toEqual([]);
  });
});

describe("Phase 5: execution events", () => {
  it("logs only moves the lifecycle allows, in mission_events' shape, once per key", async () => {
    const { objectiveEventRow, taskEventKind, evidenceEventRow, isExecutionEvent } = await import("./events");
    const ok = objectiveEventRow("o1", 1, "awaiting_approval", { kind: "approve", by: "Khaneil" }, "Khaneil");
    expect(ok).toMatchObject({ ok: true, to: "ready", row: { kind: "objective.approved", from_state: "awaiting_approval", to_state: "ready", event_key: "objective:o1:1:approve" } });
    expect(objectiveEventRow("o1", 2, "draft", { kind: "approve", by: "Khaneil" }, "Khaneil").ok).toBe(false);
    expect(objectiveEventRow("o1", 2, "awaiting_approval", { kind: "approve", by: "an agent" }, "agent").ok).toBe(false);
    expect([taskEventKind("running"), taskEventKind("completed"), taskEventKind("skipped")]).toEqual(["task.started", "task.finished", null]);
    expect(evidenceEventRow("o1", 3, "https://github.com/x/y/pull/1", "Khaneil")?.kind).toBe("objective.evidence_added");
    expect(evidenceEventRow("o1", 3, "trust me", "Khaneil")).toBeNull();
    expect(isExecutionEvent("objective.completed") && !isExecutionEvent("objective.done")).toBe(true);
  });
});

describe("Phase 6: decision workspace", () => {
  const criteria = [{ name: "Revenue", weight: 3 }, { name: "Effort", weight: 1 }];
  const opt = (label: string, revenue: number, effort: number, costUsd: number | null = null) => ({ label, scores: { Revenue: revenue, Effort: effort }, costUsd, risk: null, evidence: null });
  it("weighs, flags a close call and words it as a recommendation", async () => {
    const { weighOptions } = await import("./decisions");
    const r = weighOptions(criteria, [opt("Template pack", 4, 3), opt("Course", 2, 5)]);
    expect(r.ranked.map((x) => [x.label, x.score])).toEqual([["Template pack", 3.75], ["Course", 2.75]]);
    expect(r.recommendation).toBe("Recommendation, not a fact: Template pack scores 3.75 of 5, strongest on Revenue. Next is Course at 2.75.");
    expect(weighOptions(criteria, [opt("A", 3, 3), opt("B", 3, 3)]).closeCall).toBe(true);
    expect(weighOptions(criteria, [opt("A", 3, 3)]).problems).toEqual(["Compare two to six options."]);
  });
  it("Khaneil's choice fills the existing decision journal and its parser accepts it", async () => {
    const { journalEntryOf } = await import("./decisions");
    const { parseDecision } = await import("../strategy/decisions");
    const entry = journalEntryOf("First Benjaire product", criteria, [opt("Template pack", 4, 3, 0), opt("Course", 2, 5, 120)], "Course", { reviewOn: "2027-01-15" });
    expect(entry?.rationale).toBe("Weighed on Revenue ×3, Effort ×1. Chose Course over the top score (Template pack).");
    expect(parseDecision(JSON.parse(JSON.stringify(entry)), "2026-12-06").ok).toBe(true);
    expect(journalEntryOf("x", criteria, [opt("A", 1, 1), opt("B", 2, 2)], "C")).toBeNull();
  });
});

describe("Phase 7: evaluation set and model routing", () => {
  it("the rules reader passes every evaluation case, so the gate is open for it", async () => {
    const { runEvals, evalGate } = await import("./evaluation");
    const results = runEvals((r) => say(r).draft ?? null);
    expect(results.filter((r) => !r.passed)).toEqual([]);
    expect(evalGate(results)).toEqual({ allowed: true, score: `${results.length} of ${results.length}` });
    expect(evalGate(runEvals(() => null)).allowed).toBe(false);
  });
  it("every step routes to no model while AI spend is paused, and to its rule tier after", async () => {
    const { routesFor } = await import("./evaluation");
    const plan = say("Research and validate a new Benjaire product idea: market research, competitor analysis and pricing, no purchases and no publishing").draft!.plan;
    const paused = routesFor(plan, "2026-12-06");
    expect(paused.every((s) => s.route.tier === 0 && s.route.estimatedUsd === 0)).toBe(true);
    expect(paused.some((s) => s.route.held?.includes("AI calls are off"))).toBe(true);
    const after = routesFor(plan, "2027-01-02");
    expect(after.find((s) => s.work === "research.market")?.route.tier).toBe(2);
    expect(after.find((s) => s.work === "mission.plan")?.route.tier).toBe(0);
  });
});

describe("Phase 8: improvement proposals", () => {
  it("proposes a grant for a team member missing tools, asks for numbers, never changes anything", async () => {
    const { proposalsFor } = await import("./improvements");
    const o = say("Build a strategy to grow Benjaire revenue with pricing and a launch plan").draft!.objectiveRecord!;
    const withGap = { ...o, team: o.team.map((m, i) => (i === 0 ? { ...m, missingTools: ["handoff.report"] } : m)) };
    const ps = proposalsFor(withGap, AGENTS, [{ id: "x", passed: false, why: ["state draft"] }]);
    expect(ps.find((p) => p.kind === "grant")).toMatchObject({ needsApproval: true });
    expect(ps.map((p) => p.id)).toEqual(expect.arrayContaining(["input:target", "input:baseline", "evaluation:x"]));
    expect(new Set(ps.map((p) => p.id)).size).toBe(ps.length);
    // The reference objective, after the gap fixes, needs no grant.
    const clean = say("Research and validate a new Benjaire product idea: market research, competitor analysis and pricing, no purchases and no publishing").draft!.objectiveRecord!;
    expect(proposalsFor(clean, AGENTS).filter((p) => p.kind === "grant")).toEqual([]);
  });
});

describe("Phase 10: city hooks", () => {
  const NOW_MS = Date.parse("2026-12-06T12:00:00Z");
  const task = (over: object) => ({ id: "t", key: "t", title: "t", kind: "work", department: "product_growth", work: "commercial.pricing", agentId: "commerce-operations-manager", agentName: "Sofia", state: "running", dependsOn: [], reviews: null, runIf: null, outcome: null, attempts: 1, revisions: 0, maxCostUsd: 1, costUsd: 0, approvalId: null, externalExecutionId: "1590", blockedReason: null, error: null, findings: [], deliverables: [], startedAt: null, finishedAt: null, ...over });
  const mission = (code: string, mode: string, tasks: object[]) => ({ code, mode, tasks }) as never;
  it("lights a building only for live work n8n accepted, never for dry runs or simulation", async () => {
    const { cityActivity } = await import("./city");
    const { DEPARTMENTS } = await import("../missions/departments");
    const tower = DEPARTMENTS.find((d) => d.id === "product_growth")!.projectId;
    const a = cityActivity([mission("ATLAS-004", "live", [task({}), task({ state: "running", externalExecutionId: null })]), mission("ATLAS-005", "dry_run", [task({})])], NOW_MS);
    expect(a).toEqual([{ projectId: tower, department: "Product & Growth", signal: "working", label: "1 task running for ATLAS-004", missions: ["ATLAS-004"] }]);
    const done = cityActivity([mission("ATLAS-006", "live", [task({ state: "completed", deliverables: ["brief"], finishedAt: "2026-12-06T10:00:00Z" })])], NOW_MS);
    expect(done[0].signal).toBe("finished");
    expect(cityActivity([mission("ATLAS-006", "live", [task({ state: "completed", deliverables: ["brief"], finishedAt: "2026-12-01T10:00:00Z" })])], NOW_MS)).toEqual([]);
    expect(cityActivity([mission("A", "live", [task({}), task({ state: "failed" })])], NOW_MS)[0].signal).toBe("blocked");
  });
});
