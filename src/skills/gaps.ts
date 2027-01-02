import { AGENT_GRANTS } from "../intelligence/capabilities";
import { WORK_KINDS, type WorkKind } from "../missions/departments";
import { SKILL_REGISTRY } from "./registry";
import type { SkillEntry, SkillRegistry } from "./types";

// Capability gap detector (ATLAS-AGENT-DEV-001, step 1). Pure code: no model, no writes, no network.
// It answers "can this agent do this work with what is already approved?" and, only when the answer
// is no, says what is missing and whether a new tool could help. Outages, quota and timeouts are never
// capability gaps: nobody should write code to fix them.

/** Why a cloud job failed, read from its error text (runtime_jobs.error). */
export type FailureCause = "quality" | "quota" | "infrastructure" | "unknown";

const QUOTA = /\b(quota|free requests?|requests? left|runsPerDay|deferred|budget|spend \$|limit|used \d+ of \d+)\b/i;
const INFRA = /\b(ModuleNotFoundError|No module named|database didn't answer|\(503\)|\(500\)|timed? ?out|time ran out|cut off|not claimed|expired|still busy|unavailable|high demand|No source could be read|rebuild)\b/i;
const QUALITY = /\bcheck\(s\) failed\b|without an answer that passed its checks/i;

export function classifyFailure(error: string | null | undefined): FailureCause {
  const e = error ?? "";
  // Quota and infrastructure come first: a crew stopped by a limit says nothing about its answers.
  if (QUOTA.test(e)) return "quota";
  if (INFRA.test(e)) return "infrastructure";
  if (QUALITY.test(e)) return "quality";
  return "unknown";
}

/** The step a "used all N steps" error names, e.g. niche_scout. */
export function failedStep(error: string | null | undefined): string | undefined {
  return /\b([a-z]+(?:_[a-z]+)*) used all \d+ steps\b/.exec(error ?? "")?.[1];
}

/** One failed job of this agent on this work kind. */
export interface JobFailure {
  jobId: string;
  /** ISO time the job finished or was created. */
  at: string;
  error: string;
  /** The step and the check names that failed, once the engine records them (thread 63, #912). */
  step?: string;
  checks?: string[];
}

export interface GapRequest {
  agentId: string;
  workKindId: string;
  /** Skill ids assigned to the agent in its catalog entry. */
  assigned: readonly string[];
  failures?: readonly JobFailure[];
  /** Reference time for the 7-day window; defaults to now. */
  now?: string;
  grants?: Readonly<Record<string, readonly string[]>>;
  registry?: SkillRegistry;
  workKinds?: readonly WorkKind[];
}

/** What the detector found. Only kind "tool_gap" may become a tool proposal. */
export type GapFinding =
  | { kind: "unknown_work"; reason: string }
  | { kind: "permission_gap"; missing: string[]; reason: string }
  | { kind: "covered"; reason: string }
  | { kind: "use_existing_tool"; toolId: string; target: string; reason: string }
  | { kind: "tool_exists_unassigned"; toolId: string; target: string; reason: string }
  | { kind: "not_a_capability_gap"; cause: FailureCause; jobs: number; reason: string }
  | { kind: "tool_gap"; id: string; target: string; checks: string[]; evidence: string[]; reason: string };

export const GAP_WINDOW_DAYS = 7;
/** A step must fail its own checks this many times in the window before it counts as a gap. */
export const GAP_MIN_REPEATS = 2;

const approvedTools = (reg: SkillRegistry): SkillEntry[] => reg.skills.filter((s) => s.kind === "tool" && s.status === "approved" && s.tool);
const fits = (s: SkillEntry, work: string, step: string | undefined) => !!s.tool?.supports.some((x) => x === work || (step !== undefined && x === `${work}:${step}`));

export function detectGaps(req: GapRequest): GapFinding[] {
  const reg = req.registry ?? SKILL_REGISTRY;
  const wk = (req.workKinds ?? WORK_KINDS).find((w) => w.id === req.workKindId);
  if (!wk) return [{ kind: "unknown_work", reason: `${req.workKindId} is not an Atlas work kind` }];

  const out: GapFinding[] = [];
  // 1. Permissions: a missing grant is Khaneil's decision in capabilities.ts, never a tool to build.
  const granted = (req.grants ?? AGENT_GRANTS)[req.agentId] ?? [];
  const missing = wk.tools.filter((t) => !granted.includes(t));
  if (missing.length) out.push({ kind: "permission_gap", missing, reason: `${req.agentId} lacks ${missing.join(", ")} for ${wk.label}` });

  // 2. The record: only failures in the window count, and only quality failures can be tool gaps.
  const now = Date.parse(req.now ?? new Date().toISOString());
  const recent = (req.failures ?? []).filter((f) => {
    const t = Date.parse(f.at);
    return Number.isFinite(t) && now - t <= GAP_WINDOW_DAYS * 86_400_000 && t <= now;
  });
  const byCause = new Map<FailureCause, JobFailure[]>();
  for (const f of recent) {
    const c = classifyFailure(f.error);
    byCause.set(c, [...(byCause.get(c) ?? []), f]);
  }
  for (const cause of ["quota", "infrastructure", "unknown"] as const) {
    const jobs = byCause.get(cause)?.length ?? 0;
    if (jobs) out.push({ kind: "not_a_capability_gap", cause, jobs, reason: `${jobs} failed job(s) were ${cause === "unknown" ? "of an unrecognized cause" : `${cause} problems`}; a new tool would not fix them` });
  }

  // 3. Quality failures grouped by step and check; a step needs GAP_MIN_REPEATS failures to count.
  const groups = new Map<string, { step: string; checks: Set<string>; jobs: string[] }>();
  for (const f of byCause.get("quality") ?? []) {
    const step = f.step ?? failedStep(f.error) ?? "unknown_step";
    const g = groups.get(step) ?? { step, checks: new Set<string>(), jobs: [] };
    for (const c of f.checks ?? []) g.checks.add(c);
    g.jobs.push(f.jobId);
    groups.set(step, g);
  }
  const tools = approvedTools(reg);
  for (const g of [...groups.values()].sort((a, b) => a.step.localeCompare(b.step))) {
    if (g.jobs.length < GAP_MIN_REPEATS) continue;
    const target = `${wk.id}:${g.step}`;
    // 4. Reuse before building: an approved tool that fits wins over a new one.
    const existing = tools.find((s) => fits(s, wk.id, g.step));
    if (existing && req.assigned.includes(existing.id)) {
      out.push({ kind: "use_existing_tool", toolId: existing.id, target, reason: `${existing.name} already covers ${target}; use it` });
      continue;
    }
    if (existing) {
      out.push({ kind: "tool_exists_unassigned", toolId: existing.id, target, reason: `${existing.name} covers ${target} but isn't assigned to ${req.agentId}; assign it instead of building another` });
      continue;
    }
    const checks = [...g.checks].sort();
    out.push({
      kind: "tool_gap",
      id: `gap:${req.agentId}:${target}`,
      target,
      checks,
      evidence: g.jobs,
      reason: `${g.step} failed its own checks ${g.jobs.length} times in ${GAP_WINDOW_DAYS} days${checks.length ? ` (${checks.join("; ")})` : " (check names not recorded)"} and no approved tool covers it`,
    });
  }
  if (!out.length) out.push({ kind: "covered", reason: `${req.agentId} has what ${wk.label} needs, and no step failed its checks ${GAP_MIN_REPEATS} or more times in ${GAP_WINDOW_DAYS} days` });
  return out;
}
