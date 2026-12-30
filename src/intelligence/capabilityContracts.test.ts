import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { SKILL_TIERS } from "../skills/types";
import { CAPABILITIES } from "./capabilities";
import { capabilityContracts, CODE_RUNNERS, DOMAIN_OF, DOMAINS, skillExecution, VERIFIED_BY, workforceMatrix } from "./capabilityContracts";

const assigned = Object.fromEntries(catalog.agents.filter((a) => a.registry?.skills).map((a) => [a.id, SKILL_TIERS.flatMap((t) => a.registry!.skills![t])]));

describe("capability contracts (derived)", () => {
  it("give every capability exactly one domain, and name no capability that doesn't exist", () => {
    expect(CAPABILITIES.filter((c) => !DOMAIN_OF[c.id]).map((c) => c.id)).toEqual([]);
    expect(Object.keys(DOMAIN_OF).filter((id) => !CAPABILITIES.some((c) => c.id === id))).toEqual([]);
    expect(Object.keys(VERIFIED_BY).every((id) => CAPABILITIES.some((c) => c.id === id))).toBe(true);
  });

  it("define purpose, inputs, outputs, handler, agents, dependencies, cost, risk and tests for each", () => {
    for (const c of capabilityContracts()) {
      expect(c.purpose && c.handler && c.costLimit && c.risk, c.id).toBeTruthy();
      expect(Object.keys(c.inputs).length + Object.keys(c.outputs).length, c.id).toBeGreaterThan(0);
      expect(DOMAINS[c.domain], c.id).toBeTruthy();
    }
    const shop = capabilityContracts().find((c) => c.id === "shop.publish")!;
    expect(shop).toMatchObject({ state: "no_handler", risk: "blocked", authorizedAgents: [] });
    const pub = capabilityContracts().find((c) => c.id === "research.public_sources")!;
    expect(pub).toMatchObject({ domain: "research", risk: "low", state: "configured", costLimit: "$0", authorizedAgents: ["career-studio-lead"] });
    expect(capabilityContracts().find((c) => c.id === "web.extract")!.dependencies).toContain("Switch EXECUTION_FIRECRAWL=on");
  });

  it("only call a capability verified when a checked run is on record", () => {
    expect(capabilityContracts().filter((c) => c.state === "verified").map((c) => c.id)).toEqual(Object.keys(VERIFIED_BY));
  });

  it("separate skills that run as code from instructions only", () => {
    const ex = skillExecution(undefined, assigned);
    expect(ex.filter((s) => s.execution === "code_runner").map((s) => s.id).sort()).toEqual([...CODE_RUNNERS].sort());
    expect(ex.filter((s) => s.execution === "planned").length).toBeGreaterThan(40);
    for (const s of ex.filter((x) => x.execution === "model_instructions")) expect(s.runnableBy.length, s.id).toBeGreaterThan(0);
  });

  it("lays out the workforce by domain", () => {
    const [grace] = workforceMatrix(["career-studio-lead"]);
    expect(grace.byDomain.research).toEqual(["research.web_search", "research.public_sources"]);
    expect(grace.byDomain.creation).toEqual([]);
  });
});
