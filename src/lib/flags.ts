import { useSyncExternalStore } from "react";
import { load, save } from "./storage";

/**
 * Feature flags for work that ships switched off until Khaneil turns it on in Settings > Labs. A flag is a local
 * preference, never a secret, and a flag that's off leaves Atlas exactly as it was. `?labs=<flag>` in the address
 * turns one on for that visit only (previews and screenshot checks), without saving it.
 */
export const FLAGS = {
  strategyCenter: {
    label: "Atlas Strategy Center (Realism Engine pilot)",
    hint: "An executive boardroom on Floor 2 of Atlas Command Center, built with the new realistic materials, lighting and Blender models. Open Command Center, pick Floor 2 and enter the Strategy Center.",
  },
  commandCenterRealism: {
    label: "Atlas Command Center realism (flagship preview)",
    hint: "The Command Center in the new design system: graphite and glass exterior with brass trim and a lit sign, and Mission Control on Floor 2 with realistic agent workstations. Open Command Center, pick Floor 2 and enter Mission Control.",
  },
  cityRealism: {
    label: "City realism (whole map)",
    hint: "The whole map in the new realistic look: natural grass, stone and water, real afternoon light, sky reflections on glass and water (Balanced and Cinematic), and one colour grade across every building, tree and street. Nothing moves and nothing is added.",
  },
  cityIncidentLights: {
    label: "Light buildings with open incidents (Intelligence Core)",
    hint: "On the map, a building the Intelligence Core marks as critical or needing attention glows amber, like a failed run. It keeps the Core running while the map is open, so it is off by default.",
  },
} as const;
export type FlagId = keyof typeof FLAGS;

const fromUrl = (): Set<string> => {
  try {
    return new Set((new URLSearchParams(window.location.search).get("labs") ?? "").split(",").filter(Boolean));
  } catch {
    return new Set();
  }
};
const urlFlags = typeof window === "undefined" ? new Set<string>() : fromUrl();
let saved: Partial<Record<FlagId, boolean>> = load("labs", {});
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

export function flagOn(id: FlagId): boolean {
  return urlFlags.has(id) || saved[id] === true;
}
export function setFlag(id: FlagId, on: boolean) {
  saved = { ...saved, [id]: on };
  save("labs", saved);
  listeners.forEach((l) => l());
}
export function useFlag(id: FlagId): boolean {
  return useSyncExternalStore(subscribe, () => flagOn(id));
}
