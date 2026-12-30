import { bearerOk } from "../live";
import { reply } from "../http";
import { readSwitches, type GatewayEnv } from "./gateway";
import { pacificDayStart } from "./gemini";
import { readAgentConfig, scopeOf, parseConfig as parse, type SavedConfig } from "./agentConfigStore";
import { ceilingFor, diffConfig, policyChoices, resolveGeminiModel, validateAgentConfig, type ConfigChange, type FreeSlot, type PolicyChoice, type Resolved } from "../../src/intelligence/agentConfig";
import { GEMINI_FREE_MODELS, GEMINI_PILOT, PROVIDER_LABEL, PROVIDER_MODELS, type ProviderId } from "../../src/intelligence/providers";

// Owner-set AI configuration per agent (ATLAS-CTRL-001 Phase 1, docs/control-plane/README.md).
//
//   GET  /api/ops/agent-config?agent=<id>          the agent's ceiling, choices, saved revision, effective model
//                                                  per slot, last model call (evidence) and history
//   POST /api/ops/agent-config {agent, action, expectedRevision, config | toRevision, reason}
//        action "validate"  checks and previews (before/after, effective), saves nothing
//        action "save"      saves a new revision; 409 if expectedRevision isn't the current one
//        action "rollback"  saves the config of an earlier revision as a new revision (history only grows)
// Behind Cloudflare Access with the same-site check, like /api/ops/providers; the Mac app reaches the same
// handler through /api/hooks/app/agents/config[/validate] with its sync key and Touch ID on save.
//
// It changes only which model, inside what the code already allows, the agent's next calls use. It never
// grants a capability, raises a budget, adds a provider or holds a key. The Gemini path checks the saved row
// again on every call (resolveGeminiModel), so a row that no longer fits is refused, never widened.

export type AgentConfigEnv = GatewayEnv & { USAGE_SYNC_TOKEN?: string };

/** Agents whose saved setting the runtime reads today: the free-tier pilot (server/intelligence/gemini.ts). */
export const CONFIGURABLE_AGENTS: readonly string[] = Object.keys(GEMINI_PILOT);
const HISTORY = 20;
/** Rows a write changed: D1 answers meta.changes, SQLite (tests) changes. */
const rowsChanged = (res: unknown) => {
  const r = res as { meta?: { changes?: unknown }; changes?: unknown } | null;
  return Number(r?.meta?.changes ?? r?.changes ?? 0) > 0;
};

const clean = (s: unknown, max = 200) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : "");

export interface AgentConfigView {
  agent: string;
  configurable: boolean;
  note: string;
  choices: PolicyChoice[];
  freeSlots: readonly FreeSlot[];
  freeModels: readonly string[];
  defaults: Partial<Record<FreeSlot, string>>;
  providers: { id: ProviderId; label: string; configured: boolean; enabled: boolean; allowed: boolean }[];
  saved: SavedConfig;
  effective: Partial<Record<FreeSlot, Resolved>>;
  limits: { requestsPerDay: number; usedToday: number; maxClass: string } | null;
  lastCall: { id: string; at: string; model: string | null; state: string; configRev: number | null; reason: string } | null;
  verified: { by: string; at: string; model: string } | null;
  history: { revision: number; kind: string; at: string; by: string; reason: string; changes: ConfigChange[] }[];
}

export async function agentConfigView(env: GatewayEnv, agent: string, now = Date.now()): Promise<AgentConfigView | null> {
  const ceiling = ceilingFor(agent);
  if (!ceiling) return null;
  const db = env.LIVE!;
  const saved = await readAgentConfig(db, agent);
  const switches = await readSwitches(env);
  const configurable = CONFIGURABLE_AGENTS.includes(agent);
  const effective: AgentConfigView["effective"] = {};
  for (const s of ceiling.freeSlots) effective[s] = resolveGeminiModel(agent, saved.config, s);
  const pilot = GEMINI_PILOT[agent];
  const used = pilot ? Number((await db.prepare("SELECT COUNT(*) AS n FROM intelligence_log WHERE provider = 'gemini' AND agent = ? AND live = 1 AND state <> 'denied' AND at >= ?").bind(agent, new Date(pacificDayStart(now)).toISOString()).all<{ n: number }>()).results[0]?.n ?? 0) : 0;
  const last = (await db.prepare("SELECT id, at, model, state, config_rev, reason FROM intelligence_log WHERE agent = ? ORDER BY at DESC LIMIT 1").bind(agent).all<{ id: string; at: string; model: string | null; state: string; config_rev: number | null; reason: string }>()).results[0];
  // Verified: a finished call after the current revision was saved, stamped with that revision.
  const proof = saved.revision
    ? (await db.prepare("SELECT id, at, model FROM intelligence_log WHERE agent = ? AND config_rev = ? AND state = 'done' ORDER BY at DESC LIMIT 1").bind(agent, saved.revision).all<{ id: string; at: string; model: string }>()).results[0]
    : undefined;
  const rows = (await db.prepare("SELECT revision, kind, before, after, at, by, reason FROM agent_config_log WHERE scope = ? ORDER BY revision DESC LIMIT ?").bind(scopeOf(agent), HISTORY).all<{ revision: number; kind: string; before: string; after: string; at: string; by: string; reason: string }>()).results;
  const allowed = (p: ProviderId) => (p === "gemini" ? ceiling.freeSlots.length > 0 : ceiling.paidProviders.includes(p));
  return {
    agent,
    configurable,
    note: configurable ? "Changes apply to this agent's next model call. A call already running keeps the model it started with." : "This agent's AI runs through the paid gateway; its settings are read-only here until that path reads saved settings too.",
    choices: policyChoices(ceiling),
    freeSlots: ceiling.freeSlots,
    freeModels: GEMINI_FREE_MODELS,
    defaults: Object.fromEntries(ceiling.freeSlots.map((s) => [s, PROVIDER_MODELS.gemini[s].model])),
    providers: switches.map((s) => ({ id: s.provider, label: PROVIDER_LABEL[s.provider], configured: s.configured, enabled: s.enabled, allowed: allowed(s.provider) })),
    saved,
    effective,
    limits: pilot ? { requestsPerDay: pilot.requestsPerDay, usedToday: used, maxClass: pilot.maxClass } : null,
    lastCall: last ? { id: last.id, at: last.at, model: last.model, state: last.state, configRev: last.config_rev ?? null, reason: last.reason } : null,
    verified: proof ? { by: proof.id, at: proof.at, model: proof.model } : null,
    history: rows.map((r) => ({ revision: r.revision, kind: r.kind, at: r.at, by: r.by, reason: r.reason, changes: diffConfig(parse(r.before), parse(r.after)) })),
  };
}

type Body = { agent?: unknown; action?: unknown; expectedRevision?: unknown; config?: unknown; toRevision?: unknown; reason?: unknown };

export async function agentConfigControl(req: Request, env: GatewayEnv, now = Date.now()): Promise<Response> {
  if (!env.LIVE) return reply(503, { message: "The site's LIVE database isn't bound, so agent settings aren't available." });
  const db = env.LIVE;
  if (req.method === "GET") {
    const agent = new URL(req.url).searchParams.get("agent") ?? "";
    const view = await agentConfigView(env, agent, now);
    return view ? reply(200, view) : reply(404, { message: `${agent || "That agent"} has no AI settings in Atlas.` });
  }
  if (req.method !== "POST") return reply(405, { message: "Use GET or POST." });
  if (Number(req.headers.get("content-length") ?? 0) > 4_000) return reply(413, { message: "Payload too large." });
  let b: Body;
  try {
    b = JSON.parse((await req.text()).slice(0, 4_000)) as Body;
  } catch {
    return reply(400, { message: "Body isn't JSON." });
  }
  const agent = typeof b.agent === "string" ? b.agent : "";
  if (!ceilingFor(agent)) return reply(404, { message: `${agent || "That agent"} has no AI settings in Atlas.` });
  if (b.action !== "validate" && b.action !== "save" && b.action !== "rollback") return reply(400, { message: "Say action: validate, save or rollback." });
  const saved = await readAgentConfig(db, agent);

  let next: unknown = b.config;
  if (b.action === "rollback") {
    if (typeof b.toRevision !== "number" || !Number.isInteger(b.toRevision) || b.toRevision < 1 || b.toRevision >= saved.revision) return reply(400, { message: `Say toRevision: an earlier revision than ${saved.revision}.` });
    const row = (await db.prepare("SELECT after FROM agent_config_log WHERE scope = ? AND revision = ?").bind(scopeOf(agent), b.toRevision).all<{ after: string }>()).results[0];
    if (!row) return reply(404, { message: `Revision ${b.toRevision} isn't in this agent's history.` });
    next = parse(row.after);
  }
  const checked = validateAgentConfig(agent, next);
  if (!checked.ok) return reply(422, { message: checked.errors.join(" "), errors: checked.errors });
  const effective = Object.fromEntries((ceilingFor(agent)!.freeSlots).map((s) => [s, resolveGeminiModel(agent, checked.value, s)]));
  const changes = diffConfig(saved.config, checked.value);
  if (b.action === "validate") return reply(200, { valid: true, revision: saved.revision, changes, effective, appliesTo: "next call", cost: "$0 (free tier)", permissions: "none new" });

  if (!CONFIGURABLE_AGENTS.includes(agent)) return reply(409, { message: `${agent}'s AI runs through the paid gateway, which doesn't read saved settings yet. Nothing was saved.` });
  if (b.expectedRevision !== saved.revision) return reply(409, { message: `Someone saved revision ${saved.revision} since you opened this. Review the current settings and try again.`, revision: saved.revision });
  if (!changes.length) return reply(409, { message: "Nothing would change.", revision: saved.revision });
  const reason = clean(b.reason) || (b.action === "rollback" ? `Restored revision ${b.toRevision}` : "Changed in Atlas");
  const by = clean(req.headers.get("cf-access-authenticated-user-email")) || "Khaneil";
  const at = new Date(now).toISOString();
  const revision = saved.revision + 1;
  const after = JSON.stringify(checked.value);
  // The write lands only if nobody saved in between (revision unchanged); the log's unique index backs it.
  const write = saved.revision === 0
    ? db.prepare("INSERT OR IGNORE INTO agent_config (scope, revision, config, at, by, reason) VALUES (?, ?, ?, ?, ?, ?)").bind(scopeOf(agent), revision, after, at, by, reason)
    : db.prepare("UPDATE agent_config SET revision = ?, config = ?, at = ?, by = ?, reason = ? WHERE scope = ? AND revision = ?").bind(revision, after, at, by, reason, scopeOf(agent), saved.revision);
  const result = await write.run();
  if (!rowsChanged(result)) return reply(409, { message: "Someone saved a change at the same moment. Review the current settings and try again." });
  await db.prepare("INSERT INTO agent_config_log (scope, revision, kind, before, after, at, by, reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(scopeOf(agent), revision, b.action === "rollback" ? "rollback" : "set", JSON.stringify(saved.config), after, at, by, reason).run();
  // Read back what was stored: the answer reflects the record, not the request.
  const view = await agentConfigView(env, agent, now);
  return reply(200, { saved: view?.saved.revision === revision, revision, changes, view });
}

/** The Mac app's route: /api/hooks/app/agents/config[/validate] with the website sync key. */
export async function agentConfigForApp(req: Request, env: AgentConfigEnv, rest: string, now = Date.now()): Promise<Response> {
  if (rest !== "config" && rest !== "config/validate") return reply(404, { message: "No such app route." });
  if (!env.USAGE_SYNC_TOKEN) return reply(503, { message: "Website sync isn't set up on the site yet (USAGE_SYNC_TOKEN missing)." });
  if (!bearerOk(req, env.USAGE_SYNC_TOKEN)) return reply(401, { message: "The sync key doesn't match the site's USAGE_SYNC_TOKEN." });
  const method = req.method.toUpperCase();
  const headers = { "content-type": "application/json", "cf-access-authenticated-user-email": "Khaneil (Mac app)" };
  if (method === "GET") return agentConfigControl(new Request(req.url, { method, headers }), env, now);
  if (method !== "POST") return reply(405, { message: "Use GET or POST." });
  const text = await req.text();
  let body: Record<string, unknown> = {};
  try {
    body = JSON.parse(text.slice(0, 4_000)) as Record<string, unknown>;
  } catch {
    return reply(400, { message: "Body isn't JSON." });
  }
  // The validate path skips Touch ID in the app, so it may only validate.
  if (rest === "config/validate" && body.action !== "validate") return reply(400, { message: "This path only validates." });
  if (rest === "config" && body.action === "validate") return reply(400, { message: "Validate on config/validate." });
  const out = JSON.stringify(body);
  return agentConfigControl(new Request(req.url, { method, headers: { ...headers, "content-length": String(out.length) }, body: out }), env, now);
}

