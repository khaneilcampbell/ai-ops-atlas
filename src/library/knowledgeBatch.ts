import { load, save } from "../lib/storage";

// What Khaneil chose for a batch he sent to Knowledge review (ATLAS-FEED-001 Phase 2): the readers he
// ticked and the mission or objective he linked it to. Kept on this device only, under
// atlas:knowledge-batches (a new key: no older store changes), so the waiting cards can show his own
// choice and "Approve all from this batch". Nothing here grants anything: agents read a passage only
// once he approves it, through the existing decide route, which checks every agent again.

export type KnowledgeLink = { kind: "mission" | "objective"; code: string };

export interface KnowledgeBatch {
  id: string;
  at: string;
  /** Candidate ids the queue returned for this batch. */
  ids: string[];
  agents: string[];
  link: KnowledgeLink | null;
}

export const BATCH_KEY = "knowledge-batches";
export const MAX_BATCHES = 50;
const MISSION = /^[A-Z0-9][A-Z0-9-]{1,40}$/;
const OBJECTIVE = /^[A-Z]{2,4}-[0-9]{3}$/;
const AGENT = /^[a-z0-9][a-z0-9-]{0,79}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const validLink = (l: unknown): KnowledgeLink | null => {
  const o = l && typeof l === "object" ? (l as Record<string, unknown>) : null;
  if (!o || typeof o.code !== "string") return null;
  if (o.kind === "mission" && MISSION.test(o.code)) return { kind: "mission", code: o.code };
  if (o.kind === "objective" && OBJECTIVE.test(o.code)) return { kind: "objective", code: o.code };
  return null;
};

/** Reads stored batches, keeping only well-formed ones so a hand-edited copy can't break the page. */
export function parseBatches(raw: unknown): KnowledgeBatch[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((b) => (b && typeof b === "object" ? (b as Record<string, unknown>) : null))
    .filter((b): b is Record<string, unknown> => !!b && typeof b.id === "string" && !Number.isNaN(Date.parse(String(b.at))))
    .map((b) => ({
      id: String(b.id).slice(0, 80),
      at: String(b.at),
      ids: Array.isArray(b.ids) ? [...new Set(b.ids.map(String).map((x) => x.toLowerCase()).filter((x) => UUID.test(x)))] : [],
      agents: Array.isArray(b.agents) ? [...new Set(b.agents.map(String).filter((x) => AGENT.test(x)))].slice(0, 20) : [],
      link: validLink(b.link),
    }))
    .filter((b) => b.ids.length > 0)
    .slice(0, MAX_BATCHES);
}

export const loadBatches = (): KnowledgeBatch[] => parseBatches(load<unknown>(BATCH_KEY, []));

/** Adds a batch, newest first, keeping the last MAX_BATCHES. */
export function addBatch(list: readonly KnowledgeBatch[], b: KnowledgeBatch): KnowledgeBatch[] {
  return parseBatches([b, ...list.filter((x) => x.id !== b.id)]);
}

export function rememberBatch(b: KnowledgeBatch): void {
  save(BATCH_KEY, addBatch(loadBatches(), b));
}

/** The batch a candidate came in with, if this device sent it. */
export const batchOf = (list: readonly KnowledgeBatch[], candidateId: string): KnowledgeBatch | null => list.find((b) => b.ids.includes(candidateId.toLowerCase())) ?? null;

/** The decide fields a link becomes: missions or objectives, by code. */
export const linkFields = (l: KnowledgeLink | null): { missions?: string[]; objectives?: string[] } => (!l ? {} : l.kind === "mission" ? { missions: [l.code] } : { objectives: [l.code] });
