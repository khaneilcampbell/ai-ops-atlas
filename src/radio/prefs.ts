import { load, save } from "../lib/storage";

// Atlas Radio preferences, kept in Atlas's local preferences (`atlas:radio`), like the city sound.
// Only references and choices are stored: playlist ids and names Apple returned, labels, volume.
// No audio, no Apple ID, no tokens (MusicKit keeps its own Music User Token in the browser).

export const RADIO_PREFS_KEY = "radio";

export const DEFAULT_CATEGORIES = [
  { id: "executive-focus", label: "Executive Focus" },
  { id: "deep-work", label: "Deep Work" },
  { id: "engineering", label: "Engineering Sessions" },
  { id: "business-ops", label: "Business Operations" },
  { id: "creative", label: "Creative Mode" },
  { id: "after-hours", label: "After Hours" },
  { id: "favorites", label: "Personal Favorites" },
] as const;

export interface PlaylistRef {
  id: string;
  name: string;
}

export interface RadioCategory {
  id: string;
  label: string;
  playlists: PlaylistRef[];
}

export interface RadioPrefs {
  v: 1;
  /** 0 to 1. Applied when Apple Music starts and whenever it's changed in Atlas. */
  volume: number;
  defaultPlaylist: PlaylistRef | null;
  /** Atlas-only favorites; nothing is changed in Apple Music. */
  favorites: PlaylistRef[];
  categories: RadioCategory[];
  /** Show the mini player under the header button while something is playing. */
  miniPlayer: boolean;
  /** Reconnect Apple Music in the background when Atlas opens, if it was connected before. */
  reconnectOnOpen: boolean;
  /** Set after a successful connection, so Atlas knows it may start MusicKit quietly next time. */
  wasConnected: boolean;
  /**
   * Building → category suggestions (keys are map selection keys such as "service:financial:banks").
   * A building only ever suggests; Atlas never changes what's playing on its own.
   */
  buildingSuggestions: Record<string, string>;
}

export const DEFAULT_PREFS: RadioPrefs = {
  v: 1,
  volume: 0.7,
  defaultPlaylist: null,
  favorites: [],
  categories: DEFAULT_CATEGORIES.map((c) => ({ ...c, playlists: [] })),
  miniPlayer: true,
  reconnectOnOpen: true,
  wasConnected: false,
  buildingSuggestions: {},
};

const clamp01 = (n: unknown, d: number) => (typeof n === "number" && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : d);
const refs = (v: unknown): PlaylistRef[] =>
  Array.isArray(v) ? v.filter((p): p is PlaylistRef => !!p && typeof p.id === "string" && typeof p.name === "string").map(({ id, name }) => ({ id, name })) : [];

/** Reads saved prefs defensively: unknown or broken fields fall back to defaults. */
export function normalizePrefs(raw: unknown): RadioPrefs {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<RadioPrefs>;
  const saved = Array.isArray(r.categories) ? r.categories.filter((c) => c && typeof c.id === "string") : [];
  // Every default category is always present; custom ones the person added are kept after them.
  const categories: RadioCategory[] = [
    ...DEFAULT_CATEGORIES.map((d) => {
      const s = saved.find((c) => c.id === d.id);
      return { id: d.id, label: typeof s?.label === "string" && s.label.trim() ? s.label.trim() : d.label, playlists: refs(s?.playlists) };
    }),
    ...saved.filter((c) => !DEFAULT_CATEGORIES.some((d) => d.id === c.id) && typeof c.label === "string").map((c) => ({ id: c.id, label: c.label, playlists: refs(c.playlists) })),
  ];
  const dp = refs(r.defaultPlaylist ? [r.defaultPlaylist] : [])[0] ?? null;
  const bs = r.buildingSuggestions && typeof r.buildingSuggestions === "object" ? Object.fromEntries(Object.entries(r.buildingSuggestions).filter(([, v]) => typeof v === "string")) : {};
  return {
    v: 1,
    volume: clamp01(r.volume, DEFAULT_PREFS.volume),
    defaultPlaylist: dp,
    favorites: refs(r.favorites),
    categories,
    miniPlayer: r.miniPlayer !== false,
    reconnectOnOpen: r.reconnectOnOpen !== false,
    wasConnected: r.wasConnected === true,
    buildingSuggestions: bs,
  };
}

export const loadPrefs = (): RadioPrefs => normalizePrefs(load<unknown>(RADIO_PREFS_KEY, null));
export const savePrefs = (p: RadioPrefs) => save(RADIO_PREFS_KEY, p);

export const isFavorite = (p: RadioPrefs, id: string) => p.favorites.some((f) => f.id === id);

export function toggleFavorite(p: RadioPrefs, pl: PlaylistRef): RadioPrefs {
  return { ...p, favorites: isFavorite(p, pl.id) ? p.favorites.filter((f) => f.id !== pl.id) : [...p.favorites, { id: pl.id, name: pl.name }] };
}

export const categoriesOf = (p: RadioPrefs, id: string) => p.categories.filter((c) => c.playlists.some((x) => x.id === id)).map((c) => c.id);

/** Adds the playlist to the category, or removes it if it's already there. */
export function toggleCategory(p: RadioPrefs, categoryId: string, pl: PlaylistRef): RadioPrefs {
  return {
    ...p,
    categories: p.categories.map((c) =>
      c.id !== categoryId ? c : { ...c, playlists: c.playlists.some((x) => x.id === pl.id) ? c.playlists.filter((x) => x.id !== pl.id) : [...c.playlists, { id: pl.id, name: pl.name }] },
    ),
  };
}

export function renameCategory(p: RadioPrefs, categoryId: string, label: string): RadioPrefs {
  const l = label.trim().slice(0, 40);
  if (!l) return p;
  return { ...p, categories: p.categories.map((c) => (c.id === categoryId ? { ...c, label: l } : c)) };
}

/** Building → playlists it would suggest. Empty when nothing is assigned. Never starts playback. */
export function suggestionFor(p: RadioPrefs, buildingKey: string): { category: RadioCategory; playlists: PlaylistRef[] } | null {
  const id = p.buildingSuggestions[buildingKey];
  const category = id ? p.categories.find((c) => c.id === id) : undefined;
  return category && category.playlists.length ? { category, playlists: category.playlists } : null;
}

export function setBuildingSuggestion(p: RadioPrefs, buildingKey: string, categoryId: string | null): RadioPrefs {
  const next = { ...p.buildingSuggestions };
  if (categoryId) next[buildingKey] = categoryId;
  else delete next[buildingKey];
  return { ...p, buildingSuggestions: next };
}
