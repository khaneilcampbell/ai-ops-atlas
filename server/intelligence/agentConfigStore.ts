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

/** The free-tier model this call uses, and the revision it came from. The Gemini path calls this before every call. */
export async function effectiveGeminiModel(db: D1, agent: string, slot: FreeSlot): Promise<Resolved & { revision: number }> {
  const saved = await readAgentConfig(db, agent);
  return { ...resolveGeminiModel(agent, saved.config, slot), revision: saved.revision };
}

/** Writes the revision a reservation resolved onto its audit row. */
export async function stampConfigRevision(db: D1, id: string, revision: number) {
  await ensure(db);
  await db.prepare("UPDATE intelligence_log SET config_rev = ? WHERE id = ?").bind(revision, id).run();
}

