import { describe, expect, it } from "vitest";
import { catalog, manifestIssues } from "../catalog";
import type { Agent } from "../catalog/types";
import type { ContractPlay, MissionContract } from "../registry/types";
import {
  agentContractProblems,
  agentsServing,
  contractOf,
  goalForAutomation,
  goalOwners,
  isKnownGoalCode,
  needsContract,
  playForAutomation,
} from "./agentContracts";

const play = (over: Partial<ContractPlay> = {}): ContractPlay => ({
  key: "weekly-revenue",
  title: "Measure weekly revenue",
  serves: ["LS-004"],
  state: "planned",
  trigger: "schedule",
  cadence: "0 9 * * 1",
  runs: [],
  deliverable: { key: "weekly-revenue", format: "measurement", home: "goal_measurements" },
  doneWhen: "A measurement is recorded",
  measures: "LS-004",
  ...over,
});

const contract = (over: Partial<MissionContract> = {}): MissionContract => ({
  version: 1,
  reviewed: null,
  mission: "Measure revenue.",
  modes: ["analysis"],
  serves: ["LS-004"],
  plays: [play()],
  approvals: ["financial"],
  never: [],
  collaborates: [],
  monthlyCapUsd: 0,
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
  agent(id, { registry: { classification: { type: "A", confidence: "verified" }, contract: c }, ...over });

/** Problems for these agents only (seeded goal owners aren't among them). */
const own = (agents: Agent[]) => agentContractProblems(agents).filter((p) => !/^(LS|LSD|LSV)-\d{3}: owner/.test(p));

describe("agent mission contracts in the catalog", () => {
  const agents = catalog.agents;

  it("parse without manifest issues", () => {
    expect(manifestIssues.filter((i) => /contract/.test(i.message))).toEqual([]);
  });

  it("hold for every agent and every seeded goal owner", () => {
    expect(agentContractProblems(agents)).toEqual([]);
  });

  it("cover every AI agent in use", () => {
    const missing = agents.filter((a) => needsContract(a) && !contractOf(a)).map((a) => a.id);
    expect(missing).toEqual([]);
    expect(agents.filter((a) => contractOf(a)).length).toBe(20);
  });

  it("give each goal owner a contract that serves the goal", () => {
    for (const [code, owner] of goalOwners()) expect(agentsServing(agents, code), code).toContain(owner);
  });

  it("attribute a run to a goal only when exactly one play serving one goal runs it", () => {
    expect(goalForAutomation(agents, "benjaire-flow-reminders")).toBe("LS-004");
    expect(playForAutomation(agents, "benjaire-flow-reminders")?.agentId).toBe("benjaire-inquiry-manager");
    expect(goalForAutomation(agents, "not-an-automation")).toBeNull();
  });
});

describe("agentContractProblems", () => {
  it("accepts a well-formed contract", () => {
    expect(own([withContract("andre", contract())])).toEqual([]);
  });

  it("requires a contract for an AI agent in use, but not for a retired one", () => {
    expect(own([agent("a")])).toEqual(["a: has no mission contract."]);
    expect(own([agent("a", { status: "retired" })])).toEqual([]);
  });

  it("rejects unknown goal codes and plays that serve goals the contract doesn't", () => {
    const p = own([withContract("a", contract({ serves: ["ZZ-999"], plays: [play({ serves: ["LS-004"] })] }))]);
    expect(p).toContain("a: serves ZZ-999, which isn't a known goal code.");
    expect(p).toContain("a play weekly-revenue: serves LS-004, which the contract doesn't.");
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
          approvals: ["anything"],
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

  it("requires a live play to name what runs it", () => {
    const p = own([withContract("a", contract({ plays: [play({ state: "live" })] }))]);
    expect(p).toContain("a play weekly-revenue: is live but names nothing that runs it.");
  });

  it("files measurements only in goal_measurements, against a goal it serves", () => {
    const p = own([
      withContract("a", contract({ plays: [play({ deliverable: { key: "x-y", format: "measurement", home: "library" }, measures: undefined })] })),
    ]);
    expect(p).toContain("a play weekly-revenue: a measurement is filed in goal_measurements.");
  });

  it("flags a goal owner without a serving contract", () => {
    const problems = agentContractProblems([withContract("benjaire-ops-monitor", contract({ serves: ["LS-004"], plays: [play()] }))]);
    expect(problems).toContain("LS-003: owner benjaire-ops-monitor's contract doesn't serve it.");
  });
});
