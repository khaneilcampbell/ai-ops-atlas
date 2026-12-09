import type { EdgeKind } from "../intelGraph/types";

// AGDC-001 entity contract (docs/data-consistency.md §1): one typed shape for every kind of record
// Atlas shows, read from the sources of truth that already exist. Nothing here is stored: an entity
// is a view of its source, so it can never become a second copy that drifts.

/** Kinds of record. Names follow the Intelligence Explorer's node kinds where one exists. */
export const ENTITY_KINDS = [
  "agent",
  "skill",
  "automation",
  "n8n-workflow",
  "capability",
  "building",
  "objective",
  "goal",
  "mission",
  "task",
  "approval",
  "memory",
  "run",
  "host",
] as const;
export type EntityKind = (typeof ENTITY_KINDS)[number];

/** A stable reference: the kind plus the id its source of truth gives it. */
export interface EntityRef {
  kind: EntityKind;
  id: string;
}

/** Who may see the record. "app": anyone signed in to Atlas; "owner": Khaneil only. */
export type Scope = "app" | "owner";

export interface Relation {
  kind: EdgeKind;
  to: EntityRef;
}

export interface Entity {
  ref: EntityRef;
  name: string;
  /** Accountable catalog agent id, or "Khaneil". Null when the source names none: never guessed. */
  owner: string | null;
  /** Lifecycle state in the source's own words (catalog status, goal status, mission state…). */
  lifecycle: string;
  /** Last change the source records, or null when it records none. */
  updatedAt: string | null;
  scope: Scope;
  /** The file or table the entity was read from. */
  source: string;
  relations: Relation[];
}

export const refKey = (r: EntityRef) => `${r.kind}:${r.id}`;
