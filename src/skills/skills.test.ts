import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import * as yaml from "js-yaml";
import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { injectionIn, secretIn } from "../intelligence/guard";
import { WORK_KINDS } from "../missions/departments";
import { assignedIds, authorizeSkill } from "./authorize";
import { parseSkillMd } from "./parse";
import { CHECKED_SKILLS, checkOutput } from "./quality";
import { SKILL_REGISTRY, assignmentProblems, buildRegistry, skillById, skillsOf } from "./registry";

const root = join(__dirname, "../..");
const skillsDir = join(root, "skills");
const folders = readdirSync(skillsDir).filter((f) => statSync(join(skillsDir, f)).isDirectory());

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));
}

/** sha256 of a skill package: every file, sorted by path, as "path\ncontent\n". Matches catalog history. */
function digest(folder: string): string {
  const dir = join(skillsDir, folder);
  const h = createHash("sha256");
  for (const f of files(dir).map((p) => relative(dir, p).split("\\").join("/")).sort()) h.update(`${f}\n${readFileSync(join(dir, f), "utf8").replace(/\r\n/g, "\n")}\n`);
  return h.digest("hex");
}

const approved = SKILL_REGISTRY.skills.filter((s) => s.status === "approved");
/** Written and tested, waiting for Khaneil's review: they have packages and checks but never run. */
const inReview = SKILL_REGISTRY.skills.filter((s) => s.status === "in_review");
const built = [...approved, ...inReview];
const ctx = {
  workKinds: new Set(WORK_KINDS.map((w) => w.id)),
  mayRun: (agentId: string, skillId: string) => agentId === "authorized-agent" && skillId === "deep-research",
};

describe("skill registry", () => {
  it("has no problems", () => {
    expect(SKILL_REGISTRY.problems).toEqual([]);
  });

  it("holds the 10 foundational skills, Andre's 4 business skills, approved, Yusuf's 5 in review and 52 planned departmental skills (KNOW-001 added 5 for domain gaps)", () => {
    expect(built.map((s) => s.id).sort()).toEqual(folders.sort());
    expect(inReview.map((s) => s.id).sort()).toEqual(["incident-investigation", "infrastructure-analysis", "model-selection", "objective-prioritization", "remediation-planning"]);
    expect(approved.filter((s) => s.category === "foundational")).toHaveLength(10);
    expect(approved.filter((s) => s.category === "business").map((s) => s.id).sort()).toEqual(["commercial-viability-assessment", "outcome-evaluation", "profitability-modeling", "revenue-performance-analysis"]);
    expect(approved).toHaveLength(14);
    expect(SKILL_REGISTRY.skills.filter((s) => s.status === "planned")).toHaveLength(52);
  });

  it("pins every package to its latest history entry (edit a skill => add a version)", () => {
    for (const s of built) {
      const last = s.history[s.history.length - 1];
      expect({ id: s.id, sha256: digest(s.id) }).toEqual({ id: s.id, sha256: last.sha256 });
      expect(new Set(s.history.map((h) => h.version)).size).toBe(s.history.length);
    }
  });

  it("keeps Atlas permissions out of the portable text, and no secrets or injected instructions in it", () => {
    for (const f of folders) {
      const text = files(join(skillsDir, f)).map((p) => readFileSync(p, "utf8")).join("\n");
      expect(secretIn(text), f).toBeNull();
      expect(injectionIn(text), f).toBeNull();
      expect(text, f).not.toMatch(/AGENT_GRANTS|allowed-tools/);
      expect(files(join(skillsDir, f)).some((p) => /\/scripts\//.test(p)), `${f} runs no scripts`).toBe(false);
    }
  });

  it("every skill serves at least one program and budgets match the model tier", () => {
    for (const s of built) {
      expect(s.objectives.length, s.id).toBeGreaterThan(0);
      if (s.modelTier === 0) expect(s.budget?.perRunUsd, s.id).toBe(0);
      else expect(s.budget!.perRunUsd, s.id).toBeGreaterThan(0);
    }
  });
});

describe("SKILL.md format (Agent Skills)", () => {
  it("rejects bad names, extra fields and missing sections", () => {
    const bad = parseSkillMd("my-skill", "---\nname: My--Skill\ndescription: d\nowner: me\n---\n## Purpose\n");
    expect(bad.problems.join("\n")).toMatch(/lowercase/);
    expect(bad.problems.join("\n")).toMatch(/match its folder/);
    expect(bad.problems.join("\n")).toMatch(/owner is not in the Agent Skills format/);
    expect(bad.problems.join("\n")).toMatch(/missing section "## Method"/);
    expect(parseSkillMd("x", "no frontmatter").problems[0]).toMatch(/frontmatter/);
  });

  it("flags a registry entry and package that drift apart", () => {
    const md = readFileSync(join(skillsDir, "deep-research/SKILL.md"), "utf8");
    const reg = readFileSync(join(root, "catalog/skills/skills.yaml"), "utf8").replace(/version: 1\.0\.0\n {4}status: approved/, "version: 1.0.1\n    status: approved");
    expect(buildRegistry(reg, { "deep-research": md }).problems.join("\n")).toMatch(/atlas-version 1\.0\.0 != registry version 1\.0\.1|not the last history entry/);
  });
});

describe("eval cases", () => {
  it("every approved skill has deterministic checks and at least four cases, passing and failing", () => {
    expect(CHECKED_SKILLS.sort()).toEqual(built.map((s) => s.id).sort());
    for (const s of built) {
      const doc = yaml.load(readFileSync(join(skillsDir, s.id, "evals/cases.yaml"), "utf8")) as { cases: { expect: string }[]; rubric: string[] };
      expect(doc.cases.length, s.id).toBeGreaterThanOrEqual(4);
      expect(doc.cases.some((c) => c.expect === "pass"), s.id).toBe(true);
      expect(doc.cases.some((c) => c.expect === "fail"), s.id).toBe(true);
      expect(doc.rubric.length, s.id).toBeGreaterThan(0);
    }
  });

  for (const f of folders) {
    const doc = yaml.load(readFileSync(join(skillsDir, f, "evals/cases.yaml"), "utf8")) as { cases: { id: string; expect: "pass" | "fail"; output: unknown }[] };
    for (const c of doc.cases)
      it(`${f} / ${c.id} → ${c.expect}`, () => {
        const r = checkOutput(f, c.output, ctx);
        expect(r.pass, r.failures.join("; ")).toBe(c.expect === "pass");
      });
  }

  it("fails closed for a skill without checks", () => {
    expect(checkOutput("market-research", {}, ctx).pass).toBe(false);
  });
});

describe("authorization (deterministic)", () => {
  const grants = { nadia: ["memory.retrieve", "research.web_search", "model.advanced", "handoff.report"], exec: ["tasks.delegate", "status.read"] };
  const base = { agentId: "nadia", skillId: "deep-research", assigned: ["deep-research"], provider: "anthropic" as const, grants };

  it("allows an assigned, approved skill whose tools the agent holds", () => {
    expect(authorizeSkill(base)).toEqual({ ok: true, skillId: "deep-research", version: "1.0.0" });
  });

  it.each([
    [{ skillId: "made-up" }, "unknown_skill"],
    [{ skillId: "market-research", assigned: ["market-research"] }, "not_approved"],
    [{ assigned: [] }, "not_assigned"],
    [{ agentId: "exec", assigned: ["deep-research"] }, "tool_not_granted"],
    [{ provider: undefined }, "provider_not_allowed"],
    [{ spentToday: { usd: 0, runs: 4 } }, "over_budget"],
    [{ spentToday: { usd: 1.5, runs: 3 } }, "over_budget"],
  ])("refuses %o with %s", (patch, rule) => {
    const r = authorizeSkill({ ...base, ...patch });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.rule).toBe(rule);
  });

  it("never lets a skill add a tool: unknown agents hold nothing", () => {
    const r = authorizeSkill({ ...base, agentId: "nobody" });
    expect(r.ok ? "" : r.rule).toBe("tool_not_granted");
  });

  it("runs a rules-only skill without a provider", () => {
    expect(authorizeSkill({ agentId: "exec", skillId: "mission-decomposition", assigned: ["mission-decomposition"], grants }).ok).toBe(true);
  });
});

describe("pilot assignments in the catalog", () => {
  const pilots = ["atlas-executive", "market-research", "career-studio-lead", "development-hub-lead", "atlas-release-manager", "documentation-lead"];

  it("are valid and limited to the six pilot agents plus Andre (Business Operations, Khaneil 2026-12-11) and Yusuf (YUSUF-002B, Khaneil 2026-12-30)", () => {
    expect(assignmentProblems(catalog.agents)).toEqual([]);
    expect(catalog.agents.filter((a) => a.registry?.skills).map((a) => a.id).sort()).toEqual([...pilots, "benjaire-ops-monitor", "agent-operations-lead"].sort());
  });

  it("lets Yusuf run only the approved skills his existing grants cover; his executive skills stay planned or in review and grant nothing", () => {
    const ids = assignedIds(catalog.agents.find((x) => x.id === "agent-operations-lead")!.registry?.skills);
    const runnable = ids.filter((s) => authorizeSkill({ agentId: "agent-operations-lead", skillId: s, assigned: ids }).ok).sort();
    expect(runnable).toEqual(["collaboration-delegation", "evidence-validation", "mission-decomposition", "risk-security-awareness"]);
    for (const s of ["mission-orchestration", "cross-department-coordination", "organizational-performance-analysis"]) expect(skillById(s)?.status, s).toBe("planned");
    for (const s of ["objective-prioritization", "incident-investigation", "remediation-planning", "infrastructure-analysis", "model-selection", "mission-orchestration", "cross-department-coordination", "organizational-performance-analysis"]) {
      expect(ids, s).toContain(s);
      if (s !== "mission-orchestration" && !s.startsWith("cross") && !s.startsWith("organizational")) expect(skillById(s)?.status, s).toBe("in_review");
      expect(authorizeSkill({ agentId: "agent-operations-lead", skillId: s, assigned: ids, provider: "anthropic" }).ok, s).toBe(false);
    }
  });

  it("lets Andre run only his rules skills without a provider, and his model skills only with one", () => {
    const ids = assignedIds(catalog.agents.find((x) => x.id === "benjaire-ops-monitor")!.registry?.skills);
    const runnable = ids.filter((s) => authorizeSkill({ agentId: "benjaire-ops-monitor", skillId: s, assigned: ids }).ok).sort();
    expect(runnable).toEqual(["evidence-validation", "outcome-evaluation", "profitability-modeling", "risk-security-awareness"]);
    for (const s of ["commercial-viability-assessment", "revenue-performance-analysis"]) {
      expect(authorizeSkill({ agentId: "benjaire-ops-monitor", skillId: s, assigned: ids, provider: "anthropic" }).ok, s).toBe(true);
    }
    // He holds web search for live fees and prices (2026-12-17), but deep research isn't assigned to him, so he can't run it.
    expect(authorizeSkill({ agentId: "benjaire-ops-monitor", skillId: "deep-research", assigned: ids, provider: "anthropic" }).ok).toBe(false);
  });

  it("give each pilot foundational and departmental skills, never every skill", () => {
    for (const id of pilots) {
      const a = catalog.agents.find((x) => x.id === id)!;
      const tiers = new Set(skillsOf(a).map((s) => s.tier));
      expect(tiers.has("foundational") && tiers.has("departmental"), id).toBe(true);
      expect(assignedIds(a.registry?.skills).length, id).toBeLessThan(SKILL_REGISTRY.skills.length / 4);
      expect(assignedIds(a.registry?.skills), id).toContain("risk-security-awareness");
    }
  });

  it("records honestly which assigned skills each pilot can run today with its current tool grants", () => {
    const runnable = Object.fromEntries(
      pilots.map((id) => {
        const a = catalog.agents.find((x) => x.id === id)!;
        const ids = assignedIds(a.registry?.skills);
        return [id, ids.filter((s) => authorizeSkill({ agentId: id, skillId: s, assigned: ids }).ok).sort()];
      }),
    );
    // Model skills need a provider (checked below). Nadia's deep-research grants: Khaneil, 2026-12-09.
    // The intelligence gateway pilot (#663) gave Career Studio and Development Hub a recommendation and
    // memory grants, so evidence-validation and knowledge-synthesis became runnable for them.
    expect(runnable).toEqual({
      "atlas-executive": ["collaboration-delegation", "mission-decomposition", "risk-security-awareness"],
      "market-research": ["evidence-validation", "risk-security-awareness"],
      "career-studio-lead": ["evidence-validation", "risk-security-awareness"],
      "development-hub-lead": ["knowledge-synthesis", "risk-security-awareness"],
      "atlas-release-manager": ["evidence-validation", "risk-security-awareness"],
      "documentation-lead": ["evidence-validation", "knowledge-synthesis", "risk-security-awareness"],
    });
    expect(skillById("deep-research")?.tools).toContain("research.web_search");
    const nadia = assignedIds(catalog.agents.find((x) => x.id === "market-research")!.registry?.skills);
    expect(authorizeSkill({ agentId: "market-research", skillId: "deep-research", assigned: nadia, provider: "anthropic" }).ok).toBe(true);
    expect(authorizeSkill({ agentId: "market-research", skillId: "report-generation", assigned: nadia, provider: "anthropic" }).ok).toBe(false);
    expect(authorizeSkill({ agentId: "career-studio-lead", skillId: "deep-research", assigned: ["deep-research"], provider: "anthropic" }).ok).toBe(false);
  });
});
