import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ACADEMY } from "../academy/registry";
import { catalog } from "../catalog";
import type { Agent } from "../catalog/types";
import { RUNTIME_ADAPTERS } from "../missions/adapters";
import { needsContract } from "../missions/agentContracts";
import { SKILL_REGISTRY } from "../skills/registry";
import { agentSpec, CREW_WORK, executionMethod, gapsByPart, SPEC_PARTS, specMarkdown, type AgentSpec, type SpecFacts } from "./agentSpec";

// ATLAS-FACTORY-001 F-1. The pilot gaps below are what the sources say today. A gap leaves this list
// only when its own source is fixed (catalog, grants, adapters, certification, the hand-written
// prompt); never edit the expected list to make the test pass without that fix.

const CODE_EXT = /\.(js|mjs|cjs|ts|py)$/;
const SKIP = new Set(["node_modules", "fixtures"]);

function codeFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...codeFiles(p));
    else if (CODE_EXT.test(name) && !/\.test\./.test(name)) out.push(p);
  }
  return out;
}

const SCANNED = [...codeFiles("ops"), ...codeFiles("src")].filter((f) => f !== join("src", "organization", "brief.ts"));
const TEXT = new Map(SCANNED.map((f) => [f, readFileSync(f, "utf8")]));

/** Files that write "You are <name>" instructions themselves instead of using professionalBrief. */
function handWrittenPrompts(displayName: string): string[] {
  const needle = `You are ${displayName}`;
  return [...TEXT].filter(([, t]) => t.includes(needle)).map(([f]) => f.split("\\").join("/")).sort();
}

const facts = (a: Agent): SpecFacts => ({ handWrittenPrompts: handWrittenPrompts(a.registry?.identity?.displayName ?? a.name) });
const byId = (id: string) => {
  const a = catalog.agents.find((x) => x.id === id);
  if (!a) throw new Error(`${id} not in catalog`);
  return a;
};
const spec = (id: string): AgentSpec => agentSpec(byId(id), SKILL_REGISTRY, ACADEMY, facts(byId(id)));
const codes = (s: AgentSpec) => s.gaps.map((g) => g.code);

describe("agent spec: every agent with a contract", () => {
  const agents = catalog.agents.filter(needsContract);

  it("covers the AI workforce", () => {
    expect(agents.length).toBeGreaterThanOrEqual(18);
  });

  it("gives every agent all 11 parts, in order, each with a source", () => {
    for (const a of agents) {
      const s = agentSpec(a, SKILL_REGISTRY, ACADEMY);
      expect(s.parts.map((p) => p.id)).toEqual(SPEC_PARTS.map((p) => p.id));
      for (const p of s.parts) expect(p.sources.length, `${a.id} ${p.id}`).toBeGreaterThan(0);
      expect(s.parts.some((p) => p.state === "verified"), a.id).toBe(false);
      expect(new Set(codes(s)).size, `${a.id} duplicate gap codes`).toBe(codes(s).length);
    }
  });

  it("never lets a play be verified by the agent that did it", () => {
    for (const a of agents) expect(codes(agentSpec(a, SKILL_REGISTRY, ACADEMY)).filter((c) => c.startsWith("self_verified:")), a.id).toEqual([]);
  });

  it("names only real crew jobs", () => {
    const runtime = new Set(RUNTIME_ADAPTERS.map((r) => r.work));
    for (const w of CREW_WORK) expect(runtime.has(w), w).toBe(true);
  });

  it("prints Markdown with every part and gap", () => {
    const s = spec("career-studio-lead");
    const md = specMarkdown(s);
    for (const p of SPEC_PARTS) expect(md).toContain(p.label);
    for (const g of s.gaps) expect(md).toContain(g.code);
  });

  it("escapes backslashes and pipes in table cells", () => {
    const s = spec("career-studio-lead");
    const odd: AgentSpec = { ...s, parts: s.parts.map((p, i) => (i === 0 ? { ...p, summary: ["a|b \\| c"] } : p)) };
    expect(specMarkdown(odd)).toContain("a\\|b \\\\\\| c");
  });

  it("counts gaps by part", () => {
    const specs = ["career-studio-lead", "documentation-lead"].map(spec);
    const counts = gapsByPart(specs);
    expect(Object.values(counts).reduce((x, y) => x + y, 0)).toBe(specs.reduce((n, s) => n + s.gaps.length, 0));
  });
});

describe("agent spec: the five pilot agents today (2026-12-26)", () => {
  it("Grace Mwangi: skills and career work need tools she isn't granted, and no adapter runs career research", () => {
    const s = spec("career-studio-lead");
    expect(codes(s)).toEqual([
      "hand_written:ops/eval/eval002/n8n/01-gather.js",
      "hand_written:ops/feeds/compass-mission.workflow.js",
      "hand_written:ops/feeds/evidence-chain.workflow.js",
      "hand_written:ops/feeds/grace-job-feed.workflow.js",
      "skill_tool_not_granted:deep-research:research.web_search",
      "skill_tool_not_granted:deep-research:model.advanced",
      "skill_tool_not_granted:deep-research:handoff.report",
      "skill_tool_not_granted:report-generation:model.light",
      "skill_tool_not_granted:report-generation:handoff.report",
      "skill_tool_not_granted:self-evaluation:model.light",
      "skill_tool_not_granted:self-evaluation:improvement.propose",
      "skill_planned:career-opportunity-discovery",
      "skill_planned:job-qualification-analysis",
      "skill_planned:resume-optimization",
      "no_academy",
      "no_adapter:career.research",
      "work_tool_not_granted:career.research:research.web_search",
      "work_tool_not_granted:career.research:model.light",
      "work_tool_not_granted:career.research:model.advanced",
      "work_tool_not_granted:career.research:handoff.report",
      "exam_blueprint",
    ]);
    expect(s.execution.method).toBe("single_agent");
  });

  it("Leila Haddad: no skills, Academy, role framework or practical mission", () => {
    expect(codes(spec("benjaire-product-lab"))).toEqual(["hand_written:ops/feeds/problem-validation.workflow.js", "no_skills", "no_academy", "no_framework", "no_practical"]);
  });

  it("Andre Thompson: the most complete spec; instructions hand-written in seven places", () => {
    expect(codes(spec("benjaire-ops-monitor"))).toEqual([
      "hand_written:ops/academy/build-runner.mjs",
      "hand_written:ops/claude-steps/engine.cjs",
      "hand_written:ops/eval/eval002/n8n/01-gather.js",
      "hand_written:ops/eval/eval002/n8n/02-round2.js",
      "hand_written:ops/eval/eval002/n8n/03-round3.js",
      "hand_written:ops/n8n/andre-academy.sdk.js",
      "hand_written:ops/n8n/andre-benjaire-memo.sdk.js",
      "exam_blueprint",
    ]);
  });

  it("Connor Walsh: no skills, no adapter for access reviews", () => {
    expect(codes(spec("soc-detection-lead"))).toEqual([
      "hand_written:ops/claude-steps/engine.cjs",
      "no_skills",
      "no_academy",
      "no_adapter:review.access",
      "work_tool_not_granted:review.access:status.read",
      "work_tool_not_granted:review.access:decision.record",
      "exam_blueprint",
      "no_practical",
    ]);
  });

  it("Eleanor Park: providers allot more than her $0 contract cap", () => {
    const s = spec("documentation-lead");
    expect(codes(s)).toEqual([
      "hand_written:ops/eval/eval002/n8n/01-gather.js",
      "hand_written:ops/eval/eval002/n8n/02-round2.js",
      "hand_written:src/certification/eval003/audit.ts",
      "skill_tool_not_granted:report-generation:model.light",
      "skill_tool_not_granted:report-generation:handoff.report",
      "skill_tool_not_granted:self-evaluation:model.light",
      "skill_tool_not_granted:self-evaluation:improvement.propose",
      "skill_planned:technical-documentation",
      "skill_planned:memory-enrichment",
      "skill_planned:knowledge-conflict-resolution",
      "no_academy",
      "exam_blueprint",
      "budget_mismatch",
    ]);
  });
});

describe("agent spec: rules", () => {
  const grace = byId("career-studio-lead");
  const contract = grace.registry!.contract!;
  const withPlays = (plays: typeof contract.plays, budget = contract.budget): Agent => ({ ...grace, registry: { ...grace.registry!, contract: { ...contract, plays, budget } } });

  it("flags a play its own agent verifies", () => {
    const a = withPlays([{ ...contract.plays[0], verify: { by: grace.id, evidence: ["its own say-so"] } }]);
    expect(codes(agentSpec(a, SKILL_REGISTRY, ACADEMY))).toContain(`self_verified:${contract.plays[0].key}`);
  });

  it("flags a model allotment above the contract cap", () => {
    const a = withPlays(contract.plays, { ...contract.budget, monthlyCapUsd: 0 });
    expect(codes(agentSpec(a, SKILL_REGISTRY, ACADEMY))).toContain("budget_mismatch");
  });

  it("is verified only by a production record the caller passes", () => {
    const s = agentSpec(grace, SKILL_REGISTRY, ACADEMY, { verified: { deliverables: "receipt ATLAS-000" } });
    const d = s.parts.find((p) => p.id === "deliverables")!;
    expect(d.state).toBe("verified");
    expect(d.summary).toContain("Verified by receipt ATLAS-000");
  });

  it("never marks a missing part verified", () => {
    const a: Agent = { ...grace, registry: { ...grace.registry!, contract: undefined } };
    const s = agentSpec(a, SKILL_REGISTRY, ACADEMY, { verified: { objectives: "anything" } });
    expect(s.parts.find((p) => p.id === "objectives")!.state).toBe("missing");
  });

  it("picks a crew only for crew work and n8n steps when there is no model", () => {
    const crew = withPlays([{ ...contract.plays[0], workKind: "research.product_intelligence" }]);
    expect(executionMethod(crew).method).toBe("crew");
    const plain: Agent = { ...grace, id: "no-such-agent", registry: { ...grace.registry!, contract: { ...contract, plays: [] } } };
    expect(executionMethod(plain).method).toBe("deterministic");
  });
});
