import { describe, expect, it } from "vitest";
import { catalog, manifestIssues } from "../catalog";
import type { Agent } from "../catalog/types";
import type { ContractPlay, MissionContract } from "../registry/types";
import { PROGRAMS, programsFor } from "../strategy/programs";
import {
  agentContractProblems,
  ALL_AGENTS_MONTHLY_CAP_USD,
  agentsServing,
  contractOf,
  goalForAutomation,
  goalOwners,
  handoffLoops,
  intelligenceMix,
  isKnownGoalCode,
  needsContract,
  ORCHESTRATION_AGENT_IDS,
  ownersWithoutExecution,
  playForAutomation,
} from "./agentContracts";

const play = (over: Partial<ContractPlay> = {}): ContractPlay => ({
  key: "weekly-revenue",
  title: "Measure weekly revenue",
  serves: ["LS-004"],
  kind: "standing",
  level: "observe",
  evidence: { state: "planned" },
  trigger: "schedule",
  cadence: "0 9 * * 1",
  inputs: ["Recorded sales"],
  runs: [],
  deliverable: { key: "weekly-revenue", format: "measurement", home: "goal_measurements" },
  doneWhen: "A measurement is recorded",
  verify: { by: "khaneil", evidence: ["goal_measurements row"] },
  measures: "LS-004",
  ...over,
});

const contract = (over: Partial<MissionContract> = {}): MissionContract => ({
  version: 1,
  reviewed: null,
  purpose: "Measure revenue.",
  serves: ["LS-004"],
  owns: [],
  accountableTo: "Khaneil",
  automations: {},
  plays: [play()],
  kpis: [{ name: "Monthly revenue", goal: "LS-004", unit: "usd", target: "$1,000", source: "goal_measurements" }],
  collaborates: [],
  authority: { autonomy: 1, approvals: ["financial"], never: [] },
  budget: { monthlyCapUsd: 0, stopWhen: ["Khaneil asks it to stop"] },
  ...over,
});

const agent = (id: string, over: Partial<Agent> = {}): Agent =>
  ({
    id,
    name: id,
    purpose: "x",
    status: "idle",
    lastRun: null,
    history: [],
    links: [],
    projectId: "p",
    repository: "r",
    registry: { classification: { type: "A", confidence: "verified" } },
    ...over,
  }) as Agent;

const withContract = (id: string, c: MissionContract, over: Partial<Agent> = {}) =>
  agent(id, { registry: { classification: { type: "A", confidence: "verified" }, governance: { autonomy: 2 }, contract: c }, ...over } as Partial<Agent>);

/** Problems for these agents only (seeded goal owners aren't among them). */
const own = (agents: Agent[]) => agentContractProblems(agents).filter((p) => !/^(LS|LSD|LSV)-\d{3}: owner/.test(p));

describe("agent mission contracts in the catalog", () => {
  const agents = catalog.agents;

  it("parse without manifest issues", () => {
    expect(manifestIssues.filter((i) => /contract/.test(i.message) || /contract/.test(String((i as { path?: string }).path ?? "")))).toEqual([]);
  });

  it("hold for every agent, automation and seeded goal owner", () => {
    expect(agentContractProblems(agents)).toEqual([]);
  });

  it("cover all 21 agents: 18 AI agents in use plus Atlas Executive, Engineer and QA", () => {
    const missing = agents.filter((a) => needsContract(a) && !contractOf(a)).map((a) => a.id);
    expect(missing).toEqual([]);
    expect(agents.filter((a) => contractOf(a)).length).toBe(21);
    for (const id of ORCHESTRATION_AGENT_IDS) expect(contractOf(agents.find((a) => a.id === id)!), id).toBeDefined();
  });

  it("define all 12 parts in every contract", () => {
    for (const a of agents) {
      const c = contractOf(a);
      if (!c) continue;
      expect(c.purpose.length, a.id).toBeGreaterThan(20); // 1 purpose
      expect(c.serves.length, a.id).toBeGreaterThan(0); // 2 objectives
      expect(c.accountableTo, a.id).toBe("Khaneil"); // 3 owner
      expect(Object.keys(c.automations).length + (c.plays.every((p) => p.evidence.state === "planned") ? 1 : 0), a.id).toBeGreaterThan(0); // 4
      expect(c.plays.length, a.id).toBeGreaterThan(0); // 5
      for (const p of c.plays) {
        expect(p.inputs.length, `${a.id}/${p.key}`).toBeGreaterThan(0); // 6
        expect(p.deliverable.key, `${a.id}/${p.key}`).toBeTruthy(); // 7
        expect(p.verify.evidence.length, `${a.id}/${p.key}`).toBeGreaterThan(0); // 9
      }
      expect(c.kpis.length, a.id).toBeGreaterThan(0); // 8
      expect(Array.isArray(c.collaborates), a.id).toBe(true); // 10
      expect(c.authority.never.length, a.id).toBeGreaterThan(0); // 11
      expect(c.budget.stopWhen.length, a.id).toBeGreaterThan(0); // 12
    }
  });

  it("never measure an outcome by counting runs", () => {
    for (const a of agents)
      for (const k of contractOf(a)?.kpis ?? []) expect(`${k.name} ${k.unit}`, `${a.id}`).not.toMatch(/\b(runs?|executions?|ticks?)\b/i);
  });

  it("record goal ownership exactly as atlas.goals has it (no moves)", () => {
    for (const [code, owner] of goalOwners()) {
      expect(agentsServing(agents, code), code).toContain(owner);
      expect(contractOf(agents.find((a) => a.id === owner)!)?.owns, code).toContain(code);
    }
  });

  it("classify owned automations by intelligence level, with monitoring still the largest share", () => {
    const mix = intelligenceMix(agents);
    expect(Object.values(mix).reduce((s, n) => s + n, 0)).toBeGreaterThan(50);
    expect(mix.observe + mix.understand).toBeGreaterThan(mix.decide + mix.execute + mix.adapt);
  });

  it("name the goal owners that can't act on their own goal yet", () => {
    // Nina (site-builder) acts on LS-007 since 2026-12-07: the evidence chain draft configures her publish-evidence play.
    expect(ownersWithoutExecution(agents).map((o) => o.agentId).sort()).toEqual(["benjaire-ops-monitor"]);
  });

  it("attribute a run to a goal only when exactly one play serving one goal runs it", () => {
    expect(goalForAutomation(agents, "benjaire-flow-reminders")).toBe("LS-004");
    expect(playForAutomation(agents, "benjaire-flow-reminders")?.agentId).toBe("benjaire-inquiry-manager");
    expect(playForAutomation(agents, "atlas-executive")?.agentId).toBe("atlas-executive");
    expect(goalForAutomation(agents, "not-an-automation")).toBeNull();
  });

  it("group existing goals into the three programs without a second goal list", () => {
    expect(PROGRAMS.map((p) => p.name)).toEqual(["Project Ascend", "Project Genesis", "Project Frontier"]);
    for (const p of PROGRAMS) for (const code of p.goals) expect(isKnownGoalCode(code), code).toBe(true);
    expect(programsFor("LS-001")).toEqual(["ascend"]);
    expect(programsFor("LS-008")).toEqual(["ascend", "frontier"]);
    for (const p of PROGRAMS) expect(p.goals.some((g) => agentsServing(agents, g).length > 0), p.id).toBe(true);
  });
});

describe("agentContractProblems", () => {
  it("accepts a well-formed contract", () => {
    expect(own([withContract("andre", contract())])).toEqual([]);
  });

  it("keeps every contract's monthly cap inside the $40 Khaneil set for all agents (2026-12-06)", () => {
    expect(ALL_AGENTS_MONTHLY_CAP_USD).toBe(40);
    const total = catalog.agents.reduce((sum, a) => sum + (contractOf(a)?.budget.monthlyCapUsd ?? 0), 0);
    expect(total).toBeLessThanOrEqual(ALL_AGENTS_MONTHLY_CAP_USD);
    const rich = (id: string) => withContract(id, contract({ budget: { monthlyCapUsd: 30, stopWhen: ["Cap reached"] } }));
    expect(own([rich("a"), rich("b")])).toContain("Contract caps add up to $60 a month, over the $40 Khaneil set for all agents.");
  });

  it("requires a contract for an AI agent in use, but not for a retired one", () => {
    expect(own([agent("a")])).toEqual(["a: has no mission contract."]);
    expect(own([agent("a", { status: "retired" })])).toEqual([]);
  });

  it("rejects unknown goal codes and plays that serve goals the contract doesn't", () => {
    const p = own([withContract("a", contract({ serves: ["ZZ-999"], kpis: [], plays: [play({ serves: ["LS-004"] })] }))]);
    expect(p).toContain("a: serves ZZ-999, which isn't a known goal code.");
    expect(p).toContain("a play weekly-revenue: serves LS-004, which the contract doesn't.");
    expect(p).toContain("a: has no outcome KPI.");
  });

  it("accepts objectives saved from Mission Control", () => {
    expect(isKnownGoalCode("OBJ-012")).toBe(true);
    expect(isKnownGoalCode("BJR-001")).toBe(true);
    expect(isKnownGoalCode("LS-099")).toBe(false);
  });

  it("checks cadence, automations, work kinds and approvals", () => {
    const auto = agent("someone-elses", { ownedBy: "other", registry: undefined });
    const p = own([
      auto,
      withContract(
        "a",
        contract({
          authority: { autonomy: 1, approvals: ["anything"], never: [] },
          plays: [play({ cadence: "every monday", runs: ["someone-elses", "ghost"], workKind: "made.up" })],
        }),
      ),
    ]);
    expect(p).toEqual(
      expect.arrayContaining([
        "a: approval anything isn't a sensitive category.",
        "a play weekly-revenue: cadence every monday isn't a cron schedule.",
        "a play weekly-revenue: runs someone-elses, which a doesn't own.",
        "a play weekly-revenue: runs ghost, which isn't in the catalog.",
        "a play weekly-revenue: work kind made.up isn't a mission work kind.",
      ]),
    );
  });

  it("requires every owned automation to be classified, and only owned ones", () => {
    const mine = agent("mine", { ownedBy: "a", registry: undefined });
    const theirs = agent("theirs", { ownedBy: "b", registry: undefined });
    const p = own([mine, theirs, withContract("a", contract({ automations: { theirs: "observe" } }))]);
    expect(p).toContain("a: automation mine has no intelligence level.");
    expect(p).toContain("a: classifies theirs, which a doesn't own.");
  });

  it("requires proof behind a verified play and independent verification", () => {
    const p = own([
      withContract("a", contract({ plays: [play({ evidence: { state: "verified", proof: "run 1" }, verify: { by: "a", evidence: ["x"] } })] })),
    ]);
    expect(p).toContain("a play weekly-revenue: is verified but names no automation whose runs prove it.");
    expect(p).toContain("a play weekly-revenue: is verified by its own agent; verification is independent.");
  });

  it("hands work only to a real play of a listed collaborator, and never in a loop (2026-12-06)", () => {
    const next = play({ key: "next-step" });
    const p = own([
      withContract("a", contract({ collaborates: ["b"], plays: [play({ handsTo: ["b/next-step", "c/x", "b/missing", "a/weekly-revenue"] }), next] })),
      withContract("b", contract({ plays: [play({ key: "next-step", handsTo: ["a/next-step"] })] })),
      withContract("c", contract()),
    ]);
    expect(p).toContain("a play weekly-revenue: hands to c/x, but c has no play x.");
    expect(p).toContain("a play weekly-revenue: hands to b/missing, but b has no play missing.");
    expect(p).toContain("a play weekly-revenue: hands to itself.");
    expect(p).toContain("b play next-step: hands to a, which it doesn't list as a collaborator.");
    expect(p.filter((x) => x.includes("hands to b/next-step"))).toEqual([]);
    const loop = [withContract("a", contract({ plays: [play({ key: "one", handsTo: ["a/two"] }), play({ key: "two", handsTo: ["a/one"] })] }))];
    expect(handoffLoops(loop)).toEqual([["a/one", "a/two", "a/one"]]);
    expect(own(loop)).toContain("Handoffs loop: a/one -> a/two -> a/one.");
    expect(handoffLoops(catalog.agents)).toEqual([]);
  });

  it("keeps authority at or below the agent's governance autonomy", () => {
    const p = own([withContract("a", contract({ authority: { autonomy: 4, approvals: [], never: [] } }))]);
    expect(p).toContain("a: authority autonomy 4 is above its governance level 2.");
  });

  it("files measurements only in goal_measurements, against a goal it serves", () => {
    const p = own([
      withContract("a", contract({ plays: [play({ deliverable: { key: "x-y", format: "measurement", home: "library" }, measures: undefined })] })),
    ]);
    expect(p).toContain("a play weekly-revenue: a measurement is filed in goal_measurements.");
  });

  it("flags a goal owner whose contract doesn't own the goal, and an ownership move", () => {
    const problems = agentContractProblems([
      withContract("benjaire-ops-monitor", contract({ owns: [] })),
      withContract("someone", contract({ owns: ["LS-004"] })),
    ]);
    expect(problems).toContain("LS-004: owner benjaire-ops-monitor's contract doesn't own it.");
    expect(problems).toContain("someone: owns LS-004, but atlas.goals names benjaire-ops-monitor.");
  });

  it("lists owners with no built play that acts", () => {
    const watcher = withContract("w", contract({ owns: ["LS-004"] }));
    const doer = withContract("d", contract({ owns: ["LS-004"], automations: { d: "execute" }, plays: [play({ level: "execute", evidence: { state: "configured", proof: "published" }, runs: ["d"] })] }));
    expect(ownersWithoutExecution([watcher, doer]).map((o) => o.agentId)).toEqual(["w"]);
  });
});
