import { projectRepositories } from "../catalog/projects";
import type { Agent, Project } from "../catalog/types";
import { WORKSPACE, housedIn, type AtlasWorkspace } from "./workspace";

/**
 * Every repository a building answers for (Khaneil, Nov 25: "repo connection and listing" for the whole AI Engineering
 * Center): the project on its own landmark entry, and the projects of every building grouped into it (a `project:` key,
 * or a grouped landmark's project), each with all its linked repositories (projectRepositories). Read only; first
 * appearance wins, so each repository is listed once, under the project that brought it in.
 */
export function buildingRepositories(host: string, catalog: { projects: readonly Project[]; agents: readonly Pick<Agent, "projectId" | "repository">[] }, workspace: Pick<AtlasWorkspace, "landmarks" | "merged"> = WORKSPACE): { name: string; project: Project }[] {
  const projectOf = (key: string) => key.startsWith("project:") ? key.slice(8) : workspace.landmarks.find((l) => `service:${l.id}` === key)?.project;
  const out: { name: string; project: Project }[] = [], seen = new Set<string>();
  for (const key of [host, ...housedIn(host, workspace)]) {
    const project = catalog.projects.find((p) => p.id === projectOf(key));
    if (!project) continue;
    for (const name of projectRepositories(project, [...catalog.agents])) if (name && !seen.has(name)) { seen.add(name); out.push({ name, project }); }
  }
  return out;
}
