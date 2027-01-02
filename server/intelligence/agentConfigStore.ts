import type { D1 } from "../live";
import { ensureGatewaySchema } from "./gateway";
import { resolveGeminiModel, type AgentAiConfig, type FreeSlot, type Resolved } from "../../src/intelligence/agentConfig";

// The saved per-agent AI settings (ATLAS-CTRL-001) in the site's D1 database: read by the owner route
// (agentConfig.ts) and on every free-tier call (gemini.ts). Kept apart so neither imports the other.

const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS agent_config (scope TEXT PRIMARY KEY, revision INTEGER NOT NULL, config TEXT NOT NULL, at TEXT NOT NULL, by TEXT NOT NULL, reason TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS agent_config_log (id INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT NOT NULL, revision INTEGER NOT NULL, kind TEXT NOT NULL, before TEXT NOT NULL, after TEXT NOT NULL, at TEXT NOT NULL, by TEXT NOT NULL, reason TEXT NOT NULL)",
  "CREATE UNIQUE INDEX IF NOT EXISTS agent_config_log_rev ON agent_config_log(scope, revision)",
];
const ready = new WeakSet<D1>();
async function ensure(db: D1) {
  await ensureGatewaySchema(db);
  if (ready.has(db)) return;
  await db.batch(SCHEMA.map((s) => db.prepare(s)));
  // Which saved revision a model call resolved, so the drawer can prove a change took effect.
  await db.prepare("ALTER TABLE intelligence_log ADD COLUMN config_rev INTEGER").run().catch(() => undefined);
  ready.add(db);
}

export const scopeOf = (agent: string) => `agent:${agent}`;
export const parseConfig = (s: string | null | undefined): AgentAiConfig => {
  try {
    const v = JSON.parse(s ?? "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? (v as AgentAiConfig) : {};
  } catch {
    return {};
  }
};

export interface SavedConfig { revision: number; config: AgentAiConfig; at: string | null; by: string | null; reason: string }

export async function readAgentConfig(db: D1, agent: string): Promise<SavedConfig> {
  await ensure(db);
  const row = (await db.prepare("SELECT revision, config, at, by, reason FROM agent_config WHERE scope = ?").bind(scopeOf(agent)).all<{ revision: number; config: string; at: string; by: string; reason: string }>()).results[0];
  return row ? { revision: row.revision, config: parseConfig(row.config), at: row.at, by: row.by, reason: row.reason } : { revision: 0, config: {}, at: null, by: null, reason: "" };
}

/**
 * The free-tier model this call uses, and the revision it came from. The Gemini path calls this before every call.
 * A run keeps the revision its first call used (Phase 2): a change saved while a crew run is half done applies to
 * the next run, so one run never mixes two settings. The pinned revision's row is read from the change log and
 * re-checked like any saved row; if it can't be read the call is refused rather than run on another setting.
 */
export async function effectiveGeminiModel(db: D1, agent: string, slot: FreeSlot, runId?: string): Promise<Resolved & { revision: number; pinned: boolean }> {
  const saved = await readAgentConfig(db, agent);
  const first = runId
    ? (await db.prepare("SELECT config_rev FROM intelligence_log WHERE agent = ? AND run_id = ? AND mode = 'gemini' AND config_rev IS NOT NULL ORDER BY at LIMIT 1").bind(agent, runId).all<{ config_rev: number }>()).results[0]
    : undefined;
  if (!first || first.config_rev === saved.revision) return { ...resolveGeminiModel(agent, saved.config, slot), revision: saved.revision, pinned: !!first };
  const rev = first.config_rev;
  if (rev === 0) return { ...resolveGeminiModel(agent, {}, slot), revision: 0, pinned: true };
  const row = (await db.prepare("SELECT after FROM agent_config_log WHERE scope = ? AND revision = ?").bind(scopeOf(agent), rev).all<{ after: string }>()).results[0];
  if (!row) return { ok: false, reason: `This run started on setting revision ${rev}, which Atlas can't read now, so nothing was sent.`, revision: rev, pinned: true };
  return { ...resolveGeminiModel(agent, parseConfig(row.after), slot), revision: rev, pinned: true };
}

/** Every free-tier model a saved setting points at, so the quota panel and health check cover them too. */
export async function savedGeminiModels(db: D1): Promise<{ model: string; agent: string; slot: FreeSlot }[]> {
  await ensure(db);
  const rows = (await db.prepare("SELECT scope, config FROM agent_config WHERE scope LIKE 'agent:%'").all<{ scope: string; config: string }>()).results;
  const out: { model: string; agent: string; slot: FreeSlot }[] = [];
  for (const r of rows) {
    const agent = r.scope.slice("agent:".length);
    for (const slot of ["light", "advanced"] as const) {
      const res = resolveGeminiModel(agent, parseConfig(r.config), slot);
      if (res.ok) out.push({ model: res.model, agent, slot });
    }
  }
  return out;
}

/** Writes the revision a reservation resolved onto its audit row. */
export async function stampConfigRevision(db: D1, id: string, revision: number) {
  await ensure(db);
  await db.prepare("UPDATE intelligence_log SET config_rev = ? WHERE id = ?").bind(revision, id).run();
}


/** Per run: how many model calls were sent, which models, and the setting revision the run was pinned to. */
export async function runAiSummary(live: D1 | undefined, runIds: (string | null)[]): Promise<Map<string, { calls: number; models: string[]; configRev: number | null }> | null> {
  const ids = [...new Set(runIds.filter((x): x is string => !!x))];
  if (!live) return null;
  await ensure(live);
  const out = new Map<string, { calls: number; models: string[]; configRev: number | null }>();
  if (!ids.length) return out;
  const rows = (
    await live
      // A crew logs each call as <run>.c<n> (crew:s30.c1 ... .c7), so match those too and count them under the run.
      .prepare(`SELECT run_id, model, config_rev FROM intelligence_log WHERE state <> 'denied' AND (${ids.map(() => "run_id = ? OR run_id GLOB ?").join(" OR ")}) ORDER BY at`)
      .bind(...ids.flatMap((id) => [id, `${id}.c[0-9]*`])) // run ids hold only A-Z a-z 0-9 . _ : - (runIdFromKey), none of them GLOB syntax
      .all<{ run_id: string; model: string | null; config_rev: number | null }>()
  ).results;
  for (const r of rows) {
    const run = ids.includes(r.run_id) ? r.run_id : r.run_id.replace(/\.c\d+$/, "");
    if (!ids.includes(run)) continue;
    const e = out.get(run) ?? { calls: 0, models: [], configRev: null };
    e.calls += 1;
    if (r.model && !e.models.includes(r.model)) e.models.push(r.model);
    if (e.configRev == null && r.config_rev != null) e.configRev = r.config_rev;
    out.set(run, e);
  }
  return out;
}
