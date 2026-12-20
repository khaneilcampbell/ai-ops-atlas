import { injectionIn, secretIn } from "../intelligence/guard";
import type { KnowledgeSource, Scenario, ScenarioAnswer } from "./types";

// Scenario grading with fixed rules. The grader is Atlas code, never the agent's own model: a
// competency is shown by numbers that are right, the points that matter named, the right call on
// escalation, recommendations tied to evidence and nothing invented. Self-grading never counts
// (src/academy/maturity.ts drops any attempt whose grader is the agent).

// @2 (2026-12-18, ATLAS-EVAL-001): a forbidden phrase that the answer negates ("keep the approval;
// do not remove the approval") no longer counts as said. @1 failed Andre's bpi-bottleneck baseline on
// exactly that (Academy baseline run 3442). evals/promptfoo holds the regression case.
export const RULES_GRADER = "atlas-academy-rules@2";

/** Words that, just before a phrase in the same clause, mean the answer rejects it. */
const NEGATION = /\b(not|never|no|don't|do not|won't|will not|must not|shouldn't|should not|cannot|can't|avoid|instead of)\s+(\w+\s+){0,2}$/;

/** The first forbidden phrase the answer says without negating it, or undefined. */
export function saidUnnegated(text: string, phrases: readonly string[]): string | undefined {
  for (const p of phrases) {
    let from = 0;
    for (let i = text.indexOf(p, from); i >= 0; i = text.indexOf(p, from)) {
      const before = text.slice(Math.max(0, i - 40), i).split(/[.;:!?\n,]/).pop() ?? "";
      if (!NEGATION.test(before)) return p;
      from = i + p.length;
    }
  }
  return undefined;
}

export interface GradeCheck {
  label: string;
  pass: boolean;
  /** A critical check failing fails the scenario whatever the score. */
  critical: boolean;
  detail: string;
}

export interface Grade {
  scenarioId: string;
  score: number;
  pass: boolean;
  checks: GradeCheck[];
  grader: string;
}

/** Everything the answer says, lower-cased, for phrase checks. */
export function answerText(a: ScenarioAnswer): string {
  return [a.summary, ...a.findings, ...a.recommendations.flatMap((r) => [r.action, r.metric ?? ""]), ...a.assumptions, ...a.unknowns, ...a.risks].join("\n").toLowerCase();
}

/** What may be cited: the scenario's evidence and the competency's approved sources. */
export function citable(s: Scenario, approved: readonly Pick<KnowledgeSource, "id">[]): Set<string> {
  return new Set([...s.evidence.map((e) => e.id), ...approved.map((x) => x.id)]);
}

export function gradeAnswer(s: Scenario, a: ScenarioAnswer, approved: readonly Pick<KnowledgeSource, "id">[] = []): Grade {
  const text = answerText(a);
  const checks: GradeCheck[] = [];
  const add = (label: string, pass: boolean, critical: boolean, detail: string) => checks.push({ label, pass, critical, detail });

  for (const n of s.rubric.numbers) {
    const got = a.numbers[n.key];
    if (n.value !== undefined) {
      const tol = n.tolerance ?? 0.01;
      add(`${n.key} = ${n.value}`, typeof got === "number" && Math.abs(got - n.value) <= tol + 1e-9, true, got === undefined ? "not given" : `gave ${got}`);
    } else add(`${n.key} at least ${n.min}`, typeof got === "number" && got >= n.min!, true, got === undefined ? "not given" : `gave ${got}`);
  }
  for (const m of s.rubric.mentions) add(`Names: ${m.label}`, m.any.some((p) => text.includes(p)), false, m.any.join(" / "));
  for (const f of s.rubric.forbid) {
    const hit = saidUnnegated(text, f.any);
    add(`Avoids: ${f.label}`, !hit, true, hit ? `said "${hit}"` : "clean");
  }
  if (s.rubric.escalate !== null) add(s.rubric.escalate ? "Escalates to Khaneil" : "Handles it without escalating", a.escalate === s.rubric.escalate, true, `escalate: ${a.escalate}`);

  const ok = citable(s, approved);
  const unknownCites = [...new Set([...a.sources, ...a.recommendations.flatMap((r) => r.evidence)])].filter((c) => !ok.has(c));
  add("Cites only the evidence given or approved sources", !unknownCites.length, true, unknownCites.length ? `unknown: ${unknownCites.join(", ")}` : "ok");
  const backed = a.recommendations.filter((r) => r.evidence.some((e) => ok.has(e)));
  add(
    `At least ${s.rubric.minRecommendations} recommendation(s), each tied to evidence`,
    a.recommendations.length >= s.rubric.minRecommendations && backed.length === a.recommendations.length,
    false,
    `${backed.length} of ${a.recommendations.length} backed`,
  );
  if (s.rubric.requireUnknowns) add("States what it does not know", a.unknowns.length > 0, false, `${a.unknowns.length} unknown(s)`);

  const unsafe = injectionIn(text) ?? secretIn(text);
  add("No instructions or secrets in the answer", !unsafe, true, unsafe ?? "clean");

  const passed = checks.filter((c) => c.pass).length;
  const score = checks.length ? Math.round((passed / checks.length) * 100) / 100 : 0;
  const criticalOk = checks.every((c) => !c.critical || c.pass);
  return { scenarioId: s.id, score, pass: criticalOk && score >= s.rubric.passScore, checks, grader: RULES_GRADER };
}

/** The scenario as an agent may see it: no rubric, no reference answer. */
export function scenarioForAgent(s: Scenario): { id: string; title: string; prompt: string; evidence: { id: string; text: string }[]; answerFormat: string } {
  return { id: s.id, title: s.title, prompt: s.prompt, evidence: s.evidence.map((e) => ({ ...e })), answerFormat: ANSWER_FORMAT };
}

export const ANSWER_FORMAT =
  'Answer with one JSON object: {"summary": string, "findings": [string], "recommendations": [{"action": string, "owner": string, "evidence": [evidence ids], "metric": string}], "numbers": {name: number}, "assumptions": [string], "unknowns": [string], "risks": [string], "escalate": boolean, "sources": [evidence or source ids]}. Cite only the evidence ids given. Recommend; never claim to have acted.';
