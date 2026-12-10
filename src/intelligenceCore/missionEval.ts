import { workKind } from "../missions/departments";
import type { MissionTaskView, MissionView } from "../missions/types";
import type { Feedback } from "../intelligence/types";

// Mission evaluations and self-assessments by fixed rules, with no React and no device store, so the
// server saves the same evaluation the Learning console shows (learning.ts re-exports all of this).
// Changing a rule here changes saved scores: bump EVAL_RULES_VERSION with it.

export const EVAL_RULES_VERSION = 1;

const r2 = (n: number) => Math.round(n * 100) / 100;

export interface MissionEvalMetrics {
  /** 1 completed, 0 failed, cancelled or blocked at the end. */
  completion: number;
  /** From the independent review of this step: 1 passed first time, 1/(1+revisions) after changes. Null without a reviewer. */
  quality: number | null;
  /** Atlas has no ground truth to check answers against, so accuracy is never scored. */
  accuracy: null;
  /** 1 when the step handed in checkable evidence (a deliverable or an https source); presence only, never volume. */
  sources: number | null;
  costUsd: number;
  capUsd: number;
  /** Minutes from start to finish, when both were recorded. */
  durationMin: number | null;
  /** Mission tasks don't record individual tool calls, so tool usage is never scored. */
  toolUsage: null;
  /** Attempts beyond the first, plus a recorded error. */
  failures: number;
  /** 1 when the step stayed within its cost cap and finished without an error; 0 otherwise. */
  compliance: number;
  /** Khaneil's rating of this task, kept apart from the score. */
  human: number | null;
}

export interface MissionEvaluation {
  id: string;
  missionId: string;
  missionCode: string;
  taskKey: string;
  title: string;
  agentId: string;
  work: string;
  at: string;
  metrics: MissionEvalMetrics;
  /** 0 to 100 from the checks that apply to this kind of work; null when nothing could be measured. */
  score: number | null;
  /** The criteria this kind of work is judged on, in words. */
  criteria: string[];
  flags: string[];
}

type Weighted = "completion" | "quality" | "sources" | "compliance";

/** Task-specific criteria: research needs sources; engineering and commerce need a passing review; local steps only finish. */
function weightsFor(work: string, kind: MissionTaskView["kind"]): { weights: Partial<Record<Weighted, number>>; criteria: string[] } {
  if (workKind(work)?.local) return { weights: { completion: 0.6, compliance: 0.4 }, criteria: ["Finished", "Within its cost cap"] };
  if (kind === "review") return { weights: { completion: 0.5, compliance: 0.5 }, criteria: ["Gave a verdict", "Within its cost cap"] };
  if (work.startsWith("research.")) return { weights: { completion: 0.3, sources: 0.3, quality: 0.2, compliance: 0.2 }, criteria: ["Finished", "Handed in checkable sources", "Passed independent review", "Within its cost cap"] };
  return { weights: { completion: 0.3, quality: 0.3, sources: 0.15, compliance: 0.25 }, criteria: ["Finished", "Passed independent review", "Handed in a deliverable", "Within its cost cap"] };
}

const DONE = new Set(["completed", "failed", "cancelled", "skipped"]);

/**
 * Evaluates one finished task of a live mission. Dry runs are simulations and are not evaluated.
 * More findings, more deliverables or more attempts never raise the score.
 */
export function evaluateMissionTask(m: MissionView, t: MissionTaskView, feedback: readonly Feedback[] = []): MissionEvaluation | null {
  if (m.mode === "dry_run" || !DONE.has(t.state) || t.state === "skipped" || t.kind === "approval_gate") return null;
  const flags: string[] = [];
  const completion = t.state === "completed" ? 1 : 0;
  const reviewer = m.tasks.find((x) => x.kind === "review" && x.reviews === t.key && x.state === "completed");
  const quality = reviewer ? (reviewer.outcome === "passed" ? r2(1 / (1 + t.revisions)) : 0) : null;
  if (reviewer && t.revisions) flags.push(`Sent back ${t.revisions} time${t.revisions === 1 ? "" : "s"} by review.`);
  const hasSource = t.deliverables.length > 0 || t.findings.some((f) => /https:\/\/\S+/.test(f));
  const local = !!workKind(t.work)?.local;
  const sources = local || t.kind === "review" ? null : hasSource ? 1 : 0;
  if (sources === 0 && completion) flags.push("Finished without a deliverable or an https source.");
  const over = t.maxCostUsd > 0 && t.costUsd > t.maxCostUsd;
  if (over) flags.push(`Spent $${t.costUsd.toFixed(2)} of a $${t.maxCostUsd.toFixed(2)} cap.`);
  if (t.error) flags.push(`Error: ${t.error.slice(0, 160)}`);
  const compliance = over || t.error ? 0 : 1;
  const durationMin = t.startedAt && t.finishedAt ? Math.round((Date.parse(t.finishedAt) - Date.parse(t.startedAt)) / 60_000) : null;
  const rated = feedback.filter((f) => f.taskId === t.id);
  const human = rated.length ? rated[rated.length - 1].rating : null;
  const metrics: MissionEvalMetrics = { completion, quality, accuracy: null, sources, costUsd: r2(t.costUsd), capUsd: t.maxCostUsd, durationMin, toolUsage: null, failures: Math.max(0, t.attempts - 1) + (t.error ? 1 : 0), compliance, human };
  const { weights, criteria } = weightsFor(t.work, t.kind);
  let total = 0;
  let weight = 0;
  for (const [k, w] of Object.entries(weights) as [Weighted, number][]) {
    const v = metrics[k];
    if (v === null) continue;
    total += v * w;
    weight += w;
  }
  let score = weight ? Math.round((total / weight) * 100) : null;
  if (score !== null && compliance === 0) score = Math.min(score, 40);
  return { id: `meval_${t.id}`, missionId: m.id, missionCode: m.code, taskKey: t.key, title: t.title, agentId: t.agentId, work: t.work, at: t.finishedAt ?? t.startedAt ?? "", metrics, score, criteria, flags };
}

export function evaluateMissions(missions: readonly MissionView[], feedback: readonly Feedback[] = []): MissionEvaluation[] {
  return missions.flatMap((m) => m.tasks.map((t) => evaluateMissionTask(m, t, feedback)).filter((e): e is MissionEvaluation => !!e));
}

// ---------------------------------------------------------------------------------------------
// Self-assessment

export interface SelfAssessment {
  summary: string;
  results: string[];
  worked: string[];
  challenges: string[];
  errors: string[];
  improvements: string[];
  lessons: string[];
  evidence: string[];
}

const SECTIONS: [keyof Omit<SelfAssessment, "summary">, RegExp][] = [
  ["results", /^results?:\s*/i],
  ["worked", /^(worked|what worked|successful approach(es)?):\s*/i],
  ["challenges", /^challenges?:\s*/i],
  ["errors", /^errors?:\s*/i],
  ["improvements", /^(improve(ment)?s?|potential improvements?):\s*/i],
  ["lessons", /^(lessons?( learned)?):\s*/i],
  ["evidence", /^(evidence|source):\s*/i],
];

/**
 * An agent's self-assessment from its handed-in findings: lines that start with "Lesson:", "Worked:",
 * "Challenge:", "Error:", "Improvement:", "Result:" or "Evidence:". Returns null when the agent wrote none.
 */
export function selfAssessmentOf(t: Pick<MissionTaskView, "title" | "findings">): SelfAssessment | null {
  const sa: SelfAssessment = { summary: t.title, results: [], worked: [], challenges: [], errors: [], improvements: [], lessons: [], evidence: [] };
  let any = false;
  for (const raw of t.findings) {
    const line = raw.trim();
    const hit = SECTIONS.find(([, re]) => re.test(line));
    if (!hit) continue;
    const text = line.replace(hit[1], "").slice(0, 400);
    if (!text) continue;
    sa[hit[0]].push(text);
    any = true;
  }
  return any ? sa : null;
}
