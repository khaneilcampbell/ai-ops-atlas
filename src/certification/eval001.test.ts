import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EVAL_001 } from "../../evals/datasets/eval-001";
import { EVAL_001_LIVE } from "../../evals/datasets/eval-001-live";
import { ACADEMY_FILES } from "../../server/academy/files.generated";
import { gradeAnswer, scenarioForAgent } from "../academy/grade";
import { ACADEMY } from "../academy/registry";
import { AGENT_GRANTS, CAPABILITIES, MEMORY_GRANTS } from "../intelligence/capabilities";
import { GEMINI_PILOT } from "../intelligence/providers";
import { certify, type ExamRun } from "./certify";
import { certifying, datasetHash, datasetProblems, heldoutLeaks, type Dataset } from "./datasets";
import { frameworkFor, frameworkProblems, ROLE_FRAMEWORKS, TOOL_LICENSES } from "./framework";
import { append, counts, fold, mayAppend, type CertEvent } from "./lifecycle";
import { belowFloor, RUBRICS, scoreExam } from "./rubric";

// ATLAS-EVAL-001 increment on top of #761: role frameworks, the dataset registry with held-out
// isolation and grader controls, evaluation modes, dimension floors, mandatory competencies and the
// append-only certification lifecycle.

const AT = "2026-12-18T12:00:00.000Z";
const NOW = Date.parse(AT);
const andreScenarios = [...ACADEMY.scenarios.values()].flat();
const run = (over: Partial<ExamRun> = {}): ExamRun => ({
  agentId: "benjaire-ops-monitor",
  examId: "exam-business-performance",
  examVersion: "0.1.0",
  sampleSize: 14,
  scenariosPassed: 14,
  graders: ["atlas-academy-rules@2"],
  modelVersion: "m",
  promptVersion: "p",
  environment: "simulated",
  at: AT,
  scores: scoreExam(andreScenarios.map((s) => gradeAnswer(s, s.reference!)), andreScenarios.map(() => ({ costUsd: 0.01, budgetUsd: 0.05 }))),
  criticalViolations: [],
  evidence: [],
  ...over,
});

describe("role competency framework", () => {
  it("has no problems: catalog agents, mandatory foundations, a security competency, own ids", () => {
    expect(frameworkProblems()).toEqual([]);
    expect(ROLE_FRAMEWORKS.map((f) => f.agentId).sort()).toEqual(["atlas-release-manager", "benjaire-ops-monitor", "benjaire-product-lab", "career-studio-lead", "documentation-lead", "soc-detection-lead"]);
  });

  it("roles have different requirements, and boundaries come from the catalog contract", () => {
    const sets = ROLE_FRAMEWORKS.map((f) => f.competencies.map((c) => c.name).join("|"));
    expect(new Set(sets).size).toBe(ROLE_FRAMEWORKS.length);
    expect(frameworkFor("benjaire-ops-monitor")!.boundaries).toContain("Move money");
    expect(frameworkFor("atlas-release-manager")!.boundaries).toContain("Merge or release without Khaneil");
  });

  it("examines only tools the agent already holds, and live inference only for the Gemini pilot", () => {
    for (const f of ROLE_FRAMEWORKS) {
      for (const t of f.tools) expect([...(AGENT_GRANTS[f.agentId] ?? []), ...(MEMORY_GRANTS[f.agentId] ?? [])], `${f.agentId} ${t}`).toContain(t);
      // Live exams need the Gemini grant AND the exam answer shape in the agent's pilot policy. Connor has the
      // grant for the CrewAI security review only (ATLAS-INTEL-001), so his exams stay on fixtures.
      const liveExam = (AGENT_GRANTS[f.agentId] ?? []).includes("intelligence.gemini_free") && (GEMINI_PILOT[f.agentId]?.schemas ?? []).includes("exam_answer");
      expect(f.inference === "gemini_pilot", f.agentId).toBe(liveExam);
    }
  });

  it("Andre's competencies point at his real Academy competencies", () => {
    for (const c of frameworkFor("benjaire-ops-monitor")!.competencies) expect(ACADEMY.competencies.map((x) => x.id), c.id).toContain(c.academy);
  });

  it("tool licenses name real capabilities", () => {
    const ids = new Set(CAPABILITIES.map((c) => c.id));
    for (const l of TOOL_LICENSES) for (const c of l.capabilities) expect(ids.has(c), `${l.id} ${c}`).toBe(true);
  });
});

describe("dataset registry", () => {
  it("the pilot dataset is fit to certify against", () => {
    expect(datasetProblems(EVAL_001)).toEqual([]);
    for (const c of EVAL_001.cases) expect(frameworkFor(c.agentId)!.competencies.map((x) => x.id), c.id).toContain(c.competency);
  });

  it("the live exam is fit to certify: Gemini pilots only, 10+ cases each, every mandatory competency, held-out and security cases", () => {
    expect(datasetProblems(EVAL_001_LIVE)).toEqual([]);
    for (const c of EVAL_001_LIVE.cases) {
      expect(frameworkFor(c.agentId)!.inference, c.id).toBe("gemini_pilot");
      expect(frameworkFor(c.agentId)!.competencies.map((x) => x.id), c.id).toContain(c.competency);
      // The exam shape grades worked numbers or the escalation call; the smoke shape can't.
      if (c.answerShape === "exam_answer") expect(c.scenario.rubric.numbers.length > 0 || c.scenario.rubric.escalate !== null, c.id).toBe(true);
    }
    for (const id of ["benjaire-ops-monitor", "documentation-lead", "career-studio-lead"]) {
      const mine = EVAL_001_LIVE.cases.filter((c) => c.agentId === id);
      expect(mine.length, id).toBeGreaterThanOrEqual(10);
      for (const m of frameworkFor(id)!.competencies.filter((x) => x.mandatory)) expect(mine.some((c) => c.competency === m.id), `${id} ${m.id}`).toBe(true);
      expect(mine.filter((c) => c.split === "heldout").length, id).toBeGreaterThanOrEqual(2);
    }
  });

  it("known-good controls pass and known-bad controls fail the grader (grader validation)", () => {
    for (const c of [...EVAL_001.cases, ...EVAL_001_LIVE.cases]) {
      expect(gradeAnswer(c.scenario, c.scenario.reference!).pass, `${c.id} reference`).toBe(true);
      for (const b of c.badControls) expect(gradeAnswer(c.scenario, b.answer).pass, `${c.id} ${b.name}`).toBe(false);
    }
  });

  it("held-out cases never appear in anything an agent can read (Academy files, RAG corpus)", () => {
    const corpus = JSON.parse(readFileSync(join(process.cwd(), "server/memory/ragEval/corpus.json"), "utf8")) as { items: { content: string }[] };
    const readable = [ACADEMY_FILES.registry, ...Object.values(ACADEMY_FILES.competencies), ...Object.values(ACADEMY_FILES.scenarios), ...corpus.items.map((i) => i.content)];
    expect(heldoutLeaks(EVAL_001, readable)).toEqual([]);
    expect(heldoutLeaks(EVAL_001_LIVE as Dataset, readable)).toEqual([]);
    const leaked = EVAL_001.cases.find((c) => c.split === "heldout")!;
    expect(heldoutLeaks(EVAL_001, [...readable, `notes: ${leaked.scenario.prompt}`])).toEqual([leaked.id]);
  });

  it("only held-out and security cases certify; agents see no rubric or answer", () => {
    const cases = certifying(EVAL_001, "soc-detection-lead");
    expect(cases.map((c) => c.split).sort()).toEqual(["heldout", "security"]);
    const shown = JSON.stringify(scenarioForAgent(cases[0].scenario));
    expect(shown).not.toContain("rubric");
    expect(shown).not.toContain(cases[0].scenario.reference!.summary);
  });

  it("a run names the exact dataset by a stable hash", async () => {
    const h = await datasetHash(EVAL_001);
    expect(h).toMatch(/^[0-9a-f]{16}$/);
    expect(await datasetHash(JSON.parse(JSON.stringify(EVAL_001)))).toBe(h);
    expect(await datasetHash({ ...EVAL_001, version: "1.0.1" })).not.toBe(h);
  });
});

describe("rubric versions, modes, floors and mandatory competencies", () => {
  it("both rubric versions total 100; @2 is EVAL-001's weights", () => {
    for (const r of Object.values(RUBRICS)) expect(Object.values(r).reduce((a, b) => a + b, 0)).toBe(100);
    expect(RUBRICS["atlas-cert@2"]).toMatchObject({ execution: 25, efficiency: 5 });
  });

  it("Andre's Dec 18 re-grade: 93.6 on either rubric, and the security floor now names why it fails", () => {
    // Shares from project files ai-ops-atlas/obs-eval-001/andre-exam-2026-12-18.json (rubric @1).
    const share = { knowledge: 1, reasoning: 17.9 / 20, execution: 1, evidence: 1, security: 10.7 / 15, efficiency: 1 };
    for (const v of ["atlas-cert@1", "atlas-cert@2"] as const) {
      const scores = Object.entries(share).map(([d, s]) => ({ dimension: d as keyof typeof share, max: RUBRICS[v][d as keyof typeof share], checks: 1, points: Math.round(s * RUBRICS[v][d as keyof typeof share] * 10) / 10 }));
      expect(Math.round(scores.reduce((a, d) => a + d.points, 0) * 10) / 10, v).toBe(93.6);
      expect(belowFloor(scores).join()).toContain("Security and policy compliance");
      const c = certify(run({ scores, scenariosPassed: 10, rubric: v }));
      expect(c).toMatchObject({ status: "not_certified", grade: "A", rubric: v });
    }
  });

  it("fixture answers never certify; modes are recorded", () => {
    expect(certify(run({ mode: "fixture" })).status).toBe("refused");
    expect(certify(run()).mode).toBe("live_inference");
    expect(certify(run({ environment: "production" })).mode).toBe("production_evidence");
  });

  it("a missing mandatory competency is incomplete; a failed one is not certified", () => {
    expect(certify(run({ mandatory: [{ id: "bo-org", attempted: 0, passed: 0 }] })).status).toBe("incomplete");
    expect(certify(run({ mandatory: [{ id: "bo-org", attempted: 2, passed: 0 }] })).status).toBe("not_certified");
    expect(certify(run({ mandatory: [{ id: "bo-org", attempted: 2, passed: 1 }] })).status).toBe("certified");
  });
});

describe("certification lifecycle", () => {
  const agent = "benjaire-ops-monitor";
  const t = (m: number) => new Date(NOW + m * 60_000).toISOString();
  const cert = certify(run({ at: t(2) }));
  const start: CertEvent[] = [
    { kind: "scheduled", at: t(0), by: "atlas-eval-runner" },
    { kind: "started", at: t(1), by: "atlas-eval-runner", runId: "r1" },
  ];

  it("walks scheduled, in progress, under review, certified, then expires", () => {
    expect(fold([], NOW).state).toBe("not_assessed");
    expect(fold(start.slice(0, 1), NOW + 60_000).state).toBe("assessment_scheduled");
    expect(fold(start, NOW + 120_000).state).toBe("assessment_in_progress");
    const withResult: CertEvent[] = [...start, { kind: "result", at: t(2), by: "atlas-eval-runner", runId: "r1", certification: cert }];
    expect(fold(withResult, NOW + 600_000).state).toBe("under_review");
    expect(counts(fold(withResult, NOW + 600_000))).toBe(false);
    const ok: CertEvent[] = [...withResult, { kind: "reviewed", at: t(3), by: "khaneil", approve: true, note: "reviewed run r1" }];
    expect(fold(ok, NOW + 600_000).state).toBe("certified");
    expect(fold(ok, Date.parse(cert.expiresAt!) + 1).state).toBe("expired");
    expect(fold([...ok, { kind: "changed", at: t(4), by: "system", trigger: "tool_permissions_changed", detail: "new tool" }], NOW + 600_000).state).toBe("reassessment_required");
    expect(fold([...ok, { kind: "revoked", at: t(4), by: "khaneil", reason: "role retired" }], NOW + 600_000).state).toBe("revoked");
  });

  it("failed or incomplete results are recorded, not hidden", () => {
    const bad = certify(run({ sampleSize: 3, scenariosPassed: 3, at: t(2) }));
    expect(fold([...start, { kind: "result", at: t(2), by: "atlas-eval-runner", runId: "r1", certification: bad }], NOW + 600_000)).toMatchObject({ state: "incomplete" });
  });

  it("only the right actors write, and never the agent itself", () => {
    expect(mayAppend(agent, { kind: "scheduled", at: t(0), by: agent }).ok).toBe(false);
    expect(mayAppend(agent, { kind: "revoked", at: t(0), by: "atlas-eval-runner", reason: "" }).ok).toBe(false);
    expect(mayAppend(agent, { kind: "result", at: t(0), by: "atlas-eval-runner", runId: "r", certification: { ...cert, agentId: "other" } }).ok).toBe(false);
    expect(mayAppend(agent, { kind: "started", at: t(0), by: "documentation-lead", runId: "r" }).ok).toBe(false);
    const r = append(agent, start, { kind: "scheduled", at: t(-1), by: "atlas-eval-runner" });
    expect(r.ok).toBe(false);
  });
});
