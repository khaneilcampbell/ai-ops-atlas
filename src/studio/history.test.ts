import { describe, expect, it } from "vitest";
import { canRedo, canUndo, GROUP_WINDOW_MS, record, redo, startHistory, undo } from "./history";

describe("studio history", () => {
  it("undoes and redoes", () => {
    let h = startHistory(0);
    h = record(h, 1, "one", { now: 0 });
    h = record(h, 2, "two", { now: 10_000 });
    expect(h.present).toBe(2);
    h = undo(h);
    expect(h.present).toBe(1);
    expect(canRedo(h)).toBe(true);
    h = redo(h);
    expect(h.present).toBe(2);
    h = undo(undo(h));
    expect(h.present).toBe(0);
    expect(canUndo(h)).toBe(false);
    expect(undo(h)).toBe(h);
  });
  it("a new change clears redo", () => {
    let h = record(startHistory("a"), "b", "b", { now: 0 });
    h = record(undo(h), "c", "c", { now: 1 });
    expect(canRedo(h)).toBe(false);
  });
  it("folds a continuous gesture (100 drag positions) into one undo step", () => {
    let h = startHistory({ x: 0 });
    for (let i = 1; i <= 100; i++) h = record(h, { x: i }, `x=${i}`, { group: "drag:hq", now: i * 10 });
    expect(h.past).toHaveLength(1);
    expect(undo(h).present).toEqual({ x: 0 });
  });
  it("starts a new step after the grouping window", () => {
    let h = record(startHistory(0), 1, "a", { group: "g", now: 0 });
    h = record(h, 2, "b", { group: "g", now: GROUP_WINDOW_MS + 1 });
    expect(h.past).toHaveLength(2);
  });
  it("ignores no-op changes and gestures that end where they began", () => {
    let h = startHistory(5);
    expect(record(h, 5, "same")).toBe(h);
    h = record(h, 6, "a", { group: "g", now: 0 });
    h = record(h, 5, "back", { group: "g", now: 1 });
    expect(h.past).toHaveLength(0);
  });
});
