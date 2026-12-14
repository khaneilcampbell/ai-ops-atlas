import type { EntityKind, EntityRef } from "./types";

// The impact matrix (docs/data-consistency.md §2) as data: which views must reflect a change to each
// kind of record. agdc.test.ts checks this table and the doc's table say the same thing.

export const VIEWS = {
  agents: "Agents",
  automations: "Automations / Plant",
  map: "Map + interiors",
  missions: "Mission Control",
  business: "Business / Objectives",
  explorer: "Intel Explorer + System Health",
  tasks: "Task Center / Memory",
  command: "Command Center",
  finance: "Finance / Infra",
} as const;
export type ViewId = keyof typeof VIEWS;

export const IMPACT: Readonly<Record<EntityKind, readonly ViewId[]>> = {
  agent: ["agents", "automations", "map", "missions", "business", "explorer", "tasks", "command"],
  skill: ["agents", "missions", "explorer", "tasks"],
  capability: ["agents", "missions", "explorer", "tasks"],
  automation: ["agents", "automations", "map", "missions", "explorer", "command"],
  "n8n-workflow": ["agents", "automations", "map", "missions", "explorer", "command"],
  memory: ["explorer", "tasks"],
  objective: ["missions", "business", "explorer", "command"],
  goal: ["missions", "business", "explorer", "command"],
  mission: ["agents", "map", "missions", "business", "explorer", "tasks", "command"],
  task: ["agents", "map", "missions", "business", "explorer", "tasks", "command"],
  approval: ["agents", "map", "missions", "business", "explorer", "tasks", "command"],
  building: ["agents", "map", "explorer"],
  host: ["explorer", "command", "finance"],
  run: ["agents", "automations", "map", "missions", "explorer", "tasks", "command", "finance"],
};

/** The views a change to these records must reach, in matrix order, without repeats. */
export function affectedViews(refs: readonly EntityRef[]): ViewId[] {
  const hit = new Set(refs.flatMap((r) => IMPACT[r.kind]));
  return (Object.keys(VIEWS) as ViewId[]).filter((v) => hit.has(v));
}
