// Executive Intelligence Director: the one bounded model call in mission planning, sent to the n8n
// draft "Atlas · Director Planner" (aBSaGBj7FOq8oV5T, webhook atlas-director-plan) with the bridge key.
// The workflow pins the model (Claude Haiku) and the output limit; this side builds the prompt, reads
// the answer strictly (src/missions/modelPlan.ts) and falls back to the rules on anything unexpected.
// Off unless the site sets ATLAS_DIRECTOR_MODEL_PLANNING=true, and a 404 (workflow not published)
// is a quiet fall back, so nothing changes until Khaneil publishes the workflow and sets the switch.

import { modelPlanningOn, parsePlanSuggestion, plannerPrompt, type PlanSuggestion } from "../../src/missions/modelPlan";
import { longEnough, postN8nWebhook, type N8nWebhookEnv } from "../n8nWebhook";

export const DIRECTOR_PLAN_PATH = "atlas-director-plan";
export const DIRECTOR_PLAN_TIMEOUT_MS = 30_000;

export interface DirectorPlanEnv extends N8nWebhookEnv {
  ATLAS_DIRECTOR_MODEL_PLANNING?: string;
}

export interface PlanUsage {
  model: string;
  modelCalls: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export type SuggestionResult =
  | { state: "off" }
  | { state: "used"; suggestion: PlanSuggestion; dropped: string[]; usage: PlanUsage | null; executionId: string | null }
  | { state: "fell_back"; reason: string; usage: PlanUsage | null; executionId: string | null };

function usageOf(v: unknown): PlanUsage | null {
  if (!v || typeof v !== "object") return null;
  const u = v as Record<string, unknown>;
  const n = (x: unknown, max: number) => (typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= max ? x : 0);
  return {
    model: typeof u.model === "string" ? u.model.slice(0, 60) : "unknown",
    modelCalls: n(u.modelCalls, 5),
    inputTokens: Math.round(n(u.inputTokens, 1_000_000)),
    outputTokens: Math.round(n(u.outputTokens, 1_000_000)),
    costUsd: n(u.costUsd, 10),
  };
}

/** Asks for one plan suggestion. Never throws; anything but a clean answer is a fall back to the rules. */
export async function suggestPlan(env: DirectorPlanEnv, objective: string, idempotencyKey: string, fetcher: typeof fetch = fetch): Promise<SuggestionResult> {
  if (!modelPlanningOn(env) || !longEnough(env.N8N_BRIDGE_TOKEN)) return { state: "off" };
  const { system, user } = plannerPrompt(objective);
  let body: Record<string, unknown>;
  try {
    const r = await postN8nWebhook(env, DIRECTOR_PLAN_PATH, { contract: "ATLAS_DIRECTOR_PLAN", version: 1, idempotencyKey, system, user }, { idempotencyKey, timeoutMs: DIRECTOR_PLAN_TIMEOUT_MS }, fetcher);
    if (!r.ok) return { state: "fell_back", reason: r.status === 404 ? "The Director Planner workflow isn't published." : `n8n answered ${r.status}.`, usage: null, executionId: null };
    body = ((await r.json().catch(() => null)) as Record<string, unknown> | null) ?? {};
  } catch (e) {
    return { state: "fell_back", reason: `No answer from n8n: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300), usage: null, executionId: null };
  }
  const usage = usageOf(body.usage);
  const executionId = typeof body.executionId === "string" ? body.executionId.slice(0, 40) : null;
  if (body.ok !== true) return { state: "fell_back", reason: typeof body.error === "string" ? body.error.slice(0, 300) : "The planner didn't answer.", usage, executionId };
  const parsed = parsePlanSuggestion(typeof body.text === "string" ? body.text : "");
  if (!parsed.ok) return { state: "fell_back", reason: parsed.reason, usage, executionId };
  return { state: "used", suggestion: parsed.value, dropped: parsed.dropped, usage, executionId };
}

/** One line for the mission's event log (500 characters at most). */
export function suggestionEvent(r: Exclude<SuggestionResult, { state: "off" }>): string {
  return JSON.stringify({
    state: r.state,
    ...(r.state === "used" ? { work: r.suggestion.work, classification: r.suggestion.classification, dropped: r.dropped.slice(0, 5) } : { reason: r.reason.slice(0, 160) }),
    usage: r.usage,
    execution_id: r.executionId,
  }).slice(0, 500);
}
