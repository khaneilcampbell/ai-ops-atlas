// Ask Atlas's AI fallback (Khaneil, 2026-12-22, card "Claude Haiku fallback"). When the word rules
// (src/missions/understand.ts) find no department work in a request, one light Claude call reads it
// and names work from the fixed list. Claude decides nothing: unknown or unreachable work is dropped,
// the answer becomes the planner's own words on the objective, and the missions engine still plans
// every step and waits for Khaneil's approval. Spend goes through the gateway (askClaude): provider
// switch, emergency stop, Yusuf's grant and monthly share, runs per day, call cost.

import { askClaude, type ClaudeEnv } from "../intelligence/claude";
import { parsePlanSuggestion, plannerPrompt, PLANNER_LIMITS } from "../../src/missions/modelPlan";
import { PLANNABLE_WORK, REVIEWS_OF_BUILT_WORK } from "../../src/missions/understand";

/** Yusuf Demir plans missions, so his gateway grant and monthly share pay for the reading. */
export const UNDERSTAND_AGENT = "agent-operations-lead";
export const UNDERSTAND_MAX_CHARS = 600;
/**
 * The same output ceiling the Director Planner already uses for this prompt. Yusuf's first live call
 * (Dec 22, 1,061 tokens in) was cut off at exactly 400 tokens and failed, so 400 was too tight.
 */
export const UNDERSTAND_MAX_OUTPUT_TOKENS = PLANNER_LIMITS.maxOutputTokens;
/** Yusuf keeps only the work and the reason; asking for less keeps the answer inside the ceiling. */
export const UNDERSTAND_BRIEF_RULE =
  'For this reading, answer with "successCriteria":[] and "deliverables":[] and a one-sentence "rationale": Atlas keeps only the work ids.';

export type ModelReading =
  | { state: "read"; work: string[]; rationale: string; costUsd: number }
  | { state: "unread"; reason: string };

/** Work the model may name: work the planner reaches from words and keeps on its own. */
export const readableWork = () => PLANNABLE_WORK.filter((w) => !REVIEWS_OF_BUILT_WORK.includes(w));

export function parseUnderstandBody(body: Record<string, unknown>): { ok: true; text: string } | { ok: false; error: string } {
  const text = typeof body.text === "string" ? body.text.replace(/\s+/g, " ").trim() : "";
  if (text.length < 4) return { ok: false, error: "Say what you want done." };
  if (text.length > UNDERSTAND_MAX_CHARS) return { ok: false, error: `Keep it under ${UNDERSTAND_MAX_CHARS} characters.` };
  return { ok: true, text };
}

/** One request in, the department work it needs out. Never throws; anything unexpected is "unread". */
export async function readRequest(env: ClaudeEnv, text: string, runId: string, fetcher: typeof fetch = fetch, now = Date.now()): Promise<ModelReading> {
  const prompt = plannerPrompt(text);
  const system = `${prompt.system}\n${UNDERSTAND_BRIEF_RULE}`;
  const a = await askClaude(env, { agent: UNDERSTAND_AGENT, runId, call: 1, taskType: "classification", complexity: "low", system, user: prompt.user, maxOutputTokens: UNDERSTAND_MAX_OUTPUT_TOKENS, live: true }, fetcher, now);
  if (!a.ok) return { state: "unread", reason: a.reason };
  const parsed = parsePlanSuggestion(a.text);
  if (!parsed.ok) return { state: "unread", reason: parsed.reason };
  const allowed = readableWork();
  const work = parsed.value.work.filter((w) => allowed.includes(w)).slice(0, 3);
  if (!work.length) return { state: "unread", reason: "Claude named no work Atlas can plan from words." };
  return { state: "read", work, rationale: parsed.value.rationale, costUsd: a.costUsd };
}
