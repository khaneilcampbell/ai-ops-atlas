import { describe, expect, it } from "vitest";
import { ACADEMY, scenariosOf } from "../academy/registry";
import type { AssessmentEvidence } from "../academy/maturity";
import { assessmentsFromAcademy, SCENARIO_CRITERIA } from "./academyGrades";
import { fetchGradeEvidence } from "./academyClient";
import { gradeOf } from "./grades";

const comp = ACADEMY.competencies[0]!;
const scen = scenariosOf(comp.id)[0]!;
const ev = (o: Partial<AssessmentEvidence> = {}): AssessmentEvidence => ({ scenarioId: scen.id, competencyId: comp.id, competencyVersion: comp.version, agentId: "benjaire-ops-monitor", grader: "rules", score: 90, pass: true, at: "2026-12-17T00:00:00Z", mode: "baseline", ...o });

describe("Academy evidence to grade assessments", () => {
  it("credits a passed, independently graded scenario at its level on the scenario criteria only", () => {
    const a = assessmentsFromAcademy([ev()]);
    expect(a.map((x) => x.criterion)).toEqual([...SCENARIO_CRITERIA]);
    expect(a.every((x) => x.score === scen.level && x.basis === "scenario" && x.evidence === `academy:${scen.id}@${comp.version}`)).toBe(true);
  });
  it("credits nothing for a failed or rejected scenario, a self-graded one, or an unknown scenario", () => {
    expect(assessmentsFromAcademy([ev({ pass: false }), ev({ grader: "benjaire-ops-monitor" }), ev({ scenarioId: "gone" })])).toEqual([]);
  });
  it("never grades an agent from scenarios alone: work-only and other criteria stay missing", () => {
    const g = gradeOf("benjaire-ops-monitor", assessmentsFromAcademy([ev()]), { leadsFunction: false, executive: false });
    expect(g.grade).toBeNull();
  });
});

describe("Grade evidence client", () => {
  const ok = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
  it("is off outside the hosted page", async () => {
    expect((await fetchGradeEvidence(fetch, () => false)).state).toBe("off");
  });
  it("is off while migration 0019 isn't applied (503)", async () => {
    const r = await fetchGradeEvidence((() => ok({ message: "Academy tables missing" }, 503)) as typeof fetch, () => true);
    expect(r).toEqual({ state: "off", message: "Academy tables missing" });
  });
  it("reads every enrolled agent and maps their evidence", async () => {
    const seen: string[] = [];
    const r = await fetchGradeEvidence(((u: string) => (seen.push(u), ok({ assessments: [ev()] }))) as unknown as typeof fetch, () => true);
    expect(seen).toEqual(ACADEMY.enrollments.map((e) => `/api/data/academy/agents/${e.agent}/evidence`));
    expect(r.state === "ready" && r.assessments.length).toBe(SCENARIO_CRITERIA.length * ACADEMY.enrollments.length);
  });
});
