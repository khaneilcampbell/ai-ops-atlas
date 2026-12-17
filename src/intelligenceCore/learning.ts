import { workKind } from "../missions/departments";
import type { MissionTaskView, MissionView } from "../missions/types";
import { injectionIn, secretIn } from "../intelligence/guard";
import type { MemoryInput } from "../intelligence/memory";
import { summarize, type EvalSummary } from "../intelligence/evaluation";
import { suggest, type Suggestion } from "../intelligence/improvement";
import type { AgentVersion, Evaluation, Feedback, ImprovementProposal } from "../intelligence/types";
import type { OperationalState } from "./types";

// Organizational learning (Phase 8). Builds on the agent-intelligence records Atlas already keeps
// (evaluations, feedback, improvement proposals, versions, memory) and adds what missions bring:
//   - an evaluation record for every finished task of a live mission, by fixed rules (no model grades);
//   - agents' self-assessments, kept as unverified observations until Khaneil verifies them;
//   - the improvement loop Observe -> Analyze -> Recommend -> Validate -> Approve -> Improve -> Measure;
//   - measuring an applied change against its baseline before calling it an improvement;
//   - a periodic organizational review from the same records.
// Nothing here changes a prompt, workflow, permission or policy. Applying a change stays Khaneil's step
// in the existing proposal flow, and every change is a numbered version he can roll back.

const r2 = (n: number) => Math.round(n * 100) / 100;
const mean = (xs: number[]) => (xs.length ? r2(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

export * from "./missionEval";
import type { MissionEvaluation, SelfAssessment } from "./missionEval";

/**
 * The self-assessment as an unverified operational memory in the agent's own building, ready for the
 * agent-intelligence store. Refused when it carries a secret or instruction-like text.
 */
export function selfAssessmentMemory(sa: SelfAssessment, task: Pick<MissionTaskView, "id" | "agentId">, missionCode: string, projectId: string): { ok: true; input: MemoryInput } | { ok: false; error: string } {
  const lines = [
    ...sa.lessons.map((x) => `Lesson: ${x}`),
    ...sa.worked.map((x) => `Worked: ${x}`),
    ...sa.challenges.map((x) => `Challenge: ${x}`),
    ...sa.errors.map((x) => `Error: ${x}`),
    ...sa.improvements.map((x) => `Improvement: ${x}`),
    ...sa.results.map((x) => `Result: ${x}`),
    ...sa.evidence.map((x) => `Evidence: ${x}`),
  ];
  const content = lines.join("\n");
  const bad = secretIn(content) ?? (injectionIn(content) ? "instruction-like text" : null);
  if (bad) return { ok: false, error: `Not kept: the self-assessment contains ${bad}.` };
  const url = sa.evidence.map((e) => e.match(/https:\/\/\S+/)?.[0]).find(Boolean);
  return {
    ok: true,
    input: {
      category: "operational",
      scope: { project: projectId },
      title: `Self-assessment: ${sa.summary} (${missionCode})`.slice(0, 160),
      content: content.slice(0, 3800),
      tags: ["self-assessment", "lesson", missionCode.toLowerCase()],
      source: { kind: "task", ref: task.id, ...(url ? { url } : {}) },
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Scores in one shape, from both device evaluations and mission evaluations

export interface Scored {
  agentId: string;
  at: string;
  score: number | null;
  completed: boolean;
  breach: boolean;
  costUsd: number;
}

export function scored(device: readonly Evaluation[], missions: readonly MissionEvaluation[]): Scored[] {
  return [
    ...device.map((e) => ({ agentId: e.agentId, at: e.at, score: e.score, completed: e.metrics.completion === 1, breach: e.metrics.policy === 0, costUsd: e.metrics.billedUsd + e.metrics.estimatedUsd })),
    ...missions.map((e) => ({ agentId: e.agentId, at: e.at, score: e.score, completed: e.metrics.completion === 1, breach: e.metrics.compliance === 0, costUsd: e.metrics.costUsd })),
  ];
}

export interface Stats {
  n: number;
  avgScore: number | null;
  completionRate: number | null;
  breaches: number;
}

export function stats(xs: readonly Scored[]): Stats {
  return {
    n: xs.length,
    avgScore: mean(xs.flatMap((x) => (x.score === null ? [] : [x.score]))),
    completionRate: mean(xs.map((x) => (x.completed ? 1 : 0))),
    breaches: xs.filter((x) => x.breach).length,
  };
}

// ---------------------------------------------------------------------------------------------
// Measuring an applied change against its baseline

export const MIN_RUNS = 5;
/** Score points a change must gain (or lose) before Atlas calls it better (or worse). */
export const MIN_GAIN = 5;

export type Verdict = "supported" | "worse" | "no-difference" | "not-enough";

export interface Measurement {
  version: AgentVersion;
  before: Stats;
  after: Stats;
  verdict: Verdict;
  why: string;
}

/**
 * Compares the agent's runs before and after an applied change (the same number of most recent runs
 * on each side, at most 20). A change is supported only with enough runs on both sides, a clear gain,
 * no lower completion and no new policy breach; that is the evidence for keeping it.
 */
export function measureVersion(v: AgentVersion, all: readonly Scored[], minRuns = MIN_RUNS): Measurement {
  const mine = all.filter((x) => x.agentId === v.agentId && x.at).sort((a, b) => a.at.localeCompare(b.at));
  const until = v.rolledBackAt ?? "￿";
  const before = stats(mine.filter((x) => x.at < v.at).slice(-20));
  const after = stats(mine.filter((x) => x.at >= v.at && x.at < until).slice(0, 20));
  const base = { version: v, before, after };
  if (before.n < minRuns || after.n < minRuns) return { ...base, verdict: "not-enough", why: `Needs ${minRuns} runs on each side; has ${before.n} before and ${after.n} after.` };
  const gain = (after.avgScore ?? 0) - (before.avgScore ?? 0);
  const breachUp = after.breaches > before.breaches;
  const completionDown = (after.completionRate ?? 0) < (before.completionRate ?? 0);
  if (gain <= -MIN_GAIN || breachUp || completionDown)
    return { ...base, verdict: "worse", why: [gain <= -MIN_GAIN ? `score down ${Math.abs(r2(gain))}` : "", breachUp ? "more policy breaches" : "", completionDown ? "fewer tasks finished" : ""].filter(Boolean).join(", ").replace(/^./, (c) => c.toUpperCase()) + ". Consider rolling it back." };
  if (gain >= MIN_GAIN) return { ...base, verdict: "supported", why: `Score up ${r2(gain)} points over ${after.n} runs with no new breach. The evidence supports keeping it.` };
  return { ...base, verdict: "no-difference", why: `Score changed ${r2(gain)} points; under the ${MIN_GAIN}-point bar, so no clear improvement yet.` };
}

// ---------------------------------------------------------------------------------------------
// Recommendations from mission evaluations (agents' and Atlas's suggestions go through the existing proposal flow)

export function missionSuggestions(evals: readonly MissionEvaluation[]): Suggestion[] {
  const out: Suggestion[] = [];
  for (const a of [...new Set(evals.map((e) => e.agentId))]) {
    const mine = evals.filter((e) => e.agentId === a).slice(-10);
    const sentBack = mine.filter((e) => e.metrics.quality !== null && e.metrics.quality < 1);
    if (sentBack.length >= 2)
      out.push({ agentId: a, kind: "prompt", title: "Meet the reviewer's bar first time", change: "Add the review checklist for this work (the acceptance criteria the reviewer checks) to the step's instructions, and ask the agent to check its output against it before handing in.", rationale: `${sentBack.length} of the last ${mine.length} mission steps were sent back by review.`, evidenceIds: sentBack.map((e) => e.id) });
    const noSource = mine.filter((e) => e.metrics.sources === 0);
    if (noSource.length >= 2)
      out.push({ agentId: a, kind: "knowledge_source", title: "Hand in sources with every finding", change: "Require at least one https source or a filed deliverable for each finding.", rationale: `${noSource.length} recent mission steps finished without a deliverable or source.`, evidenceIds: noSource.map((e) => e.id) });
    const failing = mine.filter((e) => e.metrics.failures > 0);
    if (failing.length >= 2)
      out.push({ agentId: a, kind: "workflow", title: "Fix the failing step", change: "Look at the recorded errors of these runs and fix the workflow step that fails before retrying more work on it.", rationale: `${failing.length} recent mission steps needed retries or ended in an error.`, evidenceIds: failing.map((e) => e.id) });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// The improvement loop

export const LOOP = ["observe", "analyze", "recommend", "validate", "approve", "improve", "measure"] as const;
export type LoopStage = (typeof LOOP)[number];
export const LOOP_LABEL: Record<LoopStage, string> = { observe: "Observe", analyze: "Analyze", recommend: "Recommend", validate: "Validate", approve: "Approve", improve: "Improve", measure: "Measure" };

export interface LoopState {
  stage: LoopStage;
  count: number;
  line: string;
}

/** Where every piece of the loop stands now, from the records. */
export function improvementLoop(input: { device: readonly Evaluation[]; missions: readonly MissionEvaluation[]; suggestions: readonly Suggestion[]; proposals: readonly ImprovementProposal[]; measurements: readonly Measurement[]; feedback: readonly Feedback[] }): LoopState[] {
  const ids = new Set([...input.device.map((e) => e.id), ...input.missions.map((e) => e.id), ...input.feedback.map((f) => f.id)]);
  const waiting = input.proposals.filter((p) => p.state === "proposed");
  const backed = waiting.filter((p) => p.evidenceIds.length > 0 && p.evidenceIds.every((id) => ids.has(id)));
  const approved = input.proposals.filter((p) => p.state === "approved");
  const live = input.measurements.filter((m) => !m.version.rolledBackAt);
  const supported = live.filter((m) => m.verdict === "supported").length;
  return [
    { stage: "observe", count: input.device.length + input.missions.length, line: `${input.missions.length} mission and ${input.device.length} task evaluations` },
    { stage: "analyze", count: input.suggestions.length, line: input.suggestions.length ? `${input.suggestions.length} suggestion${input.suggestions.length === 1 ? "" : "s"} from fixed thresholds` : "Nothing crosses a threshold" },
    { stage: "recommend", count: waiting.length, line: `${waiting.length} proposal${waiting.length === 1 ? "" : "s"} waiting for your review` },
    { stage: "validate", count: backed.length, line: waiting.length ? `${backed.length} of ${waiting.length} backed by evidence Atlas holds` : "Nothing to check" },
    { stage: "approve", count: approved.length, line: `${approved.length} approved, not applied yet` },
    { stage: "improve", count: live.length, line: `${live.length} applied change${live.length === 1 ? "" : "s"} in force` },
    { stage: "measure", count: supported, line: live.length ? `${supported} of ${live.length} supported by measurement` : "No applied change to measure" },
  ];
}

// ---------------------------------------------------------------------------------------------
// The periodic organizational review

export const REVIEW_CADENCES = { weekly: 7, fortnightly: 14, monthly: 30 } as const;
export type Cadence = keyof typeof REVIEW_CADENCES;

export function reviewDue(lastAt: string | null, cadence: Cadence, now: number): boolean {
  return !lastAt || now - Date.parse(lastAt) >= REVIEW_CADENCES[cadence] * 86_400_000;
}

export interface OrgReview {
  at: string;
  periodDays: number;
  agents: (EvalSummary & { missionSteps: number })[];
  reliability: { work: string; label: string; runs: number; failed: number }[];
  workflows: { failures24h: number; published: number } | null;
  bottlenecks: string[];
  costs: { missionsUsd: number; tasksUsd: number; byMission: { code: string; usd: number }[] };
  knowledgeGaps: string[];
  opportunities: string[];
  recommendations: Suggestion[];
}

export interface ReviewInput {
  now: number;
  periodDays: number;
  missions: readonly MissionView[];
  missionEvals: readonly MissionEvaluation[];
  device: readonly Evaluation[];
  feedback: readonly Feedback[];
  unverifiedMemory: number;
  state: OperationalState | null;
}

/** Consolidates the period's records into one review. Says "Not measured" instead of guessing. */
export function organizationalReview(i: ReviewInput): OrgReview {
  const from = new Date(i.now - i.periodDays * 86_400_000).toISOString();
  const mev = i.missionEvals.filter((e) => e.at >= from);
  const dev = i.device.filter((e) => e.at >= from);
  const asEval = mev.map((e) => ({ agentId: e.agentId, score: e.score, metrics: { completion: e.metrics.completion, outputValid: e.metrics.quality, policy: e.metrics.compliance, estimatedUsd: 0, billedUsd: e.metrics.costUsd, latencyMs: e.metrics.durationMin === null ? null : e.metrics.durationMin * 60_000 } })) as unknown as Evaluation[];
  const agents = summarize([...dev, ...asEval], "agentId").map((s) => ({ ...s, missionSteps: mev.filter((e) => e.agentId === s.key).length }));
  const byWork = new Map<string, { runs: number; failed: number }>();
  for (const e of mev) {
    const w = byWork.get(e.work) ?? { runs: 0, failed: 0 };
    w.runs++;
    if (!e.metrics.completion || e.metrics.failures) w.failed++;
    byWork.set(e.work, w);
  }
  const reliability = [...byWork].map(([work, w]) => ({ work, label: workKind(work)?.label ?? work, ...w })).sort((a, b) => b.failed - a.failed || b.runs - a.runs);
  const s = i.state;
  const bottlenecks: string[] = [];
  if (s?.tasks?.blocked) bottlenecks.push(`${s.tasks.blocked} Task Center task${s.tasks.blocked === 1 ? "" : "s"} blocked`);
  if (s?.approvals.length) {
    const old = s.approvals.filter((a) => a.at && i.now - Date.parse(a.at) > 86_400_000).length;
    bottlenecks.push(`${s.approvals.length} approval${s.approvals.length === 1 ? "" : "s"} waiting${old ? `, ${old} for over a day` : ""}`);
  }
  if (s?.missions?.blocked) bottlenecks.push(`${s.missions.blocked} mission${s.missions.blocked === 1 ? "" : "s"} blocked`);
  const sentBack = mev.filter((e) => e.metrics.quality !== null && e.metrics.quality < 1).length;
  if (sentBack) bottlenecks.push(`${sentBack} mission step${sentBack === 1 ? "" : "s"} sent back by review`);
  const recent = i.missions.filter((m) => m.mode !== "dry_run" && m.tasks.some((t) => (t.finishedAt ?? t.startedAt ?? "") >= from));
  const byMission = recent.map((m) => ({ code: m.code, usd: r2(m.spentUsd) })).filter((m) => m.usd > 0).sort((a, b) => b.usd - a.usd);
  const knowledgeGaps: string[] = [];
  if (i.unverifiedMemory) knowledgeGaps.push(`${i.unverifiedMemory} memory record${i.unverifiedMemory === 1 ? "" : "s"} still unverified`);
  const noSource = mev.filter((e) => e.metrics.sources === 0);
  for (const w of [...new Set(noSource.map((e) => e.work))]) knowledgeGaps.push(`${workKind(w)?.label ?? w}: ${noSource.filter((e) => e.work === w).length} step(s) without sources`);
  const opportunities = (s?.outputs ?? []).filter((o) => !o.sample && o.at >= from && /opportunit/i.test(`${o.title} ${o.agent}`)).map((o) => `${o.title} (${o.agent})`);
  return {
    at: new Date(i.now).toISOString(),
    periodDays: i.periodDays,
    agents,
    reliability,
    workflows: s?.workflows ? { failures24h: s.workflows.failures24h, published: s.workflows.published } : null,
    bottlenecks,
    costs: { missionsUsd: r2(byMission.reduce((a, m) => a + m.usd, 0)), tasksUsd: r2(dev.reduce((a, e) => a + e.metrics.billedUsd + e.metrics.estimatedUsd, 0)), byMission },
    knowledgeGaps,
    opportunities,
    recommendations: [...suggest(dev, i.feedback.filter((f) => f.at >= from)), ...missionSuggestions(mev)],
  };
}

export function reviewMarkdown(r: OrgReview, name: (agentId: string) => string, at: string): string {
  const none = (xs: unknown[], text = "Nothing recorded in this period.") => (xs.length ? [] : [text]);
  return [
    `# Organizational review`,
    "",
    `Prepared by Atlas on ${at}, covering the last ${r.periodDays} days. From Atlas records only; nothing was changed.`,
    "",
    "## Agent performance",
    ...r.agents.map((a) => `- ${name(a.key)}: ${a.count} evaluated (${a.missionSteps} mission steps), average score ${a.avgScore === null ? "not measured" : Math.round(a.avgScore)}, ${a.completionRate === null ? "completion not measured" : `${Math.round(a.completionRate * 100)}% finished`}, ${a.policyBreaches} breach${a.policyBreaches === 1 ? "" : "es"}${a.humanCount ? `, your rating ${a.humanAvg}` : ""}`),
    ...none(r.agents),
    "",
    "## Workflow reliability",
    ...(r.workflows ? [`- n8n: ${r.workflows.published} published, ${r.workflows.failures24h} failed runs in the last 24 hours`] : ["- n8n: not read here"]),
    ...r.reliability.map((w) => `- ${w.label}: ${w.failed} of ${w.runs} mission steps failed or retried`),
    "",
    "## Bottlenecks",
    ...r.bottlenecks.map((b) => `- ${b}`),
    ...none(r.bottlenecks, "None found."),
    "",
    "## Costs",
    `- Missions: $${r.costs.missionsUsd.toFixed(2)}${r.costs.byMission.length ? ` (${r.costs.byMission.slice(0, 5).map((m) => `${m.code} $${m.usd.toFixed(2)}`).join(", ")})` : ""}`,
    `- Task Center steps: $${r.costs.tasksUsd.toFixed(2)}`,
    "",
    "## Knowledge gaps",
    ...r.knowledgeGaps.map((k) => `- ${k}`),
    ...none(r.knowledgeGaps, "None found."),
    "",
    "## Business opportunities",
    ...r.opportunities.map((o) => `- ${o}`),
    ...none(r.opportunities, "No opportunity report filed in this period."),
    "",
    "## Recommended improvements",
    ...r.recommendations.map((s) => `- ${name(s.agentId)}: ${s.title}. ${s.rationale}`),
    ...none(r.recommendations, "Nothing crosses a threshold."),
    "",
    "Each recommendation becomes a proposal only when you choose, and a change is applied only after your approval.",
  ].join("\n") + "\n";
}
