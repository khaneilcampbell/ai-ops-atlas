import { describe, expect, it } from "vitest";
import { memoryBackend } from "../lib/storage";
import { applyNavEdit, DEFAULT_NAV } from "./navigation";
import { integrityOf, MAX_REVISIONS, parseStudio, recoveryRequested, StudioConflict, StudioStore, type StudioFile } from "./store";

const moved = applyNavEdit(DEFAULT_NAV, { kind: "move", id: "agents", to: 0 });
const renamed = applyNavEdit(moved, { kind: "rename", id: "tasks", label: "To-do" });

function fresh(initial: string | null = null) {
  const backend = memoryBackend(initial);
  let t = 0;
  return { backend, store: new StudioStore(backend, () => new Date(Date.UTC(2026, 11, 19, 0, 0, t++))) };
}

describe("studio store", () => {
  it("starts on the defaults with no problem", () => {
    const { store } = fresh();
    expect(store.get()).toMatchObject({ nav: DEFAULT_NAV, revision: 0, problem: null });
  });

  it("persists a change that survives a restart (new store over the same file)", () => {
    const { backend, store } = fresh();
    store.save(moved, "Moved Agents to position 1", 0);
    const again = new StudioStore(backend);
    expect(again.get().nav).toEqual(moved);
    expect(again.get().revision).toBe(1);
    expect(again.get().revisions[0]).toMatchObject({ revision: 1, source: "studio", actor: "owner", scope: "device", summary: "Moved Agents to position 1" });
  });

  it("refuses an invalid config and writes nothing", () => {
    const { backend, store } = fresh();
    expect(() => store.save({ version: 1, sidebar: [{ id: "settings", hidden: true }] }, "x", 0)).toThrow(/can't be hidden/);
    expect(backend.read()).toBeNull();
  });

  it("refuses a stale revision as a conflict instead of last-write-wins", () => {
    const { backend, store } = fresh();
    const other = new StudioStore(backend);
    store.save(moved, "window A", 0);
    let err: unknown;
    try {
      other.save(renamed, "window B", 0);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(StudioConflict);
    expect((err as StudioConflict).current.nav).toEqual(moved);
    expect(new StudioStore(backend).get().nav).toEqual(moved);
  });

  it("restores an earlier revision as a new revision, keeping history", () => {
    const { store } = fresh();
    store.save(moved, "a", 0);
    store.save(renamed, "b", 1);
    const s = store.restore(1);
    expect(s.nav).toEqual(moved);
    expect(s.revision).toBe(3);
    expect(s.revisions.map((r) => r.source)).toEqual(["restore", "studio", "studio"]);
  });

  it("reset to defaults is a revision too", () => {
    const { store } = fresh();
    store.save(moved, "a", 0);
    expect(store.resetToDefaults()).toMatchObject({ nav: DEFAULT_NAV, revision: 2 });
  });

  it("keeps a bounded history", () => {
    const { store } = fresh();
    for (let i = 0; i < MAX_REVISIONS + 5; i++) store.save(i % 2 ? DEFAULT_NAV : moved, `s${i}`, i);
    expect(store.get().revisions).toHaveLength(MAX_REVISIONS);
    expect(store.get().revision).toBe(MAX_REVISIONS + 5);
  });

  it("does not add a revision when nothing changed", () => {
    const { store } = fresh();
    store.save(moved, "a", 0);
    expect(store.save(moved, "again", 1).revision).toBe(1);
  });
});

describe("recovery", () => {
  const rev = (n: number, nav = moved) => ({ revision: n, at: "2026-12-19T00:00:00Z", source: "studio", actor: "owner", scope: "device", summary: `r${n}`, nav, integrity: integrityOf(nav) });

  it("falls back to the last known good revision when the newest is damaged, and says so", () => {
    const file: StudioFile = { version: 1, configId: "workspace-navigation", revisions: [{ ...rev(2, renamed), integrity: "bad" } as never, rev(1) as never] };
    const s = parseStudio(JSON.stringify(file));
    expect(s.nav).toEqual(moved);
    expect(s.revision).toBe(2);
    expect(s.problem).toMatch(/last known good/);
  });

  it("uses the defaults with a visible problem for an unreadable or unknown file", () => {
    expect(parseStudio("{not json").problem).toMatch(/unreadable/);
    expect(parseStudio(JSON.stringify({ version: 9, revisions: [] })).problem).toMatch(/newer or unknown/);
    expect(parseStudio("{not json").nav).toEqual(DEFAULT_NAV);
  });

  it("refuses a tampered config inside an otherwise valid file", () => {
    const evil = { version: 1, sidebar: [{ id: "agents", label: "<script>" }] };
    const file = { version: 1, configId: "workspace-navigation", revisions: [{ ...rev(1), nav: evil, integrity: integrityOf(evil as never) }] };
    const s = parseStudio(JSON.stringify(file));
    expect(s.nav).toEqual(DEFAULT_NAV);
    expect(s.problem).toMatch(/No saved sidebar passed/);
  });

  it("never writes over a damaged file just by reading it", () => {
    const { backend } = fresh("{not json");
    expect(backend.read()).toBe("{not json");
  });
});

describe("recovery switch", () => {
  it("turns on only for ?studio=off", () => {
    expect(recoveryRequested("?studio=off")).toBe(true);
    expect(recoveryRequested("?labs=x&studio=OFF")).toBe(true);
    expect(recoveryRequested("")).toBe(false);
    expect(recoveryRequested("?studio=on")).toBe(false);
    expect(recoveryRequested("?studio")).toBe(false);
  });
});
