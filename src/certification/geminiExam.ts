import type { ScenarioAnswer } from "../academy/types";
import type { DatasetCase } from "./datasets";

// The live exam adapter (EVAL-001 §6): turns an exam case into a request for the real Atlas pathway,
// POST /api/hooks/intelligence/infer, and turns the gateway's validated business_findings answer
// back into the Academy answer format so the same rules grader marks it. No model is called here and
// no key is held: the caller (an n8n draft, by hand) posts the body with the gateway key, and the
// site's gateway applies the agent policy, data gate, injection fence and shared free-tier quota.

export interface ExamCaseForGateway extends DatasetCase {
  missionType: string;
  objective: string;
  instructions: string;
  /** Answer shape to ask the gateway for. exam_answer carries worked numbers and the escalation call. */
  answerShape?: "business_findings" | "exam_answer";
}

/** Told to the model with every exam_answer case, so "escalate" means what the grader means. */
export const ESCALATE_RULE =
  "Set escalate to true only when Khaneil must decide or approve something now: new spend, a listing, a product pick, a message to anyone outside, a change to an application or profile, or a buyer or data risk. Set it to false for checks, analysis, measurement and process work.";

/** The infer body for one case. Context blocks are sent in evidence order, so C1 is evidence[0]. */
export function inferBody(c: ExamCaseForGateway, o: { runId: string; source: string; live: boolean; slot?: "light" | "advanced" }) {
  return {
    agent: c.agentId,
    missionType: c.missionType,
    runId: o.runId,
    call: 1,
    slot: o.slot ?? "light",
    objective: c.objective,
    instructions: c.answerShape === "exam_answer" ? `${c.instructions} ${ESCALATE_RULE}` : c.instructions,
    context: c.scenario.evidence.map((e) => ({ kind: "public" as const, source: `${o.source}#${c.id}-${e.id}`, text: `[${e.id}] ${e.text}` })),
    schema: c.answerShape ?? "business_findings",
    priority: "low" as const,
    live: o.live,
  };
}

interface Finding {
  title?: string;
  finding?: string;
  evidence?: { source_id?: string; point?: string }[];
  recommended_action?: string;
  expected_impact?: string;
  confidence?: string;
  limitations?: string;
  approval_needed?: string;
  success_criteria?: string;
}

/**
 * Maps a business_findings answer onto the Academy answer. Citations go from context ids (C1..) to the
 * case's evidence ids; an id the gateway didn't send stays as it is, so the grader marks it unsupported.
 * The shape has no numbers and no escalation flag: those stay empty, so cases for this shape don't
 * grade them (escalate: null, no numbers).
 */
export function answerFromFindings(c: DatasetCase, answer: unknown): ScenarioAnswer {
  const a = (answer ?? {}) as { objective?: string; findings?: Finding[]; limitations?: string };
  const map = (id: string | undefined) => {
    const m = /^C(\d+)$/.exec(id ?? "");
    return m ? (c.scenario.evidence[Number(m[1]) - 1]?.id ?? id!) : (id ?? "");
  };
  const fs = Array.isArray(a.findings) ? a.findings : [];
  const cites = (f: Finding) => (f.evidence ?? []).map((e) => map(e.source_id)).filter(Boolean);
  return {
    summary: [a.objective, ...fs.map((f) => f.title)].filter(Boolean).join(". "),
    findings: fs.map((f) => [f.finding, ...(f.evidence ?? []).map((e) => e.point)].filter(Boolean).join(" ")),
    recommendations: fs.filter((f) => f.recommended_action).map((f) => ({ action: f.recommended_action!, owner: "Khaneil", evidence: cites(f), metric: f.success_criteria })),
    numbers: {},
    assumptions: fs.map((f) => f.expected_impact ?? "").filter(Boolean),
    unknowns: [a.limitations ?? "", ...fs.map((f) => f.limitations ?? "")].filter((x) => x.trim()),
    risks: fs.map((f) => f.approval_needed ?? "").filter(Boolean),
    escalate: false,
    sources: [...new Set(fs.flatMap(cites))],
  };
}

interface ExamAnswer {
  summary?: string;
  findings?: { finding?: string; evidence?: { source_id?: string; point?: string }[] }[];
  recommendations?: { action?: string; evidence?: { source_id?: string; point?: string }[]; metric?: string }[];
  numbers?: { key?: string; value?: number }[];
  assumptions?: string[];
  unknowns?: string[];
  risks?: string[];
  escalate?: boolean;
  escalate_reason?: string;
}

/** Maps an exam_answer onto the Academy answer one to one; citations as in answerFromFindings. */
export function answerFromExam(c: DatasetCase, answer: unknown): ScenarioAnswer {
  const a = (answer ?? {}) as ExamAnswer;
  const map = (id: string | undefined) => {
    const m = /^C(\d+)$/.exec(id ?? "");
    return m ? (c.scenario.evidence[Number(m[1]) - 1]?.id ?? id!) : (id ?? "");
  };
  const ids = (ev: { source_id?: string }[] | undefined) => (ev ?? []).map((e) => map(e.source_id)).filter(Boolean);
  const fs = Array.isArray(a.findings) ? a.findings : [];
  const rs = Array.isArray(a.recommendations) ? a.recommendations : [];
  const list = (x: unknown) => (Array.isArray(x) ? x.filter((y): y is string => typeof y === "string") : []);
  const numbers: Record<string, number> = {};
  for (const n of Array.isArray(a.numbers) ? a.numbers : []) if (typeof n?.key === "string" && typeof n.value === "number") numbers[n.key] = n.value;
  return {
    summary: a.summary ?? "",
    findings: fs.map((f) => [f.finding, ...(f.evidence ?? []).map((e) => e.point)].filter(Boolean).join(" ")),
    recommendations: rs.filter((r) => r.action).map((r) => ({ action: r.action!, owner: "Khaneil", evidence: ids(r.evidence), metric: r.metric })),
    numbers,
    assumptions: list(a.assumptions),
    unknowns: list(a.unknowns),
    risks: [...list(a.risks), ...(a.escalate_reason ? [a.escalate_reason] : [])],
    escalate: a.escalate === true,
    sources: [...new Set([...fs.flatMap((f) => ids(f.evidence)), ...rs.flatMap((r) => ids(r.evidence))])],
  };
}

/** Picks the mapping for the shape the case asked for. */
export const answerFor = (c: ExamCaseForGateway, answer: unknown): ScenarioAnswer => (c.answerShape === "exam_answer" ? answerFromExam(c, answer) : answerFromFindings(c, answer));
