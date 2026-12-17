import { BENJAIRE_OBJECTIVES, type StrategicObjective } from "../business/objectives";
import { isSkill, SKILL_OF } from "../catalog/essentialRoles";
import { isAiAgent } from "../catalog/roles";
import type { Agent, Catalog } from "../catalog/types";
import { HOSTS, type HostTarget } from "../infra/hosts";
import { AGENT_GRANTS, CAPABILITIES, MEMORY_GRANTS } from "../intelligence/capabilities";
import { n8nWorkflowIds } from "../n8n/links";
import type { Entity, EntityRef, Relation } from "./types";

// Entities from the sources that ship with the app (catalog, grants, objectives, hosts). Records that
// live in Postgres or n8n (goals, missions, tasks, approvals, memory, runs) are read where those
// stores load them, in the same shape.

const ref = (kind: EntityRef["kind"], id: string): EntityRef => ({ kind, id });

function catalogKind(a: Agent): "agent" | "skill" | "automation" {
  if (isSkill(a)) return "skill";
  return isAiAgent(a) ? "agent" : "automation";
}

function fromAgent(a: Agent, kindOf: ReadonlyMap<string, EntityRef["kind"]>): Entity {
  const kind = catalogKind(a);
  const relations: Relation[] = [{ kind: "depends-on", to: ref("building", a.projectId) }];
  const owner = kind === "skill" ? (SKILL_OF.get(a.id) ?? null) : kind === "automation" ? (a.ownedBy ?? null) : a.id;
  if (kind !== "agent" && owner) relations.push({ kind: "reports-to", to: ref(kindOf.get(owner) ?? "agent", owner) });
  for (const id of n8nWorkflowIds(a)) relations.push({ kind: "maintains", to: ref("n8n-workflow", id) });
  for (const c of [...(AGENT_GRANTS[a.id] ?? []), ...(MEMORY_GRANTS[a.id] ?? [])]) relations.push({ kind: "executes", to: ref("capability", c) });
  for (const f of a.feeds ?? []) relations.push({ kind: "hands-off-to", to: ref(kindOf.get(f) ?? "automation", f) });
  return { ref: ref(kind, a.id), name: a.name, owner, lifecycle: a.status, updatedAt: a.lastRun, scope: "app", source: `catalog/${a.projectId}`, relations };
}

function fromObjective(o: StrategicObjective, kindOf: ReadonlyMap<string, EntityRef["kind"]>): Entity {
  const agentRef = (id: string) => ref(kindOf.get(id) ?? "agent", id);
  const relations: Relation[] = [
    { kind: "orchestrates", to: agentRef(o.coordinatorAgentId) },
    ...o.supportingAgentIds.map((id): Relation => ({ kind: "delegates-to", to: agentRef(id) })),
    ...o.automationIds.map((id): Relation => ({ kind: "depends-on", to: ref(kindOf.get(id) ?? "automation", id) })),
  ];
  return { ref: ref("objective", o.id), name: o.title, owner: o.accountableOwner, lifecycle: o.status, updatedAt: o.lastVerifiedAt ?? null, scope: "app", source: "src/business/objectives.ts", relations };
}

const fromHost = (h: HostTarget): Entity => ({ ref: ref("host", h.id), name: h.name, owner: "Khaneil", lifecycle: "listed", updatedAt: null, scope: "app", source: "src/infra/hosts.ts", relations: [] });

/** Every entity the shipped sources define, n8n workflows only as the ids the catalog links. */
export function staticEntities(catalog: Catalog, objectives: readonly StrategicObjective[] = BENJAIRE_OBJECTIVES, hosts: readonly HostTarget[] = HOSTS): Entity[] {
  const kindOf = new Map(catalog.agents.map((a) => [a.id, catalogKind(a)] as const));
  const buildings: Entity[] = catalog.projects.map((p) => ({ ref: ref("building", p.id), name: p.name, owner: "Khaneil", lifecycle: p.status, updatedAt: null, scope: "app", source: `catalog/${p.id}`, relations: [] }));
  const capabilities: Entity[] = CAPABILITIES.map((c) => ({ ref: ref("capability", c.id), name: c.name, owner: "Khaneil", lifecycle: c.neverFromAtlas ? "khaneil-only" : "available", updatedAt: null, scope: "app", source: "src/intelligence/capabilities.ts", relations: [] }));
  const agents = catalog.agents.map((a) => fromAgent(a, kindOf));
  const workflows = new Map<string, Entity>();
  // A workflow takes its owner and state from the first live entry that links it; a retired entry
  // only speaks for it when every entry linking it is retired.
  const linkers = [...catalog.agents].sort((x, y) => Number(x.status === "retired") - Number(y.status === "retired"));
  for (const a of linkers)
    for (const id of n8nWorkflowIds(a))
      if (!workflows.has(id)) workflows.set(id, { ref: ref("n8n-workflow", id), name: id, owner: a.ownedBy ?? (isAiAgent(a) ? a.id : null), lifecycle: a.status, updatedAt: null, scope: "app", source: `catalog/${a.projectId} (link)`, relations: [] });
  return [...buildings, ...capabilities, ...agents, ...workflows.values(), ...objectives.map((o) => fromObjective(o, kindOf)), ...hosts.map(fromHost)];
}
