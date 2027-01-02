import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { authorizeSkill } from "./authorize";
import { assignments, domainCoverage, section, skillCard } from "./card";
import { parseRegistryYaml } from "./parse";
import { SKILL_REGISTRY, buildRegistry, skillById, standardTwoProblems } from "./registry";
import { CURRENT_STANDARD, SKILL_DOMAINS } from "./types";

// ATLAS-KNOW-001 skill standard: 12 domains, executable vs reference, safety restrictions, review dates,
// and the standard skill card every reader (Yusuf, the vault, the app) gets.

const root = join(__dirname, "../..");
const realYaml = readFileSync(join(root, "catalog/skills/skills.yaml"), "utf8");
const approved = SKILL_REGISTRY.skills.filter((s) => s.status === "approved");

describe("skill standard (KNOW-001)", () => {
  it("puts every skill, planned too, in one of the 12 domains, and every domain has at least one skill", () => {
    expect(SKILL_DOMAINS).toHaveLength(12);
    for (const s of SKILL_REGISTRY.skills) expect(SKILL_DOMAINS, s.id).toContain(s.domain);
    for (const c of domainCoverage(catalog.agents)) expect(c.approved + c.planned, c.domain).toBeGreaterThan(0);
  });

  it("gives every approved skill a review date and schedule", () => {
    for (const s of approved) {
      expect(s.review, s.id).toBeDefined();
      expect(s.review!.everyDays, s.id).toBeLessThanOrEqual(365);
    }
  });

  it("moves every approved skill to standard 2 except deep-research, which waits for its n8n Skill Runner draft to be updated", () => {
    expect(approved.filter((s) => s.standard !== CURRENT_STANDARD).map((s) => s.id)).toEqual(["deep-research"]);
    expect(skillCard(skillById("deep-research")!, catalog.agents).gaps.join(" ")).toMatch(/standard 1/);
  });

  it("refuses a domain outside the 12 and an unknown kind", () => {
    const bad = parseRegistryYaml("skills:\n  - { id: x-skill, name: X, category: knowledge, domain: astrology, kind: magic, status: planned, objectives: [frontier] }\n");
    expect(bad.problems.join("\n")).toMatch(/domain must be one of/);
    expect(bad.problems.join("\n")).toMatch(/kind must be executable, reference or tool/);
  });

  it("requires standard 2 packages to carry Safety restrictions, in place, with at least two bullets", () => {
    const ok = { headings: ["Purpose", "Failure handling", "Safety restrictions", "Evaluation"], body: "## Safety restrictions\n- one\n- two\n\n## Evaluation\n" };
    expect(standardTwoProblems("s", ok)).toEqual([]);
    expect(standardTwoProblems("s", { headings: ["Purpose", "Failure handling", "Evaluation"], body: "" })[0]).toMatch(/needs a "## Safety restrictions"/);
    expect(standardTwoProblems("s", { ...ok, headings: ["Purpose", "Safety restrictions", "Failure handling", "Evaluation"] })[0]).toMatch(/goes after Failure handling/);
    expect(standardTwoProblems("s", { ...ok, body: "## Safety restrictions\n- only one\n\n## Evaluation\n" })[0]).toMatch(/at least two/);
    // Removing the section from a real standard-2 skill makes the registry report it.
    const md = readFileSync(join(root, "skills/report-generation/SKILL.md"), "utf8").replace(/## Safety restrictions[\s\S]*?(?=## Evaluation)/, "");
    expect(buildRegistry(realYaml, { "report-generation": md }).problems.join("\n")).toMatch(/report-generation: standard 2 needs/);
  });
});

describe("reference knowledge is never an executable skill", () => {
  const yaml = (extra: string) => `departments:\n  knowledge: { name: Knowledge, objective: frontier }\nskills:\n  - id: iso-risk-reference\n    name: ISO 31000 risk guidance\n    category: knowledge\n    domain: business-strategy\n    kind: reference\n    status: approved\n    objectives: [frontier]\n    review: { last: "2026-12-30", every_days: 180 }\n${extra}`;
  const reg = buildRegistry(yaml("    reference: academy/operational-risk-management/COMPETENCY.md\n"), {});

  it("parses with a repository file and no tools, and authorization refuses to run it", () => {
    expect(reg.problems).toEqual([]);
    const r = authorizeSkill({ agentId: "a", skillId: "iso-risk-reference", assigned: ["iso-risk-reference"], grants: { a: [] }, registry: reg });
    expect(r.ok ? "" : r.rule).toBe("not_executable");
  });

  it("rejects a reference with tools, a URL instead of a file, or a SKILL.md", () => {
    expect(buildRegistry(yaml("    reference: academy/x.md\n    tools: [memory.retrieve]\n"), {}).problems.join("\n")).toMatch(/no tools, providers/);
    expect(buildRegistry(yaml("    reference: https://example.com/doc\n"), {}).problems.join("\n")).toMatch(/names a repository file/);
    expect(buildRegistry(yaml("    reference: ../secrets.md\n"), {}).problems.join("\n")).toMatch(/names a repository file/);
    const md = "---\nname: iso-risk-reference\ndescription: d\n---\n## Purpose\n## Inputs\n## Method\n## Quality requirements\n## Deliverable\n## Failure handling\n## Evaluation\n";
    expect(buildRegistry(yaml("    reference: academy/x.md\n"), { "iso-risk-reference": md }).problems.join("\n")).toMatch(/has no SKILL.md/);
  });

  it("every reference in the real registry points at a file that exists", () => {
    for (const s of SKILL_REGISTRY.skills.filter((x) => x.kind === "reference" && x.reference)) expect(existsSync(join(root, s.reference!)), s.id).toBe(true);
  });
});

describe("standard skill card", () => {
  it("assembles every field the brief asks for from the registry, the SKILL.md and the catalog", () => {
    const c = skillCard(skillById("report-generation")!, catalog.agents, SKILL_REGISTRY, "2026-12-31");
    expect(c).toMatchObject({ id: "report-generation", domain: "documents-presentations", domainName: "Document and presentation generation", kind: "executable", status: "approved", version: "1.1.0", standard: 2, lastReview: "2026-12-30", reviewDue: "2027-03-30" });
    for (const k of ["purpose", "inputs", "instructions", "outputs", "validation", "safety"] as const) expect(c[k].length, k).toBeGreaterThan(10);
    expect(c.safety).toMatch(/Never publish/);
    expect(c.tools.every((t) => t.label && t.label !== t.id)).toBe(true);
    expect(c.agents).toEqual(assignments(catalog.agents).get("report-generation") ?? []);
  });

  it("lists applicable agents from the catalog only, never retired ones, and flags an overdue review", () => {
    const agents = [
      { id: "a", status: "active", registry: { skills: { foundational: ["report-generation"], departmental: [], specialized: [] } } },
      { id: "z", status: "retired", registry: { skills: { foundational: ["report-generation"], departmental: [], specialized: [] } } },
    ] as unknown as typeof catalog.agents;
    const c = skillCard(skillById("report-generation")!, agents, SKILL_REGISTRY, "2027-04-01");
    expect(c.agents).toEqual(["a"]);
    expect(c.gaps.join(" ")).toMatch(/Review overdue since 2027-03-30/);
  });

  it("marks planned skills as not runnable and reads sections by exact heading", () => {
    expect(skillCard({ ...skillById("mission-orchestration")!, status: "planned" }, catalog.agents).gaps[0]).toMatch(/never runnable/);
    expect(section("## A\none\n## AB\ntwo\n", "A")).toBe("one");
  });
});
