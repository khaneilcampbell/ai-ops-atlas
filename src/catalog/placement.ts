import type { Agent, Project } from "./types";
import { moduleType } from "../modules/catalog";
import { buildingDisplayName } from "../modules/names";
import { WORKSPACE, hostOf } from "../modules/workspace";

// Kept apart from ./essentialRoles, which the server loads: this reads workspace files through
// import.meta.glob, which only the app build supports.

/** Where an entry works: its project's building and that building's module, both read from the
 *  catalog and never changed by its role. Module is null where the building houses none. */
export function placement(a: Pick<Agent, "projectId">, projects: Pick<Project, "id" | "name" | "module">[]) {
  const p = projects.find((x) => x.id === a.projectId);
  // A project building with no module of its own, grouped with a core landmark building (workspace.yaml
  // `merged`, e.g. Benjaire's tower with Business Operations HQ): its agents work for that building's module.
  const host = p && !p.module ? hostOf(`project:${p.id}`) : undefined;
  const landmark = host?.startsWith("service:") ? WORKSPACE.landmarks.find((l) => l.id === host.slice(8)) : undefined;
  if (host && landmark) return { building: buildingDisplayName(host, landmark.name), module: moduleType(landmark.moduleType)?.name ?? null };
  return { building: p?.name ?? null, module: moduleType(p?.module)?.name ?? null };
}
