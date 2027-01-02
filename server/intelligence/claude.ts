// Claude called by the site itself (Khaneil's card 2026-12-21: Samuel and Margaret use Claude on the Oracle
// worker, a few cents a run). The key is the Pages secret ANTHROPIC_API_KEY: the worker, n8n and the Macs
// never hold it. Every call goes through the gateway first (reserve): the provider switch
// (INTELLIGENCE_ANTHROPIC), the emergency stop, the agent's grant and monthly share, the provider's Atlas
// stop, the run's call limit and the call's worst-case cost. The answer is closed with report(), so the
// spend shows in the API Usage tab and counts against the budgets. Fails closed on any missing piece.

import { reserve, report, type GatewayEnv, type ReserveRequest } from "./gateway";
import { costUsd, PROVIDER_MODELS, type ModelSlot } from "../../src/intelligence/providers";

export interface ClaudeEnv extends GatewayEnv {
  /** Anthropic API key for the site's own Claude calls. Set as a Pages secret; never sent anywhere else. */
  ANTHROPIC_API_KEY?: string;
}

export const ANTHROPIC_API = "https://api.anthropic.com/v1/messages";
const TIMEOUT_MS = 120_000;

export interface ClaudeAsk {
  agent: string;
  runId: string;
  call: number;
  taskType: ReserveRequest["taskType"];
  complexity: "low" | "medium" | "high";
  /** Fixed instructions, written by the site. */
  system: string;
  /** The data, fenced by the caller. */
  user: string;
  maxOutputTokens: number;
  /** false = a dry run: every check runs, nothing is sent to Anthropic and nothing is spent. */
  live: boolean;
  /** What the data is (default public). Internal: Khaneil's own material, such as a book he studies; never confidential. */
  sensitivity?: "public" | "internal";
}

export type ClaudeAnswer =
  | { ok: true; text: string; model: string; logId: string; inputTokens: number; outputTokens: number; costUsd: number }
  | { ok: false; state: "refused" | "dry_run" | "failed"; reason: string; logId?: string; /** Spent anyway, e.g. on an answer cut off at the output limit. */ costUsd?: number };

const estimate = (s: string) => Math.ceil(s.length / 3.5);

/**
 * Every site Claude call is one short JSON answer with a small output ceiling. Current models think by default
 * when the request leaves `thinking` out (Haiku 5.5 runs adaptive thinking at effort medium), and thinking
 * tokens count against max_tokens. That is why ATLAS-023 (2026-12-31 06:40Z) stopped at exactly 1,000 output
 * tokens on a reply asked to stay under 350 words. Haiku 5.5 accepts thinking off at effort high or below;
 * Sonnet 5.5 and Opus 5.5 refuse thinking off, so they get the lowest effort instead.
 */
export function reasoningShape(model: string): { thinking?: { type: "disabled" }; output_config?: { effort: "low" } } {
  return /^claude-haiku-5-5/.test(model) ? { thinking: { type: "disabled" } } : { output_config: { effort: "low" } };
}

export const claudeKey = (env: ClaudeEnv) => (env.ANTHROPIC_API_KEY ?? "").trim() || null;

export async function askClaude(env: ClaudeEnv, a: ClaudeAsk, fetcher: typeof fetch = fetch, now = Date.now()): Promise<ClaudeAnswer> {
  if (!env.LIVE) return { ok: false, state: "refused", reason: "The site's database isn't bound, so no Claude call can be checked." };
  if (a.live && !claudeKey(env)) return { ok: false, state: "refused", reason: "The site has no Anthropic key yet (Pages secret ANTHROPIC_API_KEY)." };
  const r = await reserve(env, {
    agent: a.agent, mode: "independent", taskType: a.taskType, complexity: a.complexity, sensitivity: a.sensitivity ?? "public", runId: a.runId, call: a.call,
    estInputTokens: estimate(a.system) + estimate(a.user), maxOutputTokens: a.maxOutputTokens, searches: 0, provider: "anthropic", live: a.live,
  }, now);
  if (!r.allow) return { ok: false, state: "refused", reason: r.reason, logId: r.id };
  if (r.provider !== "anthropic") return { ok: false, state: "refused", reason: `The gateway picked ${r.provider}; this call is Claude only.`, logId: r.id };
  if (!a.live) {
    await report(env, { id: r.id, outcome: "failed", inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, searches: 0, attempts: 1, error: "dry_run", memoryIds: [] }, now);
    return { ok: false, state: "dry_run", reason: `Dry run: ${r.model} would answer, at most $${r.estUsd.toFixed(4)}.`, logId: r.id };
  }

  let attempts = 0;
  let last = "";
  while (attempts <= r.retries) {
    attempts++;
    try {
      const res = await fetcher(ANTHROPIC_API, {
        method: "POST",
        headers: { "x-api-key": claudeKey(env)!, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model: r.model, max_tokens: r.maxOutputTokens, ...reasoningShape(r.model), system: a.system, messages: [{ role: "user", content: a.user }] }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.status === 429 || res.status >= 500) {
        last = `anthropic_${res.status}`;
        if (attempts <= r.retries) await new Promise((ok) => setTimeout(ok, r.retryWaitMs));
        continue;
      }
      const body = (await res.json().catch(() => null)) as { content?: { type: string; text?: string }[]; model?: string; usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number }; stop_reason?: string; error?: { type?: string } } | null;
      if (!res.ok || !body) {
        last = `anthropic_${res.status}${body?.error?.type ? `_${body.error.type}` : ""}`;
        break;
      }
      const inputTokens = Number(body.usage?.input_tokens ?? 0);
      const outputTokens = Number(body.usage?.output_tokens ?? 0);
      const cached = Math.min(Number(body.usage?.cache_read_input_tokens ?? 0), inputTokens);
      const text = (body.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("").trim();
      const truncated = body.stop_reason === "max_tokens";
      const slot = r.slot as ModelSlot;
      await report(env, { id: r.id, outcome: text && !truncated ? "done" : "failed", model: body.model ?? r.model, inputTokens, cachedInputTokens: cached, outputTokens, searches: 0, attempts, error: truncated ? "truncated" : text ? undefined : "empty", memoryIds: [] }, now);
      if (truncated) return { ok: false, state: "failed", reason: "Claude's answer was cut off at the output limit.", logId: r.id, costUsd: costUsd(PROVIDER_MODELS.anthropic[slot], inputTokens, outputTokens, cached, 0) };
      if (!text) return { ok: false, state: "failed", reason: "Claude answered with no text.", logId: r.id };
      return { ok: true, text, model: body.model ?? r.model, logId: r.id, inputTokens, outputTokens, costUsd: costUsd(PROVIDER_MODELS.anthropic[slot], inputTokens, outputTokens, cached, 0) };
    } catch (e) {
      last = e instanceof Error && e.name === "TimeoutError" ? "timeout" : "network";
    }
  }
  await report(env, { id: r.id, outcome: "failed", inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, searches: 0, attempts: Math.min(attempts, r.retries + 1), error: last || "failed", memoryIds: [] }, now);
  return { ok: false, state: "failed", reason: `Claude couldn't be reached (${last || "failed"}).`, logId: r.id };
}
