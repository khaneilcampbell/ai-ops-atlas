import { describe, expect, it } from "vitest";
import { authorizeSkill } from "./authorize";
import { classifyFailure, detectGaps, failedStep, type JobFailure } from "./gaps";
import { parseRegistryYaml } from "./parse";
import { SKILL_REGISTRY } from "./registry";
import type { SkillRegistry } from "./types";

// ATLAS-AGENT-DEV-001 step 1: the capability gap detector and the "tool" kind of skill. Nothing here
// runs code: tool skills stay unrunnable until the sandbox exists and Khaneil grants tool.run_sandboxed.

const LEILA = "benjaire-product-lab";
const WORK = "research.product_intelligence";
const NOW = "2027-01-02T03:00:00Z";

// Error texts as production recorded them (atlas.runtime_jobs, Dec 24 to Jan 2).
const ERR = {
  niche: "Stopped before the crew finished: steps: niche_scout used all 3 steps without an answer that passed its checks.",
  market: "Stopped before the crew finished: steps: market_analysis used all 4 steps without an answer that passed its checks.",
  checks: "The crew finished but 7 check(s) failed, so nothing is offered as a result.",
  module: "The CrewAI runtime gave no result. /opt/crew/venv/bin/python: Error while finding module specification for 'atlas_crew.runner' (ModuleNotFoundError: No module named 'atlas_crew')",
  db: "Stopped before the crew finished: refused: Atlas refused the call (503). The database didn't answer within 8 seconds.",
  quota: "Stopped before the crew finished: refused: Atlas did not answer: expired gemini-3.8-flash used 20 of 20 free requests today. Resets at midnight Pacific.",
  deferred: "Stopped before the crew finished: refused: Atlas did not answer: deferred Andre Thompson has 3 of 10 free Gemini requests left today and this crew can need 6, so it didn't start and used none.",
  budget: "Stopped before the crew finished: budget: Stopped: spend $0.0003 passed the $0.00 budget.",
  noSource: "No source could be read, so there is no evidence to research from. Nothing was sent to a model.",
  expired: "Not claimed before the task deadline.",
};

const fail = (jobId: string, error: string, at = "2027-01-02T00:55:00Z", extra: Partial<JobFailure> = {}): JobFailure => ({ jobId, at, error, ...extra });
// The registry as it was before the first tool (step 1): the gaps that led to price-evidence.
const NO_TOOLS = { ...SKILL_REGISTRY, skills: SKILL_REGISTRY.skills.filter((s) => s.kind !== "tool") };
const grants = { [LEILA]: ["memory.retrieve", "memory.write_working", "memory.propose_operational", "research.web_search", "model.light", "model.advanced", "handoff.report", "improvement.propose"] };

describe("failure causes", () => {
  it("tells quality failures from quota and outages", () => {
    expect(classifyFailure(ERR.niche)).toBe("quality");
    expect(classifyFailure(ERR.market)).toBe("quality");
    expect(classifyFailure(ERR.checks)).toBe("quality");
    for (const e of [ERR.quota, ERR.deferred, ERR.budget]) expect(classifyFailure(e), e).toBe("quota");
    for (const e of [ERR.module, ERR.db, ERR.noSource, ERR.expired]) expect(classifyFailure(e), e).toBe("infrastructure");
    expect(classifyFailure(null)).toBe("unknown");
  });

  it("reads the step a step-limit error names", () => {
    expect(failedStep(ERR.niche)).toBe("niche_scout");
    expect(failedStep(ERR.market)).toBe("market_analysis");
    expect(failedStep(ERR.checks)).toBeUndefined();
  });
});

describe("gap detector", () => {
  it("finds Leila's niche_scout gap from ATLAS-024's record, and nothing from one market_analysis failure", () => {
    const out = detectGaps({ agentId: LEILA, workKindId: WORK, assigned: [], grants, now: NOW, registry: NO_TOOLS, failures: [fail("b7f02c0e", ERR.niche), fail("ad78731b", ERR.niche), fail("330c5bc9", ERR.market)] });
    const gaps = out.filter((g) => g.kind === "tool_gap");
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({ id: `gap:${LEILA}:${WORK}:niche_scout`, target: `${WORK}:niche_scout`, evidence: ["b7f02c0e", "ad78731b"], checks: [] });
    expect(gaps[0].reason).toMatch(/check names not recorded/);
  });

  it("names the failing checks once the engine records them", () => {
    const checks = ["niche_scout.candidates[0]: no evidence cited"];
    const out = detectGaps({ agentId: LEILA, workKindId: WORK, assigned: [], grants, now: NOW, registry: NO_TOOLS, failures: [fail("j1", ERR.niche, undefined, { checks }), fail("j2", ERR.niche, undefined, { checks: [...checks, "niche_scout: 2 candidates; the scout evaluates 3 to 5"] })] });
    const g = out.find((x) => x.kind === "tool_gap");
    expect(g && g.kind === "tool_gap" ? g.checks : []).toEqual(["niche_scout.candidates[0]: no evidence cited", "niche_scout: 2 candidates; the scout evaluates 3 to 5"]);
  });

  it("never calls quota, outages or old failures a capability gap", () => {
    const out = detectGaps({
      agentId: LEILA, workKindId: WORK, assigned: [], grants, now: NOW,
      failures: [fail("q1", ERR.quota), fail("q2", ERR.deferred), fail("m1", ERR.module), fail("d1", ERR.db), fail("old1", ERR.niche, "2026-12-20T00:00:00Z"), fail("old2", ERR.niche, "2026-12-21T00:00:00Z")],
    });
    expect(out.some((g) => g.kind === "tool_gap")).toBe(false);
    expect(out.filter((g) => g.kind === "not_a_capability_gap").map((g) => (g.kind === "not_a_capability_gap" ? [g.cause, g.jobs] : []))).toEqual([["quota", 2], ["infrastructure", 2]]);
  });

  it("reports a missing grant as a permission gap, never as a tool to build", () => {
    const out = detectGaps({ agentId: LEILA, workKindId: WORK, assigned: [], grants: { [LEILA]: ["memory.retrieve"] }, now: NOW });
    expect(out[0].kind).toBe("permission_gap");
  });

  it("says covered when nothing is missing, and refuses unknown work", () => {
    expect(detectGaps({ agentId: LEILA, workKindId: WORK, assigned: [], grants, now: NOW }).map((g) => g.kind)).toEqual(["covered"]);
    expect(detectGaps({ agentId: LEILA, workKindId: "research.astrology", assigned: [], grants, now: NOW })[0].kind).toBe("unknown_work");
  });

  it("points to an approved tool before proposing a new one", () => {
    const tool = { ...SKILL_REGISTRY.skills[0], id: "price-evidence", name: "Price evidence", kind: "tool" as const, status: "approved" as const, tool: { entry: "tools/price-evidence/tool.py", sha256: "b".repeat(64), schema: "tools/price-evidence/schema.json", supports: [`${WORK}:niche_scout`], dependencies: [], dataClass: "public" as const, sandbox: { timeoutMs: 10_000, memoryMb: 96, maxOutputKb: 256 } } };
    const registry: SkillRegistry = { ...SKILL_REGISTRY, skills: [tool] };
    const failures = [fail("j1", ERR.niche), fail("j2", ERR.niche)];
    expect(detectGaps({ agentId: LEILA, workKindId: WORK, assigned: ["price-evidence"], grants, now: NOW, failures, registry }).map((g) => g.kind)).toEqual(["use_existing_tool"]);
    expect(detectGaps({ agentId: LEILA, workKindId: WORK, assigned: [], grants, now: NOW, failures, registry }).map((g) => g.kind)).toEqual(["tool_exists_unassigned"]);
  });
});

describe("tool kind of skill", () => {
  const entry = (tool: string, over = "") => `departments:\n  business: { name: Business, objective: genesis }\nskills:\n  - id: price-evidence\n    name: Price evidence\n    domain: research-intelligence\n    kind: tool\n    category: business\n    version: 1.0.0\n    status: draft\n    objectives: [genesis]\n    risk: low\n    tools: [tool.run_sandboxed]\n    providers: []\n    model_tier: 0\n    budget: { per_run_usd: 0, max_runs_day: 20 }\n    depends_on: []\n    memory: { reads: approved, writes: none, retain_days: 90 }\n    approvals: []\n    rollback: previous_version\n    provenance: { source: atlas, author: claude-code, reviewed_by: null, reviewed_on: null }\n    history:\n      - { version: 1.0.0, sha256: ${"a".repeat(64)}, date: "2027-01-02" }\n    review: { last: "2027-01-02", every_days: 90 }\n${over}${tool}`;
  const good = `    tool:\n      entry: tools/price-evidence/tool.py\n      sha256: ${"b".repeat(64)}\n      schema: tools/price-evidence/schema.json\n      supports: [research.product_intelligence:niche_scout]\n      dependencies: []\n      data_class: public\n      sandbox: { timeout_ms: 10000, memory_mb: 96, max_output_kb: 256 }\n`;

  it("parses a well-formed tool block", () => {
    const r = parseRegistryYaml(entry(good));
    expect(r.problems).toEqual([]);
    expect(r.skills[0].tool).toEqual({ entry: "tools/price-evidence/tool.py", sha256: "b".repeat(64), schema: "tools/price-evidence/schema.json", supports: ["research.product_intelligence:niche_scout"], dependencies: [], dataClass: "public", sandbox: { timeoutMs: 10_000, memoryMb: 96, maxOutputKb: 256 } });
  });

  it("refuses code outside its folder, packages, private data, a model, and limits above the ceilings", () => {
    const bad = (from: string, to: string) => parseRegistryYaml(entry(good.replace(from, to))).problems.join("\n");
    expect(bad("tools/price-evidence/tool.py", "ops/oracle-runtime/worker/worker.mjs")).toMatch(/tool.entry must be tools\/price-evidence\/tool.py/);
    expect(bad(`sha256: ${"b".repeat(64)}`, "sha256: latest")).toMatch(/tool.sha256 must be the sha256/);
    expect(bad("dependencies: []", "dependencies: [requests]")).toMatch(/standard library only/);
    expect(bad("data_class: public", "data_class: private")).toMatch(/data_class must be public/);
    expect(bad("timeout_ms: 10000", "timeout_ms: 60000")).toMatch(/timeout_ms/);
    expect(bad("memory_mb: 96", "memory_mb: 512")).toMatch(/memory_mb/);
    expect(bad("supports: [research.product_intelligence:niche_scout]", "supports: []")).toMatch(/tool.supports/);
    expect(parseRegistryYaml(entry(good).replace("model_tier: 0", "model_tier: 1").replace("providers: []", "providers: [anthropic]")).problems.join("\n")).toMatch(/runs no model/);
    expect(parseRegistryYaml(entry(good).replace("tools: [tool.run_sandboxed]", "tools: [memory.retrieve]")).problems.join("\n")).toMatch(/tool.run_sandboxed/);
    expect(parseRegistryYaml(entry("")).problems.join("\n")).toMatch(/needs a tool block/);
  });

  it("only a tool skill has a tool block", () => {
    expect(parseRegistryYaml(entry(good).replace("kind: tool", "kind: executable")).problems.join("\n")).toMatch(/only a tool skill has a tool block/);
  });

  it("registers price-evidence (step 4) and sends Leila's niche_scout gap to it instead of a new tool", () => {
    expect(SKILL_REGISTRY.skills.filter((s) => s.kind === "tool").map((s) => [s.id, s.status])).toEqual([["price-evidence", "approved"]]);
    const out = detectGaps({ agentId: LEILA, workKindId: WORK, assigned: ["price-evidence"], grants, now: NOW, failures: [fail("b7f02c0e", ERR.niche), fail("ad78731b", ERR.niche)] });
    expect(out.map((g) => g.kind)).toEqual(["use_existing_tool"]);
  });

  it("is never authorized as a skill run: it runs only inside a crew job, in the tool sandbox", () => {
    const r = parseRegistryYaml(entry(good).replace("status: draft", "status: approved"));
    const registry: SkillRegistry = { departments: r.departments, skills: r.skills, packages: new Map(), problems: [] };
    const a = authorizeSkill({ agentId: LEILA, skillId: "price-evidence", assigned: ["price-evidence"], grants: { [LEILA]: ["tool.run_sandboxed"] }, registry });
    expect(a.ok ? "" : a.rule).toBe("not_executable");
  });
});
