import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { RUNTIME_ADAPTERS, RUNTIME_CHECK_WORK } from "./adapters";
import { WORK_KINDS, workKind } from "./departments";
import { authorizeMissionTask } from "./governance";
import { CLOUD_CHECK_1, CLOUD_CHECK_2, CLOUD_CHECK_AGENTS, TEMPLATES } from "./templates";

// The Oracle infrastructure check for every agent (Khaneil, 2027-01-02: "get all my agents to run a test on oracle so
// we know that the infrastructure is set up for them to run"; card "Yes, no tools needed").

const named = catalog.agents.filter((a) => a.registry?.identity?.displayName).map((a) => a.id);

describe("Oracle check for every agent", () => {
  it("covers every named agent in the catalog, each once", () => {
    const listed = [...CLOUD_CHECK_AGENTS[CLOUD_CHECK_1]!, ...CLOUD_CHECK_AGENTS[CLOUD_CHECK_2]!];
    expect(new Set(listed).size).toBe(listed.length);
    expect([...listed].sort()).toEqual([...new Set(named)].sort());
  });

  it("gives each agent one check step after the plan, at $0, within a mission's step limit", () => {
    for (const code of [CLOUD_CHECK_1, CLOUD_CHECK_2]) {
      const plan = TEMPLATES[code]!.build();
      const checks = plan.tasks.filter((t) => t.work === RUNTIME_CHECK_WORK);
      expect(checks.map((t) => t.agentId)).toEqual([...CLOUD_CHECK_AGENTS[code]!]);
      expect(checks.every((t) => t.maxCostUsd === 0 && t.dependsOn.join() === "plan")).toBe(true);
      expect(plan.tasks.length).toBeLessThanOrEqual(16);
      expect(plan.estimatedCostUsd).toBe(0);
      // Each step names the agent as Khaneil knows them, never by id.
      expect(checks.every((t) => !t.title.includes(t.agentId))).toBe(true);
    }
  });

  it("is the only work any agent may run, and it uses no tools and no model", () => {
    expect(WORK_KINDS.filter((w) => w.anyAgent).map((w) => w.id)).toEqual([RUNTIME_CHECK_WORK]);
    expect(workKind(RUNTIME_CHECK_WORK)).toMatchObject({ tools: [], level: 1 });
    expect(RUNTIME_ADAPTERS.find((a) => a.work === RUNTIME_CHECK_WORK)).toMatchObject({ modelCallsPerAttempt: 0, providers: [] });
  });

  it("lets an agent with no grants run the check live, and nothing else", () => {
    const base = { missionAutonomy: 1 as const, mode: "live" as const, agentId: "site-builder", costUsd: 0, budgetRemainingUsd: 0.1, authorizedByGate: false, stop: null, attempts: 0, delegationDepth: 1 };
    expect(authorizeMissionTask({ ...base, work: RUNTIME_CHECK_WORK }).kind).toBe("allowed");
    expect(authorizeMissionTask({ ...base, work: "operations.cloud_review" })).toMatchObject({ kind: "refused" });
    expect(authorizeMissionTask({ ...base, work: RUNTIME_CHECK_WORK, stop: "on" })).toMatchObject({ kind: "refused" });
  });
});
