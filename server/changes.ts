import { ENTITY_KINDS, type EntityKind } from "../src/entities/types";
import { recordLive, type D1 } from "./live";
import { logEvent, type Sink } from "./log";

// AGDC-001 step 4 (docs/data-consistency.md §3): after a write commits, the route adds one small
// `entity_changed` event to the existing live feed (D1 `events`), so every open Atlas page and the
// Mac app re-read what changed within one feed poll, wherever the change came from (Khaneil on
// another device, an agent's report, an n8n callback, a schedule).
//
// The event holds kinds of record only: no ids, names, content or actor, because the feed is read by
// every signed-in page and the Mac app's sync key. A lost event only delays a view until its next
// timed read; a repeated one only causes one more read. It never fails the write it follows.

const KNOWN = new Set<string>(ENTITY_KINDS);

/** The kinds a data API route changes when it succeeds. Reads and unlisted routes announce nothing. */
export const DATA_ROUTE_CHANGES: Readonly<Record<string, readonly EntityKind[]>> = {
  "approval.request": ["approval"],
  "approval.decide": ["approval"],
  "run.write": ["run"],
  "run.mirror": ["run"],
  "record.write": ["task"],
  "objectives.activate": ["objective", "goal"],
  "strategy.confirm": ["goal"],
  "strategy.status": ["goal"],
  "strategy.wording": ["goal"],
  "strategy.measure": ["goal"],
  "strategy.decision": ["goal"],
  "strategy.outcome": ["goal"],
  "outcomes.evaluate": ["goal"],
  "memory.write": ["memory"],
  "memory.review": ["memory"],
  "feedback.write": ["memory"],
  "maintenance.sweep": ["memory"],
  "skills.result": ["run"],
};

/** Kinds a mission write can change (the page's MISSION_KINDS). */
export const MISSION_CHANGES: readonly EntityKind[] = ["mission", "task", "approval"];

/** Kinds an Executive write, result or tick can change (src/executive/control/client.ts EXECUTIVE_KINDS). */
export const EXECUTIVE_CHANGES: readonly EntityKind[] = ["goal", "task", "approval", "run"];

/** Adds one entity_changed event for these kinds. Best effort: logs and returns on any failure. */
export async function noteChange(db: D1 | undefined, kinds: readonly EntityKind[], origin: string, sink?: Sink, now = Date.now()): Promise<boolean> {
  const clean = [...new Set(kinds)].filter((k) => KNOWN.has(k)).sort();
  if (!db || !clean.length) return false;
  try {
    await recordLive(db, { kind: "entity_changed", source: "atlas", body: { kinds: clean } }, now);
    return true;
  } catch (e) {
    logEvent({ service: "changes", event: "changes.note_failed", severity: "warn", origin, detail: e instanceof Error ? e.name : "error" }, sink);
    return false;
  }
}
