// A crew call answered by Claude instead of Gemini (Khaneil's card 2026-12-30, "Crews: Claude first, Gemini
// backup"). Same request, same data rules and same answer checks as Gemini's infer(): the context must be
// public pages or Atlas-computed counts the agent may send, nothing that looks personal or secret, and the
// answer must match the requested JSON shape. The call itself goes through askClaude, so the gateway's
// grant (intelligence.reason), switch, emergency stop, the agent's monthly Claude share, the Atlas stop and
// the call cap all apply, and the cost shows in API Usage.

import { askClaude, type ClaudeEnv } from "./claude";
import { inferUserText, MAX_OUTPUT, resolveContext, sensitiveFindings, SYSTEM_RULES, type InferRequest, type ResolvedContext } from "./gemini";
import { evidenceRefs, GEMINI_SCHEMAS, validateSchema } from "./geminiSchemas";
import { GEMINI_PILOT } from "../../src/intelligence/providers";
import { readAgentConfig } from "./agentConfigStore";

/** Output tokens Claude may use for one crew answer (the gateway caps it again by the agent's limits). */
/**
 * Claude gets the same output room as Gemini for the crew call's slot. A flat 2,000 cut off Andre's last
 * investigation step (an "advanced" call) on ATLAS-021, 2026-12-31 03:05Z, three times.
 */
export const claudeCrewMaxOutput = (slot: InferRequest["slot"]) => MAX_OUTPUT[slot];

export type ClaudeInferAnswer =
  | { status: "done"; id: string; model: string; answer: unknown; unsupportedCitations: string[]; usage: { inputTokens: number; outputTokens: number; costUsd: number } }
  | { status: "refused" | "failed" | "dry_run"; reason: string; id?: string; costUsd: number };

/** Claude's text as JSON: the object itself, or one inside a ```json fence. */
export function parseJsonAnswer(text: string): unknown {
  const t = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(t);
  const body = fenced ? fenced[1] : t;
  try {
    return JSON.parse(body);
  } catch {
    const a = body.indexOf("{");
    const b = body.lastIndexOf("}");
    if (a < 0 || b <= a) return undefined;
    try {
      return JSON.parse(body.slice(a, b + 1));
    } catch {
      return undefined;
    }
  }
}

export function claudeSystem(schema: string): string {
  return `${SYSTEM_RULES}\nAnswer with one JSON object, and nothing else, that matches this JSON Schema:\n${JSON.stringify(GEMINI_SCHEMAS[schema])}`;
}

/** A fetcher whose calls also stop when `signal` does (the crew call's time budget). */
export function withSignal(f: typeof fetch, signal?: AbortSignal): typeof fetch {
  if (!signal) return f;
  return ((input: RequestInfo | URL, init?: RequestInit) => f(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, signal]) : signal })) as typeof fetch;
}

export async function claudeInfer(env: ClaudeEnv, r: InferRequest, runId: string, deps: { fetcher?: typeof fetch; signal?: AbortSignal } = {}, now = Date.now()): Promise<ClaudeInferAnswer> {
  const no = (reason: string): ClaudeInferAnswer => ({ status: "refused", reason, costUsd: 0 });
  if (!env.LIVE) return no("The site's database isn't bound, so no Claude call can be checked.");
  // Khaneil's saved AI setting for the agent (ATLAS-CTRL-001) wins: "No AI" or "Free only" never reaches Claude.
  let policy: string | undefined;
  try {
    policy = (await readAgentConfig(env.LIVE, r.agent)).config.policy;
  } catch {
    return no("Atlas couldn't read this agent's saved AI setting, so Claude wasn't asked.");
  }
  if (policy === "no_ai" || policy === "free_only") return no(`${r.agent}'s saved AI setting is ${policy === "no_ai" ? "No AI" : "Free only"}, so Claude isn't asked.`);
  if (policy === "manual") {
    const m = (await readAgentConfig(env.LIVE, r.agent)).config.manual;
    if (m && m.provider !== "anthropic") return no(`${r.agent}'s saved AI setting names ${m.provider} only, so Claude isn't asked.`);
  }
  if (!GEMINI_SCHEMAS[r.schema]) return no(`Unknown answer shape ${r.schema}.`);
  // The data class decided for each crew agent (GEMINI_PILOT maxClass) holds for Claude too.
  if (r.context.some((c) => c.kind === "aggregate") && GEMINI_PILOT[r.agent]?.maxClass !== "aggregate") return no(`${r.agent} may send only public pages, not Atlas's record counts.`);
  if (r.context.some((c) => c.kind === "memory")) return no("Crew calls don't send memory items.");
  const rc = await resolveContext(r.context, async () => []);
  if (!rc.ok) return no(rc.reason);
  const resolved: ResolvedContext[] = rc.items;
  for (const [label, text] of [["objective", r.objective], ["instructions", r.instructions], ...resolved.map((c) => [c.id, c.text] as const)] as const) {
    const hits = sensitiveFindings(text);
    if (hits.length) return no(`The ${label} looks like it holds ${hits.join(", ")}, so it isn't sent.`);
  }

  const a = await askClaude(env, {
    agent: r.agent, runId, call: 1, taskType: "research", complexity: "low",
    system: claudeSystem(r.schema), user: inferUserText(r, resolved), maxOutputTokens: claudeCrewMaxOutput(r.slot), live: r.live,
  }, withSignal(deps.fetcher ?? fetch, deps.signal), now);
  if (!a.ok) return { status: a.state, reason: a.reason, id: a.logId, costUsd: a.costUsd !== undefined && Number.isFinite(a.costUsd) ? a.costUsd : 0 };

  const spent = Number.isFinite(a.costUsd) ? a.costUsd : 0;
  const data = parseJsonAnswer(a.text);
  if (data === undefined) return { status: "failed", reason: "Claude's answer wasn't JSON.", id: a.logId, costUsd: spent };
  const problems = validateSchema(GEMINI_SCHEMAS[r.schema], data);
  if (problems.length) return { status: "failed", reason: `Claude's answer didn't match ${r.schema}: ${problems.slice(0, 3).join("; ")}`, id: a.logId, costUsd: spent };
  if (sensitiveFindings(a.text).length) return { status: "failed", reason: "Claude's answer held something that looks personal or secret, so it was dropped.", id: a.logId, costUsd: spent };
  const known = new Set(resolved.map((c) => c.id));
  const unsupported = [...new Set(evidenceRefs(data).filter((x) => !known.has(x.sourceId)).map((x) => x.sourceId))];
  return { status: "done", id: a.logId, model: a.model, answer: data, unsupportedCitations: unsupported, usage: { inputTokens: a.inputTokens, outputTokens: a.outputTokens, costUsd: spent } };
}
