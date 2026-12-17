import { beforeEach, describe, expect, it, vi } from "vitest";

const data = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => data.get(key) ?? null,
  setItem: (key: string, value: string) => void data.set(key, value),
  removeItem: (key: string) => void data.delete(key),
  clear: () => data.clear(),
  key: (i: number) => [...data.keys()][i] ?? null,
  get length() {
    return data.size;
  },
});

const { MAX_PINNED, MAX_RECENT, libraryPrefs, markViewed, parsePrefs, removeCollection, resetPrefsForTest, saveCollection, splitPinned, toggleFavorite, togglePin, updatePrefs } = await import("./prefs");

const ID = (n: number) => `out_${n.toString(16).padStart(20, "0")}`;

describe("Library prefs on this device", () => {
  beforeEach(() => {
    localStorage.clear();
    resetPrefsForTest();
  });

  it("drops anything malformed from a stored copy", () => {
    const p = parsePrefs({ favorites: [ID(1), "bad", ID(1), 3], recent: [{ id: ID(2), at: "2026-12-04T00:00:00Z" }, { id: "x", at: "y" }], view: "weird", collections: [{ id: "c", name: "C", query: {} }, { id: 1 }] });
    expect(p.favorites).toEqual([ID(1)]);
    expect(p.recent.map((r) => r.id)).toEqual([ID(2)]);
    expect(p.view).toBe("list");
    expect(p.collections.map((c) => c.id)).toEqual(["c"]);
    expect(parsePrefs(null).favorites).toEqual([]);
  });

  it("toggles favorites, keeps recent newest first and capped, and persists", () => {
    toggleFavorite(ID(1));
    toggleFavorite(ID(2));
    toggleFavorite(ID(1));
    expect(libraryPrefs().favorites).toEqual([ID(2)]);
    for (let i = 0; i < MAX_RECENT + 5; i++) markViewed(ID(i), new Date(Date.UTC(2026, 11, 4, 0, i)).toISOString());
    markViewed(ID(3));
    expect(libraryPrefs().recent[0].id).toBe(ID(3));
    expect(libraryPrefs().recent).toHaveLength(MAX_RECENT);
    updatePrefs({ view: "table" });
    saveCollection({ id: "mine", name: "Mine", query: { q: "health" } });
    resetPrefsForTest();
    expect(libraryPrefs().view).toBe("table");
    expect(libraryPrefs().collections[0].name).toBe("Mine");
    removeCollection("mine");
    expect(libraryPrefs().collections).toEqual([]);
  });
});

describe("Pinned documents", () => {
  const id = (n: number) => `out_${n.toString(16).padStart(20, "0")}`;
  beforeEach(() => resetPrefsForTest());

  it("keeps older stores working: no pinned list means none pinned, junk is dropped", () => {
    expect(parsePrefs({ favorites: [id(1)] }).pinned).toEqual([]);
    expect(parsePrefs({ pinned: [id(2), "nope", 4, id(2)] }).pinned).toEqual([id(2)]);
  });

  it("pins newest first, unpins, and caps the list", () => {
    togglePin(id(1));
    togglePin(id(2));
    expect(libraryPrefs().pinned).toEqual([id(2), id(1)]);
    togglePin(id(1));
    expect(libraryPrefs().pinned).toEqual([id(2)]);
    for (let i = 10; i < 10 + MAX_PINNED + 5; i++) togglePin(id(i));
    expect(libraryPrefs().pinned).toHaveLength(MAX_PINNED);
  });

  it("puts pinned items of the current list on top in pin order and leaves the rest in place", () => {
    const items = [1, 2, 3, 4].map((n) => ({ id: id(n) }));
    const { pinned, rest } = splitPinned(items, [id(3), id(9), id(1)]);
    expect(pinned.map((o) => o.id)).toEqual([id(3), id(1)]);
    expect(rest.map((o) => o.id)).toEqual([id(2), id(4)]);
  });
});
