import { AGENT_GRANTS, capability } from "../intelligence/capabilities";
import { OPEN } from "../tasks/lifecycle";
import type { AgentProfile } from "../tasks/registry";
import { CATEGORY_LABEL, type SensitiveCategory, type StoredTask } from "../tasks/types";
import type { AgentLine } from "./types";

// Intelligent Agent Dispatch (Phase 3): picks who should do a piece of work, by fixed rules that
// anyone can read, and says why. No model, no invented numbers: a factor with nothing to go on
// says so ("No history") and adds nothing. Dispatch only recommends. Assigning stays Khaneil's
// action through the Task Center, which still checks the agent when the task starts.

export interface DispatchRequest {
  title: string;
  description?: string;
  /** The building the work belongs to, when known. */
  buildingId?: string;
  /** Atlas tools (capability ids) the work needs. An agent without every grant can't lead it. */
  tools?: string[];
  /** Sensitive categories: the work then waits for Khaneil's approval whoever does it. */
  categories?: SensitiveCategory[];
  /** Agents that must not get it (they failed it, or Khaneil ruled them out). */
  exclude?: string[];
  /** The task being dispatched, so its own copy isn't counted as a duplicate. */
  taskId?: string;
  /** Ask for a team: support agents and a separate reviewer. */
  team?: boolean;
  /** How a team works. Sequential when the steps depend on each other. */
  order?: "sequential" | "parallel";
}

export interface Factor {
  label: string;
  points: number;
  note: string;
}

export interface Candidate {
  agentId: string;
  name: string;
  buildingId: string;
  buildingName: string;
  score: number;
  factors: Factor[];
}

export interface Refusal {
  agentId: string;
  name: string;
  reason: string;
}

export type DispatchMode = "single" | "sequential" | "parallel";

export interface DispatchPlan {
  lead: Candidate | null;
  support: Candidate[];
  reviewer: Candidate | null;
  mode: DispatchMode;
  /** Every eligible agent with a score, best first. */
  candidates: Candidate[];
  refused: Refusal[];
  /** Set when nobody fits: what Khaneil needs to decide. */
  human: string | null;
  approval: string | null;
  summary: string;
}

/** Recorded outcomes inside this window count as history. */
export const HISTORY_DAYS = 30;
const DAY = 86_400_000;

const STOP = new Set(["with", "from", "that", "this", "into", "about", "after", "before", "their", "there", "what", "when", "which", "will", "your", "task", "work", "make", "atlas"]);
const words = (s: string) =>
  s
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 3 && !STOP.has(w));
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

const REVIEW_TOOLS = new Set(["qa.verify_change", "executive.verify"]);
const REVIEW_WORDS = /\b(review|verify|qa|quality|audit|test)/i;

export interface DispatchContext {
  profiles: readonly AgentProfile[];
  /** Live availability from the Intelligence Core. Missing agents count as "unknown", not free. */
  lines?: readonly AgentLine[];
  tasks: readonly StoredTask[];
  now: number;
}

/** Open Task Center tasks each agent holds. */
export function workload(tasks: readonly StoredTask[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const t of tasks) if (t.agentId && OPEN.has(t.status)) m.set(t.agentId, (m.get(t.agentId) ?? 0) + 1);
  return m;
}

/** Completed and failed tasks per agent in the history window, from the Task Center's own records. */
export function history(tasks: readonly StoredTask[], now: number): Map<string, { completed: number; failed: number }> {
  const m = new Map<string, { completed: number; failed: number }>();
  for (const t of tasks) {
    if (!t.agentId || (t.status !== "completed" && t.status !== "failed")) continue;
    if (now - Date.parse(t.completedAt ?? t.updatedAt) > HISTORY_DAYS * DAY) continue;
    const h = m.get(t.agentId) ?? { completed: 0, failed: 0 };
    if (t.status === "completed") h.completed++;
    else h.failed++;
    m.set(t.agentId, h);
  }
  return m;
}

function skill(p: AgentProfile, terms: Set<string>): Factor {
  const hits = new Set<string>();
  for (const c of p.capabilities) for (const w of words(c)) if (terms.has(w)) hits.add(w);
  if (!p.capabilities.length) return { label: "Skills", points: 0, note: "Declares no capabilities in the catalog" };
  if (!hits.size) return { label: "Skills", points: 0, note: "No declared capability matches" };
  const pts = Math.min(12, hits.size * 3);
  return { label: "Skills", points: pts, note: `Declares ${[...hits].slice(0, 4).join(", ")}` };
}

function availability(line: AgentLine | undefined, status: AgentProfile["status"]): Factor {
  if (status === "paused") return { label: "Availability", points: -3, note: "Paused in the catalog; it won't run until switched on" };
  if (!line || line.status === "unknown") return { label: "Availability", points: 0, note: "Not known" };
  if (line.working) return { label: "Availability", points: -1, note: line.assignment ? `Working on ${line.assignment}` : "Working now" };
  if (line.status === "failed") return { label: "Availability", points: -2, note: "Its last run failed" };
  if (line.available) return { label: "Availability", points: 2, note: "Ready now" };
  return { label: "Availability", points: 0, note: line.status };
}

function load(n: number): Factor {
  if (!n) return { label: "Workload", points: 0, note: "No open tasks" };
  return { label: "Workload", points: -2 * Math.min(n, 4), note: `${n} open task${n === 1 ? "" : "s"}` };
}

function track(h: { completed: number; failed: number } | undefined): Factor {
  if (!h || h.completed + h.failed === 0) return { label: "History", points: 0, note: "No history" };
  const pts = Math.max(-4, Math.min(4, h.completed - 2 * h.failed));
  return { label: "History", points: pts, note: `${h.completed} done, ${h.failed} failed in ${HISTORY_DAYS} days` };
}

/** Why an agent can't lead this work, or null when it can. */
export function eligibility(p: AgentProfile, req: DispatchRequest, tasks: readonly StoredTask[]): string | null {
  if (p.unavailable) return p.unavailable;
  if (req.exclude?.includes(p.id)) return "Ruled out for this work (it failed it or was excluded).";
  const missing = (req.tools ?? []).filter((t) => !(AGENT_GRANTS[p.id] ?? []).includes(t));
  if (missing.length) return `Not granted ${missing.map((t) => capability(t)?.name ?? t).join(", ")}.`;
  const title = norm(req.title);
  const dup = tasks.find((t) => t.id !== req.taskId && t.agentId === p.id && OPEN.has(t.status) && norm(t.title) === title);
  if (dup) return `Already has this task open (${dup.id}).`;
  return null;
}

function score(p: AgentProfile, req: DispatchRequest, ctx: DispatchContext, terms: Set<string>, loads: Map<string, number>, hist: ReturnType<typeof history>): Candidate {
  const line = ctx.lines?.find((l) => l.id === p.id);
  const factors: Factor[] = [skill(p, terms)];
  if (req.buildingId) factors.push(p.buildingId === req.buildingId ? { label: "Building", points: 3, note: `Works in ${p.buildingName}` } : { label: "Building", points: 0, note: `Works in ${p.buildingName}` });
  if (req.tools?.length) factors.push({ label: "Tools", points: 2, note: "Granted every tool the work needs" });
  factors.push(availability(line, p.status), load(loads.get(p.id) ?? 0), track(hist.get(p.id)));
  return { agentId: p.id, name: p.name, buildingId: p.buildingId, buildingName: p.buildingName, score: factors.reduce((s, f) => s + f.points, 0), factors };
}

const relevant = (c: Candidate) => c.factors.some((f) => (f.label === "Skills" || f.label === "Building" || f.label === "Tools") && f.points > 0);

/**
 * Ranks every agent for the work. Ties go to the id that sorts first, so the same input always
 * gives the same plan. An agent only leads when something about the work matches it (skills,
 * building or tools); being idle alone is never a reason.
 */
export function dispatch(req: DispatchRequest, ctx: DispatchContext): DispatchPlan {
  const terms = new Set(words(`${req.title} ${req.description ?? ""}`));
  const loads = workload(ctx.tasks);
  const hist = history(ctx.tasks, ctx.now);
  const refused: Refusal[] = [];
  const candidates: Candidate[] = [];
  for (const p of [...ctx.profiles].sort((a, b) => a.id.localeCompare(b.id))) {
    if (p.status === "retired") continue;
    const why = eligibility(p, req, ctx.tasks);
    if (why) refused.push({ agentId: p.id, name: p.name, reason: why });
    else candidates.push(score(p, req, ctx, terms, loads, hist));
  }
  candidates.sort((a, b) => b.score - a.score || a.agentId.localeCompare(b.agentId));
  const fits = candidates.filter(relevant);
  const lead = fits[0] ?? null;
  const cats = req.categories ?? [];
  const approval = cats.length ? `Waits for Khaneil's approval before it starts (${cats.map((c) => CATEGORY_LABEL[c]).join(", ")}).` : null;

  let support: Candidate[] = [];
  let reviewer: Candidate | null = null;
  if (lead && req.team) {
    const isReviewer = (c: Candidate) => (AGENT_GRANTS[c.agentId] ?? []).some((t) => REVIEW_TOOLS.has(t)) || ctx.profiles.find((p) => p.id === c.agentId)?.capabilities.some((x) => REVIEW_WORDS.test(x));
    // The reviewer is never the lead: nobody passes their own work.
    reviewer = candidates.find((c) => c.agentId !== lead.agentId && isReviewer(c)) ?? null;
    support = fits.filter((c) => c.agentId !== lead.agentId && c.agentId !== reviewer?.agentId && c.score >= lead.score / 2).slice(0, 2);
  }
  const mode: DispatchMode = !req.team || !support.length ? "single" : (req.order ?? "parallel");

  const human = lead
    ? null
    : candidates.length
      ? "No agent's skills, building or tools match this work. Khaneil assigns it by hand or adds the capability to an agent's manifest."
      : "No agent can take this work right now. Khaneil decides who does it.";
  const summary = lead
    ? `${lead.name} leads (score ${lead.score}: ${lead.factors
        .filter((f) => f.points !== 0)
        .map((f) => f.note.toLowerCase())
        .join("; ") || "best match"}).${support.length ? ` Support: ${support.map((s) => s.name).join(", ")}.` : ""}${reviewer ? ` Review: ${reviewer.name}.` : ""}`
    : human!;
  return { lead, support, reviewer, mode, candidates, refused, human, approval, summary };
}

/** The dispatch request for a Task Center task. */
export function requestForTask(t: StoredTask): DispatchRequest {
  return { title: t.title, description: `${t.description} ${t.objective ?? ""}`, buildingId: t.buildingId, categories: t.categories, taskId: t.id };
}

/**
 * After a failure: dispatch again without the agent that failed. When nobody else fits, the plan
 * says Khaneil has to step in instead of handing the work back to the same agent.
 */
export function reassignAfterFailure(t: StoredTask, ctx: DispatchContext): DispatchPlan {
  const req = requestForTask(t);
  return dispatch({ ...req, exclude: [...(req.exclude ?? []), ...(t.agentId ? [t.agentId] : [])] }, ctx);
}

/** Tasks that need a dispatch decision: queued without an agent, or failed. */
export function needsDispatch(tasks: readonly StoredTask[]): StoredTask[] {
  return tasks.filter((t) => (t.status === "queued" && !t.agentId) || t.status === "failed").sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** The plan for a task needing dispatch: a failed task is reassigned, a queued one is routed. */
export function planFor(t: StoredTask, ctx: DispatchContext): DispatchPlan {
  return t.status === "failed" ? reassignAfterFailure(t, ctx) : dispatch(requestForTask(t), ctx);
}
