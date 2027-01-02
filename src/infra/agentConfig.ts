import { appQuery, ownerPost, readForApp } from "../data/client";
import { isHostedWeb, isTauri } from "../lib/env";
import type { AgentAiConfig, AiPolicy, FreeSlot, PolicyChoice, Resolved } from "../intelligence/agentConfig";
import type { ProviderId } from "../intelligence/providers";

// One agent's AI settings (ATLAS-CTRL-001): GET/POST /api/ops/agent-config on the web page, or the same answers
// through the Mac app's sync key (/api/hooks/app/agents/config, Touch ID on save). The server decides what is
// allowed; this file only carries requests and answers.

export interface AgentConfigView {
  agent: string;
  configurable: boolean;
  note: string;
  choices: PolicyChoice[];
  freeSlots: FreeSlot[];
  freeModels: string[];
  defaults: Partial<Record<FreeSlot, string>>;
  providers: { id: ProviderId; label: string; configured: boolean; enabled: boolean; allowed: boolean }[];
  saved: { revision: number; config: AgentAiConfig; at: string | null; by: string | null; reason: string };
  effective: Partial<Record<FreeSlot, Resolved>>;
  limits: { requestsPerDay: number; usedToday: number; maxClass: string } | null;
  lastCall: { id: string; at: string; model: string | null; state: string; configRev: number | null; reason: string } | null;
  verified: { by: string; at: string; model: string } | null;
  history: { revision: number; kind: string; at: string; by: string; reason: string; changes: { field: string; before: string; after: string }[] }[];
}

export type AgentConfigState = { state: "loading" } | { state: "off"; message: string } | { state: "error"; message: string } | { state: "ready"; value: AgentConfigView };

type Ask = (command: string, args?: Record<string, unknown>) => Promise<unknown>;

export async function fetchAgentConfig(agent: string, fetcher: typeof fetch = fetch, app = isTauri(), ask?: Ask): Promise<AgentConfigState> {
  if (app) return readForApp<AgentConfigView>(`agents/config?${appQuery({ agent })}`, ask);
  if (!isHostedWeb()) return { state: "off", message: "Agent settings change on the hosted Atlas page and in the Mac app." };
  const r = await fetcher(`/api/ops/agent-config?agent=${encodeURIComponent(agent)}`, { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000) });
  const body = (await r.json().catch(() => ({}))) as { message?: string } & Partial<AgentConfigView>;
  if (r.status === 503) return { state: "off", message: body.message ?? "The site's database isn't reachable." };
  if (!r.ok) return { state: "error", message: body.message ?? `The site answered ${r.status}.` };
  return { state: "ready", value: body as AgentConfigView };
}

export interface CheckAnswer { ok: boolean; status: number; message: string; changes: { field: string; before: string; after: string }[]; effective: Partial<Record<FreeSlot, Resolved>>; revision?: number }

const key = () => `cfg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Server-side check of a draft, saving nothing (no Touch ID). */
export async function checkAgentConfig(agent: string, config: AgentAiConfig, fetcher: typeof fetch = fetch, app = isTauri(), ask?: Ask): Promise<CheckAnswer> {
  const r = await ownerPost("/api/ops/agent-config", "agents/config/validate", { agent, action: "validate", config }, key(), "Check an agent's AI setting", fetcher, app, ask);
  const b = r.body as { message?: string; changes?: CheckAnswer["changes"]; effective?: CheckAnswer["effective"]; revision?: number };
  return { ok: r.ok, status: r.status, message: b.message ?? (r.ok ? "Allowed." : `The site answered ${r.status}.`), changes: b.changes ?? [], effective: b.effective ?? {}, revision: b.revision };
}

export interface SaveAnswer { ok: boolean; status: number; message: string; revision?: number; view?: AgentConfigView }

/** Saves (or rolls back to) a configuration. Succeeds only when the record read back holds the new revision. */
export async function saveAgentConfig(agent: string, expectedRevision: number, change: { config: AgentAiConfig } | { toRevision: number }, reason: string, fetcher: typeof fetch = fetch, app = isTauri(), ask?: Ask): Promise<SaveAnswer> {
  const body = "toRevision" in change ? { agent, action: "rollback", expectedRevision, toRevision: change.toRevision, reason } : { agent, action: "save", expectedRevision, config: change.config, reason };
  const prompt = "toRevision" in change ? `Restore revision ${change.toRevision} of ${agent}'s AI setting` : `Change ${agent}'s AI setting`;
  const r = await ownerPost("/api/ops/agent-config", "agents/config", body, key(), prompt, fetcher, app, ask);
  const b = r.body as { message?: string; saved?: boolean; revision?: number; view?: AgentConfigView };
  const ok = r.ok && b.saved === true && b.view?.saved.revision === b.revision;
  return { ok, status: r.status, message: ok ? `Saved as revision ${b.revision}.` : b.message ?? `The site answered ${r.status}; nothing is shown as saved.`, revision: b.revision, view: b.view };
}

/** The draft the drawer edits, built from what is saved. */
export function draftFrom(v: AgentConfigView): { policy: AiPolicy; models: Partial<Record<FreeSlot, string>> } {
  const policy: AiPolicy = v.saved.config.policy ?? (v.freeSlots.length ? "free_only" : "balanced");
  const models: Partial<Record<FreeSlot, string>> = {};
  for (const s of v.freeSlots) models[s] = v.saved.config.models?.[s] ?? v.defaults[s];
  return { policy, models };
}

/** The configuration a draft saves: only what differs from the defaults, so a later default change still reaches it. */
export function configFromDraft(v: AgentConfigView, d: { policy: AiPolicy; models: Partial<Record<FreeSlot, string>> }): AgentAiConfig {
  if (d.policy !== "free_only") return { policy: d.policy };
  const models: Partial<Record<FreeSlot, string>> = {};
  for (const s of v.freeSlots) if (d.models[s] && d.models[s] !== v.defaults[s]) models[s] = d.models[s];
  return Object.keys(models).length ? { policy: "free_only", models } : { policy: "free_only" };
}
