import { useSyncExternalStore } from "react";
import { actForApp, readForApp } from "../data/client";
import { isHostedWeb, isTauri } from "../lib/env";
import { normaliseSettings, DEFAULT_SETTINGS, type AutonomyLevel, type AutonomySettings } from "./autonomyRules";

// The level control's store on this device. The rules live in autonomyRules.ts; the site keeps its
// own copy of the ceiling (server/opsControl.ts) and the missions engine enforces that one.
export * from "./autonomyRules";

// ---- Settings store (this device) ---------------------------------------------------------------

export const SETTINGS_KEY = "atlas:mission-control-autonomy";

export interface AutonomyChange {
  at: string;
  from: AutonomyLevel;
  to: AutonomyLevel;
}

interface Stored {
  settings: AutonomySettings;
  changes: AutonomyChange[];
}

function readStored(): Stored {
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(SETTINGS_KEY);
    const v = raw ? (JSON.parse(raw) as Partial<Stored>) : {};
    return { settings: normaliseSettings(v.settings), changes: Array.isArray(v.changes) ? v.changes.slice(0, 50) : [] };
  } catch {
    return { settings: DEFAULT_SETTINGS, changes: [] };
  }
}

let stored: Stored = readStored();
const subs = new Set<() => void>();

function keep(next: Stored) {
  stored = next;
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(SETTINGS_KEY, JSON.stringify(stored));
  } catch {
    /* storage blocked: kept for this window */
  }
  subs.forEach((f) => f());
}

/**
 * The site's copy is the one the missions engine enforces, so it wins: the control shows it once it
 * loads, on the hosted page and in the Mac app (website sync key). Without sync the Mac keeps this
 * device's copy for its chat path.
 */
let siteRead = false;
export async function syncAutonomyFromSite(fetcher: typeof fetch = fetch): Promise<boolean> {
  if (isTauri()) {
    const r = await readForApp<{ settings?: unknown }>("ops/autonomy");
    if (r.state !== "ready") return false;
    const settings = normaliseSettings(r.value.settings);
    if (JSON.stringify(settings) !== JSON.stringify(stored.settings)) keep({ ...stored, settings });
    return true;
  }
  if (!isHostedWeb()) return false;
  try {
    const r = await fetcher("/api/ops/autonomy", { credentials: "same-origin", cache: "no-store" });
    if (!r.ok) return false;
    const body = (await r.json()) as { settings?: unknown };
    const settings = normaliseSettings(body.settings);
    if (JSON.stringify(settings) !== JSON.stringify(stored.settings)) keep({ ...stored, settings });
    return true;
  } catch {
    return false;
  }
}

/** Where a change ended up: saved on the site, not reached (the site keeps its last ceiling), or this device only (Mac app). */
export type AutonomySave = "saved" | "not_reached" | "this_device";

/** Sends Khaneil's change to the site. Lowering takes effect there at once; a failure leaves the site as it was. */
async function sendToSite(settings: AutonomySettings, fetcher: typeof fetch = fetch): Promise<AutonomySave> {
  if (isTauri()) {
    const r = await actForApp("ops/autonomy", settings, "change the autonomy ceiling");
    return r.ok ? "saved" : r.status === 0 && /website sync/i.test(r.body.message ?? "") ? "this_device" : "not_reached";
  }
  if (!isHostedWeb()) return "this_device";
  try {
    const r = await fetcher("/api/ops/autonomy", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(settings) });
    return r.ok ? "saved" : "not_reached";
  } catch {
    return "not_reached";
  }
}

export const useAutonomy = () =>
  useSyncExternalStore(
    (f) => {
      subs.add(f);
      if (!siteRead) {
        siteRead = true;
        void syncAutonomyFromSite();
      }
      return () => void subs.delete(f);
    },
    () => stored,
    () => stored,
  );

export const currentAutonomy = () => stored.settings;

/** Called only from the level control and limit fields Khaneil uses. Each level change is kept in a local log. */
export function setAutonomy(patch: Partial<AutonomySettings>, at = new Date().toISOString()): Promise<AutonomySave> {
  const next = normaliseSettings({ ...stored.settings, ...patch });
  const changes = next.level !== stored.settings.level ? [{ at, from: stored.settings.level, to: next.level }, ...stored.changes].slice(0, 50) : stored.changes;
  keep({ settings: next, changes });
  return sendToSite(next);
}
