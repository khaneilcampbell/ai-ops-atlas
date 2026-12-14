import { useSyncExternalStore } from "react";
import { load, save } from "../lib/storage";
import type { CustomCollection } from "./collections";

// The Library's per-device preferences: favorites, pinned documents, recently viewed, the full library's view mode
// and Khaneil's own saved collections. Kept in this device's storage under atlas:library-prefs
// (ids and filter values only, never file contents). A new key, so no older store is changed.

export const VIEW_MODES = ["list", "grid", "table", "timeline", "collection", "execution"] as const;
export type ViewMode = (typeof VIEW_MODES)[number];

export interface LibraryPrefs {
  favorites: string[];
  /** Documents pinned to the top of the full library's list, newest pin first. */
  pinned: string[];
  recent: { id: string; at: string }[];
  view: ViewMode;
  columns: string[];
  collections: CustomCollection[];
  /** Whether the full library's side panels are collapsed. */
  navCollapsed: boolean;
  panelCollapsed: boolean;
}

export const PREFS_KEY = "library-prefs";
export const MAX_RECENT = 30;
export const MAX_PINNED = 50;
export const DEFAULT_COLUMNS = ["name", "type", "category", "agent", "version", "status", "size", "updated"];
const DEFAULTS: LibraryPrefs = { favorites: [], pinned: [], recent: [], view: "list", columns: DEFAULT_COLUMNS, collections: [], navCollapsed: false, panelCollapsed: false };

/** Reads stored prefs, keeping only well-formed values so an old or hand-edited copy can't break the page. */
export function parsePrefs(raw: unknown): LibraryPrefs {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<LibraryPrefs>;
  const ids = (a: unknown) => (Array.isArray(a) ? a.filter((x): x is string => typeof x === "string" && /^out_[0-9a-f]{20}$/.test(x)) : []);
  return {
    favorites: [...new Set(ids(r.favorites))].slice(0, 500),
    pinned: [...new Set(ids(r.pinned))].slice(0, MAX_PINNED),
    recent: Array.isArray(r.recent) ? r.recent.filter((x) => x && /^out_[0-9a-f]{20}$/.test(String(x.id)) && !Number.isNaN(Date.parse(String(x.at)))).slice(0, MAX_RECENT) : [],
    view: (VIEW_MODES as readonly string[]).includes(String(r.view)) ? (r.view as ViewMode) : "list",
    columns: Array.isArray(r.columns) && r.columns.every((c) => typeof c === "string") && r.columns.length ? r.columns : DEFAULT_COLUMNS,
    collections: Array.isArray(r.collections) ? r.collections.filter((c) => c && typeof c.id === "string" && typeof c.name === "string" && c.query && typeof c.query === "object").slice(0, 50) : [],
    navCollapsed: !!r.navCollapsed,
    panelCollapsed: !!r.panelCollapsed,
  };
}

let state: LibraryPrefs | null = null;
const subs = new Set<() => void>();
const get = () => (state ??= parsePrefs(load<unknown>(PREFS_KEY, DEFAULTS)));
function set(next: LibraryPrefs) {
  state = next;
  save(PREFS_KEY, next);
  subs.forEach((f) => f());
}

export const libraryPrefs = get;
export function useLibraryPrefs(): LibraryPrefs {
  return useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), get, () => DEFAULTS);
}

export function toggleFavorite(id: string) {
  const p = get();
  set({ ...p, favorites: p.favorites.includes(id) ? p.favorites.filter((x) => x !== id) : [id, ...p.favorites] });
}

/** Pins or unpins a document. A new pin goes first; past MAX_PINNED the oldest pin drops off. */
export function togglePin(id: string) {
  const p = get();
  set({ ...p, pinned: p.pinned.includes(id) ? p.pinned.filter((x) => x !== id) : [id, ...p.pinned].slice(0, MAX_PINNED) });
}

/** The current list split for the Pinned group: pinned items first (in pin order), then the rest. */
export function splitPinned<T extends { id: string }>(items: T[], pinned: string[]): { pinned: T[]; rest: T[] } {
  const order = new Map(pinned.map((id, i) => [id, i]));
  const top = items.filter((o) => order.has(o.id)).sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  return { pinned: top, rest: items.filter((o) => !order.has(o.id)) };
}

export function markViewed(id: string, at = new Date().toISOString()) {
  const p = get();
  set({ ...p, recent: [{ id, at }, ...p.recent.filter((r) => r.id !== id)].slice(0, MAX_RECENT) });
}

export function updatePrefs(change: Partial<LibraryPrefs>) {
  set({ ...get(), ...change });
}

export function saveCollection(c: CustomCollection) {
  const p = get();
  set({ ...p, collections: [...p.collections.filter((x) => x.id !== c.id), c] });
}

export function removeCollection(id: string) {
  const p = get();
  set({ ...p, collections: p.collections.filter((x) => x.id !== id) });
}

/** Tests only. */
export function resetPrefsForTest() {
  state = null;
}
