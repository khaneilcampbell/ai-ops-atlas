import { beforeEach, describe, expect, it, vi } from "vitest";
import { fixFolder, setFixFolder, validFolder } from "./handoffStore";

const mem = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
});

describe("Fix with Claude folder", () => {
  beforeEach(() => localStorage.clear());

  it("saves, reads and clears the folder on this device", () => {
    expect(fixFolder()).toBeUndefined();
    expect(setFixFolder(" /Users/me/ai-ops-atlas/ ")).toBe("/Users/me/ai-ops-atlas");
    expect(fixFolder()).toBe("/Users/me/ai-ops-atlas");
    expect(setFixFolder("")).toBeUndefined();
    expect(fixFolder()).toBeUndefined();
  });

  it("refuses relative paths and control characters", () => {
    expect(validFolder("ai-ops-atlas")).toBeUndefined();
    expect(validFolder("/a\nb")).toBeUndefined();
    expect(validFolder("~/Documents/GitHub/ai-ops-atlas")).toBe("~/Documents/GitHub/ai-ops-atlas");
    localStorage.setItem("atlas.fixFolder.v1", "relative/path");
    expect(fixFolder()).toBeUndefined();
  });
});
