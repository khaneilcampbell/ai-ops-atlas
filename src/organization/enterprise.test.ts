import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BENJAIRE_OBJECTIVES } from "../business/objectives";
import { catalog } from "../catalog";
import { isAiAgent } from "../catalog/roles";
import { AGENT_GRANTS, CAPABILITIES } from "../intelligence/capabilities";
import { ORCHESTRATION_AGENT_IDS } from "../missions/agentContracts";
import { DEPARTMENT_IDS } from "../missions/types";
import { PROGRAMS } from "../strategy/programs";
import { allProfiles, assignmentReadiness, MAX_BRIEF_CHARS, membersOf, professionalBrief, professionalProfile, QUESTIONS, type Assignment } from "./brief";
import { COMPANY, COMPANY_OBJECTIVES } from "./company";
import { FOUNDER_OFFICE, FUNCTIONS, FUNCTION_IDS } from "./functions";
import { CRITERIA, gradeOf, type Assessment } from "./grades";
import { PROFESSIONS } from "./professions";
import { STAFF } from "./staff";

const live = catalog.agents.filter((a) => a.status !== "retired");
const ids = new Set(live.map((a) => a.id));
const workforce = live.filter((a) => isAiAgent(a) || ORCHESTRATION_AGENT_IDS.includes(a.id)).map((a) => a.id);

describe("strategy registry (company.ts)", () => {
  it("names Benjaire LLC and its founder, with a proposed mission until Khaneil adopts it", () => {
    expect(COMPANY.name).toBe("Benjaire LLC");
    expect(COMPANY.founder.role).toBe("Founder and CEO");
    expect(COMPANY.mission.status).toBe("proposed");
  });

  it("has eight objectives with unique ids, each initiative a real Benjaire objective or program", () => {
    expect(COMPANY_OBJECTIVES).toHaveLength(8);
    expect(new Set(COMPANY_OBJECTIVES.map((o) => o.id)).size).toBe(8);
    const known = new Set([...BENJAIRE_OBJECTIVES.map((o) => o.id), ...PROGRAMS.map((p) => p.id)]);
    for (const o of COMPANY_OBJECTIVES) for (const i of o.initiatives) expect(known.has(i), `${o.id} -> ${i}`).toBe(true);
  });

  it("keeps personal programs (Ascend) and Compass goal codes out of company objectives", () => {
    const all = COMPANY_OBJECTIVES.flatMap((o) => o.initiatives);
    expect(all).not.toContain("ascend");
    expect(all.filter((i) => /^LS/.test(i))).toEqual([]);
  });
});

describe("corporate functions (functions.ts)", () => {
  it("are the seven functions of the directive", () => {
    expect(FUNCTIONS.map((f) => f.id)).toEqual([...FUNCTION_IDS]);
  });

  it.each(FUNCTIONS.map((f) => [f.id, f] as const))("%s has a full charter that points at real things", (_id, f) => {
    expect(f.charter.length).toBeGreaterThan(20);
    for (const k of ["responsibilities", "objectives", "kpis", "dependsOn", "resources", "escalation", "departments"] as const) expect(f[k].length, k).toBeGreaterThan(0);
    expect(f.authority.decides.length + f.authority.recommends.length).toBeGreaterThan(0);
    expect(f.authority.founderApproves.length).toBeGreaterThan(0);
    for (const o of f.objectives) expect(COMPANY_OBJECTIVES.some((x) => x.id === o), o).toBe(true);
    for (const d of f.departments) expect(DEPARTMENT_IDS).toContain(d);
    for (const d of f.dependsOn) expect(FUNCTION_IDS).toContain(d);
    for (const r of f.resources) expect(CAPABILITIES.some((c) => c.id === r), r).toBe(true);
    expect(ids.has(f.lead), f.lead).toBe(true);
    // The lead works in the function, or leads it "acting" from another one (no new agent).
    const lead = STAFF[f.lead];
    expect(lead.scope === f.id || (f.acting && lead.alsoServes?.includes(f.id))).toBe(true);
  });

  it("every company objective is owned by at least one function", () => {
    for (const o of COMPANY_OBJECTIVES) expect(FUNCTIONS.some((f) => f.objectives.includes(o.id)), o.id).toBe(true);
  });

  it("every function except the acting one has its own members", () => {
    for (const f of FUNCTIONS.filter((x) => !x.acting)) expect(membersOf(f.id).length, f.id).toBeGreaterThan(0);
  });
});

describe("professional profiles (staff.ts + professions.ts)", () => {
  it("every AI agent and orchestration agent has a profile; none is invented", () => {
    expect(workforce.filter((id) => !STAFF[id])).toEqual([]);
    expect(Object.keys(STAFF).filter((id) => !ids.has(id))).toEqual([]);
  });

  it("names only professions that exist, and every profession is held by someone", () => {
    const known = new Set(PROFESSIONS.map((p) => p.id));
    for (const [id, r] of Object.entries(STAFF)) for (const p of r.professions) expect(known.has(p), `${id}: ${p}`).toBe(true);
    const held = new Set(Object.values(STAFF).flatMap((r) => r.professions));
    expect(PROFESSIONS.filter((p) => !held.has(p.id)).map((p) => p.id)).toEqual([]);
  });

  it.each(PROFESSIONS.map((p) => [p.id, p] as const))("%s carries knowledge, a method and judgment checks", (_id, p) => {
    expect(p.knowledge.length).toBeGreaterThanOrEqual(3);
    expect(p.method.length).toBeGreaterThanOrEqual(3);
    expect(p.judgment.length).toBeGreaterThanOrEqual(1);
    for (const s of p.sources) {
      expect(s.url).toMatch(/^https:\/\//);
      expect(s.status).toBe("candidate"); // nothing is treated as reviewed knowledge until someone reviews it
    }
  });

  it("the profiles in the directive's examples know what their profession entails", () => {
    const words = (id: string) => professionalProfile(id)!.professions.flatMap((p) => [...p.knowledge, ...p.standards]).join(" ").toLowerCase();
    for (const w of ["unit economics", "cash flow", "break-even", "margin"]) expect(words("benjaire-ops-monitor")).toContain(w);
    for (const w of ["segmentation", "positioning", "acquisition cost", "conversion"]) expect(words("market-research")).toContain(w);
    for (const w of ["system design", "testing", "security"]) expect(words("atlas-engineer")).toContain(w);
    for (const w of ["strategic planning", "resource allocation", "dependencies"]) expect(words("agent-operations-lead")).toContain(w);
  });

  it("a profile's tools are exactly its grants: a profile never adds a permission", () => {
    for (const p of allProfiles()) expect(p.tools.map((t) => t.id)).toEqual([...(AGENT_GRANTS[p.agentId] ?? [])]);
  });

  it("founder office agents receive no company objective, and company agents no personal scope", () => {
    for (const [id, r] of Object.entries(STAFF)) {
      const p = professionalProfile(id)!;
      if (r.scope === FOUNDER_OFFICE) expect(p.objectives, id).toEqual([]);
      else expect(p.objectives.length, id).toBeGreaterThan(0);
    }
    expect(professionalBrief(assignment({ agentId: "career-studio-lead" }))).toMatch(/founder office \(private scope\)/);
    expect(professionalBrief(assignment({ agentId: "career-studio-lead" }))).not.toMatch(/OBJ-0/);
  });

  it("every brief fits the size budget and names the reporting line", () => {
    for (const p of allProfiles()) {
      const b = professionalBrief(assignment({ agentId: p.agentId }))!;
      expect(b.length, p.agentId).toBeLessThanOrEqual(MAX_BRIEF_CHARS);
      expect(b).toMatch(/You report to /);
    }
    expect(professionalBrief(assignment({ agentId: "benjaire-ops-monitor" }))).toMatch(/Andre Thompson, Business Performance Analyst at Benjaire LLC, Business Operations\. You report to Sofia Mendes/);
  });
});

function assignment(over: Partial<Assignment> = {}): Assignment {
  return {
    agentId: "benjaire-ops-monitor",
    objective: "Benjaire Path to First Revenue: evaluate digital-first products under a $50 ceiling.",
    title: "Unit economics",
    work: "business.profitability",
    deliverables: ["unit-economics"],
    acceptance: ["Every figure has a source or is labeled an assumption"],
    allowedTools: ["model.advanced", "handoff.report"],
    maxCostUsd: 0.5,
    ...over,
  };
}

describe("assignment readiness: the eight questions before execution", () => {
  it("answers all eight for a well-defined assignment", () => {
    const r = assignmentReadiness(assignment());
    expect(r.ready).toBe(true);
    expect(r.answers.map((a) => a.question)).toEqual([...QUESTIONS]);
    expect(r.answers.every((a) => a.answer)).toBe(true);
    expect(r.answers[1].answer).toMatch(/OBJ-01/);
  });

  it("sends an assignment back when success can't be verified, the outcome is missing, or no tool is granted", () => {
    expect(assignmentReadiness(assignment({ acceptance: [] })).missing.join(" ")).toMatch(/no acceptance criteria/);
    expect(assignmentReadiness(assignment({ objective: "  " })).missing.join(" ")).toMatch(/no stated business outcome/);
    expect(assignmentReadiness(assignment({ allowedTools: [] })).missing.join(" ")).toMatch(/granted no tool/);
    const stranger = assignmentReadiness(assignment({ agentId: "nobody" }));
    expect(stranger.ready).toBe(false);
    expect(stranger.missing.join(" ")).toMatch(/no professional profile/);
  });
});

describe("professional grades (grades.ts)", () => {
  const all = (score: Assessment["score"], over: Partial<Assessment> = {}): Assessment[] =>
    CRITERIA.map((criterion, i) => ({ agentId: "benjaire-ops-monitor", criterion, score, grader: "owner", basis: "work", evidence: `run-${i}`, at: "2026-12-16T00:00:00Z", ...over }));
  const analyst = { leadsFunction: false, executive: false };

  it("is Not assessed without evidence, never a default P1", () => {
    const g = gradeOf("benjaire-ops-monitor", [], analyst);
    expect(g.grade).toBeNull();
  });

  it("ignores self-grading, missing evidence, and exam scenarios for work-only criteria", () => {
    expect(gradeOf("benjaire-ops-monitor", all(3, { grader: "benjaire-ops-monitor" }), analyst).grade).toBeNull();
    expect(gradeOf("benjaire-ops-monitor", all(3, { evidence: "" }), analyst).grade).toBeNull();
    const g = gradeOf("benjaire-ops-monitor", all(3, { basis: "scenario" }), analyst);
    expect(g.grade).toBeNull();
    if (g.grade === null) expect(g.missing).toEqual(["execution_reliability", "collaboration", "business_impact"]);
  });

  it("grades by the weakest criterion and caps by role", () => {
    expect(gradeOf("benjaire-ops-monitor", all(2), analyst).grade).toBe("P2");
    const weak = all(3);
    weak[0] = { ...weak[0], score: 1 };
    expect(gradeOf("benjaire-ops-monitor", weak, analyst).grade).toBe("P1");
    expect(gradeOf("benjaire-ops-monitor", all(4), analyst)).toMatchObject({ grade: "P3", capped: expect.stringMatching(/function lead/) });
    expect(gradeOf("benjaire-ops-monitor", all(4), { leadsFunction: true, executive: false }).grade).toBe("P4");
    expect(gradeOf("benjaire-ops-monitor", all(4), { leadsFunction: true, executive: true }).grade).toBe("P5");
  });

  it("can't touch permissions or autonomy: grades.ts imports neither", () => {
    const src = readFileSync(new URL("./grades.ts", import.meta.url), "utf8");
    expect(src).not.toMatch(/^import .*(capabilities|autonomy|executive)/m);
    expect(src).not.toMatch(/^import /m);
  });
});
