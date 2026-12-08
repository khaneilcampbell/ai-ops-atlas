import { useSyncExternalStore } from "react";
import { load, save } from "../lib/storage";

/**
 * City life settings (Living City step 8), kept on this device only (local storage "atlas:city-life"):
 *
 * - Pace: how long agents stay at each outing (Relaxed lingers, Busy moves on sooner). It is the simulation's speed for
 *   free time; it never changes when real work happens, which always follows verified runs on real time.
 * - Calm map: the 3D city stops animating and redraws only when you move the camera, the same as the system's
 *   Reduce motion setting (which turns it on by itself).
 */
export type CityPace = "relaxed" | "normal" | "busy";
export const PACE_CHOICES: { pace: CityPace; label: string; hint: string }[] = [
  { pace: "relaxed", label: "Relaxed", hint: "Agents linger longer at each outing" },
  { pace: "normal", label: "Normal", hint: "The usual pace" },
  { pace: "busy", label: "Busy", hint: "Agents move on sooner, so more outings fit in a day" },
];
/** How each pace scales an outing's stay. */
export const PACE_STAY: Record<CityPace, number> = { relaxed: 1.6, normal: 1, busy: 0.6 };

export interface CityLifeSettings {
  pace: CityPace;
  calm: boolean;
}

const KEY = "city-life";
export const DEFAULT_CITY_LIFE: CityLifeSettings = { pace: "normal", calm: false };

export function readCityLife(raw: unknown): CityLifeSettings {
  const v = (raw && typeof raw === "object" ? raw : {}) as Partial<CityLifeSettings>;
  return { pace: PACE_CHOICES.some((c) => c.pace === v.pace) ? (v.pace as CityPace) : "normal", calm: v.calm === true };
}

let settings = readCityLife(load<unknown>(KEY, DEFAULT_CITY_LIFE));
const watchers = new Set<() => void>();

export function setCityLife(next: Partial<CityLifeSettings>) {
  settings = readCityLife({ ...settings, ...next });
  save(KEY, settings);
  watchers.forEach((w) => w());
}

export function useCityLife(): CityLifeSettings {
  return useSyncExternalStore(
    (w) => {
      watchers.add(w);
      return () => watchers.delete(w);
    },
    () => settings,
    () => settings,
  );
}
