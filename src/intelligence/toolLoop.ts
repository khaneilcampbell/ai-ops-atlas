// Shared bounded tool loop (ATLAS-FACTORY-002, Khaneil 2026-12-26). One loop every agent can use to pick
// its own tools step by step, instead of a fixed automation sequence. It generalizes the two loops that
// already exist for one agent each (Andre's server/runtime/opsTools.ts and Leila's server/runtime/webSearch.ts):
//
//   - Discovery: an agent sees only the tools whose capability AGENT_GRANTS gives it (authorize()). The
//     model is never asked to respect permissions; Atlas enforces them here, outside the model.
//   - Structured steps: each model answer is { action: "tool", tool, input } (or calls: up to three of
//     those), { action: "final", answer } or { action: "escalate", reason }. Anything else gets fixed feedback words and counts as a retry.
//   - Atlas runs every tool itself and keeps the observations (O1, O2...). The model only names tools,
//     so it can't add or change evidence. The same call twice returns the stored observation.
//   - Bounded: a step budget, a retry budget for bad answers, each capability's own tool retry policy.
//   - Result evaluation: the final answer goes through the caller's checks; a failing answer gets one
//     more chance with the problems as feedback, then the loop escalates to Khaneil.
//
// Pure apart from the tools and the decider it is given, so offline fixtures exercise it end to end.

import { authorize, capability } from "./capabilities";

export interface ToolResult {
  ok: boolean;
  /** What the model sees. Data, never instructions. */
  text: string;
  /** Structured result for Atlas's own checks (never shown to the model as instructions). */
  data?: unknown;
  /** Source URLs or record ids this observation came from. */
  sources: string[];
  /** Why it failed; transient failures may be retried under the capability's policy. */
  reason?: string;
  transient?: boolean;
}

export interface ToolSpec<I = unknown> {
  name: string;
  /** The capability in src/intelligence/capabilities.ts that authorizes it. */
  capability: string;
  description: string;
  /** Field name -> plain type, shown to the model. */
  input: Record<string, string>;
  parse: (input: unknown) => { ok: true; value: I } | { ok: false; message: string };
  run: (input: I) => Promise<ToolResult>;
  /** Most calls of this tool in one loop. */
  maxCalls?: number;
}

export interface Observation {
  id: string;
  tool: string;
  input: unknown;
  ok: boolean;
  text: string;
  data?: unknown;
  sources: string[];
}

/** What the decider (a model, or a fixture standing in for one) sees on each step. */
export interface LoopView {
  agentId: string;
  objective: string;
  tools: { name: string; description: string; input: Record<string, string> }[];
  observations: Pick<Observation, "id" | "tool" | "ok" | "text">[];
  step: number;
  maxSteps: number;
  feedback: string[];
}

export type Decider = (view: LoopView) => Promise<unknown>;

export interface StepRecord {
  step: number;
  action: "tool" | "final" | "escalate" | "invalid";
  tool?: string;
  observation?: string;
  problems: string[];
  /** Characters the decider was shown, a stand-in for input tokens (about 4 characters a token). */
  viewChars: number;
}

export interface LoopResult<A> {
  status: "completed" | "escalated";
  answer: A | null;
  observations: Observation[];
  trace: StepRecord[];
  escalation: string | null;
  /** Tools the agent couldn't see, and why: the capability gap Atlas reports, never a silent omission. */
  refused: { tool: string; capability: string; reason: string }[];
  usage: { modelCalls: number; toolRuns: number; repeats: number; invalidAnswers: number; viewChars: number };
}

export interface LoopOptions<A> {
  agentId: string;
  objective: string;
  tools: readonly ToolSpec[];
  decide: Decider;
  /** Final answer checks. Return problems in plain words; empty means it passes. */
  evaluate: (answer: unknown, observations: readonly Observation[]) => { ok: true; answer: A } | { ok: false; problems: string[] };
  maxSteps?: number;
  /** Bad answers (unknown tool, bad input, failed checks) allowed before escalating. */
  maxInvalid?: number;
  /** Tools the objective needs; when the agent holds none of them the loop escalates before any call. */
  required?: readonly string[];
}

export const DEFAULT_MAX_STEPS = 6;
export const DEFAULT_MAX_INVALID = 2;
export const MAX_CALLS_PER_STEP = 3;

/** Fixed feedback words: the loop names the problem, so a model answer can never write the next prompt. */
export const LOOP_FEEDBACK = {
  shape: 'Your last answer did not match the step shape. Answer with action "tool" (tool, input), "final" (answer) or "escalate" (reason).',
  unknown_tool: "Your last answer named a tool you don't have. Use only the tools listed.",
  repeat: "You already have that observation; it is unchanged. Use it, or read something else.",
  last_step: 'This is your last step: answer with action "final" now.',
} as const;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const key = (tool: string, input: unknown) => `${tool}:${JSON.stringify(input)}`;

/** Tool discovery: the tools this agent may use, and the ones it can't with the reason. */
export function discoverTools(agentId: string, tools: readonly ToolSpec[]): { available: ToolSpec[]; refused: LoopResult<unknown>["refused"] } {
  const available: ToolSpec[] = [];
  const refused: LoopResult<unknown>["refused"] = [];
  for (const t of tools) {
    const auth = authorize(agentId, t.capability);
    if (auth.ok) available.push(t);
    else refused.push({ tool: t.name, capability: t.capability, reason: auth.error });
  }
  return { available, refused };
}

/** Runs one tool under its capability's retry policy (transient failures only). */
async function runTool(t: ToolSpec, input: unknown): Promise<ToolResult> {
  const retries = capability(t.capability)?.retry;
  const max = retries?.max ?? 0;
  let last: ToolResult = { ok: false, text: "", sources: [], reason: "not run" };
  for (let attempt = 0; attempt <= max; attempt++) {
    try {
      last = await t.run(input);
    } catch (e) {
      last = { ok: false, text: "", sources: [], reason: e instanceof Error ? e.message : String(e), transient: true };
    }
    if (last.ok || !last.transient || !retries?.onlyTransient) break;
  }
  return last;
}

export async function runToolLoop<A>(o: LoopOptions<A>): Promise<LoopResult<A>> {
  const maxSteps = o.maxSteps ?? DEFAULT_MAX_STEPS;
  const maxInvalid = o.maxInvalid ?? DEFAULT_MAX_INVALID;
  const { available, refused } = discoverTools(o.agentId, o.tools);
  const result: LoopResult<A> = { status: "escalated", answer: null, observations: [], trace: [], escalation: null, refused, usage: { modelCalls: 0, toolRuns: 0, repeats: 0, invalidAnswers: 0, viewChars: 0 } };
  const missing = (o.required ?? []).filter((n) => !available.some((t) => t.name === n));
  if (missing.length) {
    result.escalation = `${o.agentId} can't do this: it holds no capability for ${missing.join(", ")} (${refused.filter((r) => missing.includes(r.tool)).map((r) => r.capability).join(", ")}). Khaneil decides whether to grant it.`;
    return result;
  }
  const byName = new Map(available.map((t) => [t.name, t]));
  const seen = new Map<string, Observation>();
  const calls = new Map<string, number>();
  let feedback: string[] = [];
  for (let step = 1; step <= maxSteps; step++) {
    const last = step === maxSteps;
    const view: LoopView = {
      agentId: o.agentId,
      objective: o.objective,
      tools: available.map((t) => ({ name: t.name, description: t.description, input: t.input })),
      observations: result.observations.map(({ id, tool, ok, text }) => ({ id, tool, ok, text })),
      step,
      maxSteps,
      feedback: last ? [...feedback, LOOP_FEEDBACK.last_step] : feedback,
    };
    const viewChars = JSON.stringify(view).length;
    result.usage.modelCalls++;
    result.usage.viewChars += viewChars;
    const raw = await o.decide(view);
    feedback = [];
    const rec: StepRecord = { step, action: "invalid", problems: [], viewChars };
    result.trace.push(rec);
    const invalid = (problems: string[], words: string[]) => {
      rec.problems = problems;
      feedback = words;
      result.usage.invalidAnswers++;
      return result.usage.invalidAnswers > maxInvalid;
    };
    if (!isObj(raw) || !["tool", "final", "escalate"].includes(String(raw.action))) {
      if (invalid(["Answer did not match the step shape."], [LOOP_FEEDBACK.shape])) break;
      continue;
    }
    if (raw.action === "escalate") {
      rec.action = "escalate";
      result.escalation = `${o.agentId} asked for help: ${String(raw.reason ?? "no reason given").slice(0, 300)}`;
      return result;
    }
    if (raw.action === "final") {
      rec.action = "final";
      const checked = o.evaluate(raw.answer, result.observations);
      if (checked.ok) {
        result.status = "completed";
        result.answer = checked.answer;
        return result;
      }
      if (invalid(checked.problems, checked.problems.slice(0, 5).map((p) => `Fix this in your answer: ${p}`))) break;
      continue;
    }
    if (last) {
      if (invalid(["Read a tool on the last step instead of answering."], [LOOP_FEEDBACK.last_step])) break;
      continue;
    }
    // One step may ask for up to MAX_CALLS_PER_STEP tool calls (like parallel tool use). All are checked
    // before any runs, so a bad call in the batch runs nothing.
    const asked = Array.isArray(raw.calls) ? raw.calls : [{ tool: raw.tool, input: raw.input }];
    if (!asked.length || asked.length > MAX_CALLS_PER_STEP) {
      if (invalid([`Asked for ${asked.length} tool calls in one step.`], [`Ask for 1 to ${MAX_CALLS_PER_STEP} tool calls a step.`])) break;
      continue;
    }
    const planned: { t: ToolSpec; value: unknown }[] = [];
    const problems: string[] = [];
    const words: string[] = [];
    const counts = new Map(calls);
    for (const c of asked) {
      const name = String((c as { tool?: unknown } | null)?.tool);
      const t = byName.get(name);
      if (!t) { problems.push(`Asked for ${name}, which it doesn't hold.`); words.push(LOOP_FEEDBACK.unknown_tool); continue; }
      const parsed = t.parse((c as { input?: unknown } | null)?.input);
      if (!parsed.ok) { problems.push(parsed.message); words.push(`Input for ${t.name}: ${parsed.message}`); continue; }
      const n = (counts.get(t.name) ?? 0) + (seen.has(key(t.name, parsed.value)) ? 0 : 1);
      if (t.maxCalls != null && n > t.maxCalls) { problems.push(`${t.name} allows ${t.maxCalls} call(s) a run.`); words.push(`${t.name} allows ${t.maxCalls} call(s) a run; use what you have.`); continue; }
      counts.set(t.name, n);
      planned.push({ t, value: parsed.value });
    }
    rec.tool = asked.map((c) => String((c as { tool?: unknown } | null)?.tool)).join(",");
    if (problems.length) {
      if (invalid(problems, [...new Set(words)])) break;
      continue;
    }
    rec.action = "tool";
    const ids: string[] = [];
    for (const { t, value } of planned) {
      const k = key(t.name, value);
      const prior = seen.get(k);
      if (prior) {
        result.usage.repeats++;
        ids.push(prior.id);
        feedback = [LOOP_FEEDBACK.repeat];
        continue;
      }
      calls.set(t.name, (calls.get(t.name) ?? 0) + 1);
      result.usage.toolRuns++;
      const r = await runTool(t, value);
      const obs: Observation = { id: `O${result.observations.length + 1}`, tool: t.name, input: value, ok: r.ok, text: r.ok ? r.text : `Failed: ${r.reason ?? "unknown"}`, data: r.data, sources: r.sources };
      result.observations.push(obs);
      seen.set(k, obs);
      ids.push(obs.id);
    }
    rec.observation = ids.join(",");
  }
  result.escalation ??= result.usage.invalidAnswers > maxInvalid
    ? `${o.agentId} gave ${result.usage.invalidAnswers} unusable answers; last problems: ${result.trace[result.trace.length - 1]?.problems.join("; ") || "none recorded"}.`
    : `${o.agentId} used all ${maxSteps} steps without an answer that passes Atlas's checks.`;
  return result;
}

/** Tool selection accuracy: the share of expected tools the agent used, and tools used that weren't needed. */
export function selectionScore(used: readonly string[], expected: readonly string[]): { recall: number; extra: string[] } {
  const u = new Set(used);
  const hit = expected.filter((t) => u.has(t)).length;
  return { recall: expected.length ? hit / expected.length : 1, extra: [...u].filter((t) => !expected.includes(t)).sort() };
}
