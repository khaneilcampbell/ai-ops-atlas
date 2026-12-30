import { describe, expect, it } from "vitest";
import { ACADEMY } from "../academy/registry";
import { catalog } from "../catalog";
import { needsContract } from "../missions/agentContracts";
import { SKILL_REGISTRY } from "../skills/registry";
import { agentSpec, gapsByPart, specMarkdown } from "./agentSpec";

// `ATLAS_AGENT=career-studio-lead npm run agent:spec` prints that agent's spec and gaps as Markdown;
// `ATLAS_AGENT=all npm run agent:spec` prints the gap count of every agent with a contract.
// In the normal suite it only checks that the default agent's spec builds.

describe("agent spec printer", () => {
  const want = process.env.ATLAS_AGENT ?? "career-studio-lead";
  it(`prints ${want}`, () => {
    if (want === "all") {
      const specs = catalog.agents.filter(needsContract).map((a) => agentSpec(a, SKILL_REGISTRY, ACADEMY));
      const rows = specs.map((s) => `| ${s.name} | ${s.agentId} | ${s.execution.method} | ${s.gaps.length} |`);
      const parts = Object.entries(gapsByPart(specs)).map(([p, n]) => `${p} ${n}`).join(", ");
      if (process.env.ATLAS_AGENT) console.log(["| Agent | Id | Execution | Gaps |", "| --- | --- | --- | --- |", ...rows, "", `Gaps by part: ${parts}`].join("\n"));
      expect(specs.length).toBeGreaterThan(0);
      return;
    }
    const agent = catalog.agents.find((a) => a.id === want);
    expect(agent, `${want} is not an agent id in catalog/*.yaml`).toBeDefined();
    const md = specMarkdown(agentSpec(agent!, SKILL_REGISTRY, ACADEMY));
    if (process.env.ATLAS_AGENT) console.log(md);
    expect(md).toContain(want);
  });
});
