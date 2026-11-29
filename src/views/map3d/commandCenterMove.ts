import type { Scene3D, Tower } from "./scene";
import type { GalleriaPlan } from "./galleriaPlan";

/**
 * Atlas Command Center moves into the Library building (Khaneil, 2026-11-29: "make Atlas Library - Atlas
 * Command Center - transfer all data to that building", then "take it off the map" for the old tower).
 *
 * The Command Center keeps one record (project ai-ops-atlas: its repository, CI, agents, desks, walks,
 * links and module), but that record now stands on the Galleria's footprint, and the Galleria model is
 * what the map draws for it. The old tower's lot stays as it was, streets and paving included, with no
 * building on it, so nothing else in the city moves.
 */
export const COMMAND_CENTER_PROJECT = "ai-ops-atlas";
export const COMMAND_CENTER_KEY = `project:${COMMAND_CENTER_PROJECT}`;

/** A tower record that is drawn by another building's model (the Command Center in the Galleria). */
export type HousedTower = Tower & { housedIn?: "galleria" };

/** Whether the map should skip drawing this tower's own model, plaque and cutaway. */
export const drawnElsewhere = (t: Tower) => (t as HousedTower).housedIn !== undefined;

/** Where the Command Center stands now: the Galleria's footprint, up to its canopy column's top. */
export function commandCenterSite(galleria: GalleriaPlan) {
  const f = galleria.footprint;
  return { x: f.x + f.w / 2, z: f.z + f.d / 2, size: Math.min(f.w, f.d), top: galleria.column.top };
}

export function presentCommandCenterMove<S extends Scene3D>(scene: S): S {
  const g = scene.galleria, old = scene.towers.find((t) => t.projectId === COMMAND_CENTER_PROJECT);
  if (!g || !old || drawnElsewhere(old)) return scene;
  const at = commandCenterSite(g);
  const moved: HousedTower = { ...old, x: at.x, z: at.z, size: at.size, height: at.top, customHeight: at.top, housedIn: "galleria" };
  return {
    ...scene,
    towers: scene.towers.map((t) => (t === old ? moved : t)),
    clearedLots: [...(scene.clearedLots ?? []), { projectId: old.projectId, x: old.x, z: old.z, size: old.size }],
  };
}
