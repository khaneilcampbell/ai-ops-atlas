// "AI and cost" for a mission before Khaneil approves it (ATLAS-CTRL-001 Phase 4). Read from the code ceiling
// only (providers.ts): which AI each agent in the plan may use and the most it can cost. It never widens
// anything; an agent's saved setting (Intel → Cloud → Configure) can only narrow what is shown here.

import { AGENT_INTELLIGENCE, GEMINI_PILOT, type ProviderId } from "../intelligence/providers";
import { RUNTIME_ADAPTERS } from "./adapters";
import type { MissionPlan } from "./types";

const PROVIDER_NAME: Record<ProviderId, string> = { anthropic: "Claude", openai: "GPT", gemini: "Gemini free tier" };

/** A cloud job's own model route (adapters.ts providers), when it names one: it overrides the agent's list. */
const routeOf = (work?: string): readonly string[] | null => (work ? RUNTIME_ADAPTERS.find((a) => a.work === work)?.providers ?? null : null);

/**
 * The paid AI an agent would use through the gateway ("Claude, then GPT"), or null when it uses none. With `work`,
 * a cloud job that names its own route (Yusuf's executive assessment: Gemini free tier only) is judged by that route.
 */
export function paidAiOf(agentId: string, work?: string): string | null {
  const route = routeOf(work);
  const paid = (route ? (AGENT_INTELLIGENCE[agentId]?.providers ?? []).filter((p) => route.includes(p)) : AGENT_INTELLIGENCE[agentId]?.providers ?? []).filter((p) => p !== "gemini");
  return paid.length ? paid.map((p) => PROVIDER_NAME[p]).join(", then ") : null;
}

export interface AiPreviewRow {
  agentId: string;
  /** Plan steps this agent does. */
  steps: string[];
  /** "Gemini free tier", "Claude, then GPT", or "No AI". */
  ai: string;
  kind: "none" | "free" | "paid";
  /** The most this agent can spend with paid AI in a month (its gateway cap); 0 for free or none. */
  monthlyCapUsd: number;
  /** True when the agent can be set to free AI only (Configure). */
  configurable: boolean;
}

export interface AiPreview {
  rows: AiPreviewRow[];
  /** Sum of the paid agents' monthly caps: the most this mission's agents could spend this month on AI. */
  paidCapUsd: number;
  freeOnly: boolean;
}

export function aiPreview(plan: Pick<MissionPlan, "tasks"> | null | undefined): AiPreview | null {
  if (!plan?.tasks.length) return null;
  const byAgent = new Map<string, string[]>();
  const worksOf = new Map<string, string[]>();
  // Khaneil's own approval gates (agent "owner") use no AI and aren't an agent, so they aren't listed.
  for (const t of plan.tasks)
    if (t.agentId !== "owner") {
      byAgent.set(t.agentId, [...(byAgent.get(t.agentId) ?? []), t.title]);
      worksOf.set(t.agentId, [...(worksOf.get(t.agentId) ?? []), t.work]);
    }
  const rows: AiPreviewRow[] = [...byAgent].map(([agentId, steps]) => {
    const paid = AGENT_INTELLIGENCE[agentId];
    const free = GEMINI_PILOT[agentId];
    // Paid only where one of this plan's steps can reach a paid provider (a job with its own route counts its route).
    const paidProviders = (paid?.providers ?? []).filter((p) => p !== "gemini" && (worksOf.get(agentId) ?? [undefined]).some((w) => !routeOf(w) || routeOf(w)!.includes(p)));
    const cap = paidProviders.reduce((s, p) => s + (paid?.monthlyUsd[p] ?? 0), 0);
    // In the order the work asks them: a route that puts a paid provider before Gemini (the crews, Yusuf) names it first.
    const paidFirst = (worksOf.get(agentId) ?? []).some((w) => { const r = routeOf(w); return !!r && r.length > 0 && r[0] !== "gemini"; });
    const order: ProviderId[] = paidFirst ? [...paidProviders, ...(free ? ["gemini" as const] : [])] : [...(free ? ["gemini" as const] : []), ...paidProviders];
    const names = order.map((p) => PROVIDER_NAME[p]);
    return {
      agentId,
      steps,
      ai: names.length ? names.join(", then ") : "No AI",
      kind: paidProviders.length ? "paid" : free ? "free" : "none",
      monthlyCapUsd: Math.round(cap * 100) / 100,
      configurable: !!free,
    };
  });
  const paidCapUsd = Math.round(rows.reduce((s, r) => s + r.monthlyCapUsd, 0) * 100) / 100;
  return { rows, paidCapUsd, freeOnly: rows.every((r) => r.kind !== "paid") };
}
