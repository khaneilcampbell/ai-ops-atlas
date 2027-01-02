import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { markSeen, seenTours, shouldAutoOpen, TOOL_TOURS, type ToolId } from "./tools";

// Where each tool's tour is started, and the files whose screen its parts must be on.
const SCREENS: Record<ToolId, string[]> = {
  "knowledge-review": ["src/views/library/KnowledgeReview.tsx"],
  "add-knowledge": ["src/views/library/KnowledgeReview.tsx"],
  library: ["src/views/library/IntelligenceLibrary.tsx"],
  compass: ["src/views/strategy/LifeStrategy.tsx"],
  explorer: ["src/views/intel/IntelligenceExplorer.tsx"],
  workflows: ["src/views/workflows/WorkflowIntelligence.tsx"],
  tasks: ["src/views/tasks/TaskCenter.tsx"],
};

// Tests run without a browser: a plain in-memory local storage stands in for it.
const data = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => data.get(key) ?? null,
  setItem: (key: string, value: string) => void data.set(key, value),
  removeItem: (key: string) => void data.delete(key),
  clear: () => data.clear(),
});

const read = (f: string) => readFileSync(f, "utf8");

describe("quick tool tutorials", () => {
  beforeEach(() => localStorage.clear());

  it("has a short tour for every tool, in plain words that fit the card", () => {
    for (const t of Object.values(TOOL_TOURS)) {
      expect(t.steps.length, t.id).toBeGreaterThanOrEqual(3);
      expect(t.steps.length, t.id).toBeLessThanOrEqual(7);
      expect(new Set(t.steps.map((s) => s.id)).size, t.id).toBe(t.steps.length);
      for (const s of t.steps) {
        expect(s.title.length, `${t.id}/${s.id}`).toBeGreaterThan(3);
        expect(s.body.length, `${t.id}/${s.id}`).toBeLessThan(380);
        // A tool's tour stays on the tool: it never opens another page.
        expect(s.view, `${t.id}/${s.id}`).toBeUndefined();
      }
    }
  });

  it("is started from each tool's own screen", () => {
    for (const id of Object.keys(TOOL_TOURS) as ToolId[]) {
      expect(SCREENS[id].map(read).join("\n"), id).toContain(`<HowItWorks tool="${id}"`);
    }
  });

  it("only lights up parts the tool really has", () => {
    for (const [id, t] of Object.entries(TOOL_TOURS) as [ToolId, (typeof TOOL_TOURS)[ToolId]][]) {
      const src = SCREENS[id].map(read).join("\n");
      for (const s of t.steps) {
        for (const sel of s.target ?? []) {
          // Every class the selector names is a class the screen draws.
          const classes = sel.match(/\.[a-z][a-z0-9-]*/g) ?? [];
          expect(classes.length, `${id}/${s.id}: ${sel}`).toBeGreaterThan(0);
          for (const c of classes) expect(src, `${id}/${s.id}: ${c}`).toMatch(new RegExp(`className=[{"\`][^>]*\\b${c.slice(1)}\\b`));
        }
      }
    }
  });

  it("opens by itself once per tool, and never under test automation", () => {
    expect(shouldAutoOpen("knowledge-review", [], false)).toBe(true);
    expect(shouldAutoOpen("knowledge-review", [], true)).toBe(false);
    markSeen("knowledge-review");
    markSeen("knowledge-review");
    expect(seenTours()).toEqual(["knowledge-review"]);
    expect(shouldAutoOpen("knowledge-review", seenTours(), false)).toBe(false);
    expect(shouldAutoOpen("tasks", seenTours(), false)).toBe(true);
  });

  it("ignores a broken or unknown seen list", () => {
    localStorage.setItem("atlas:toolTutorials.seen", JSON.stringify(["nope", 3, "tasks"]));
    expect(seenTours()).toEqual(["tasks"]);
    localStorage.setItem("atlas:toolTutorials.seen", "{bad");
    expect(seenTours()).toEqual([]);
  });

  it("promises nothing the tools don't do: no tour step approves, sends or spends for you", () => {
    const all = Object.values(TOOL_TOURS).flatMap((t) => t.steps.map((s) => s.body)).join(" ");
    expect(all).not.toMatch(/automatically (approve|send|spend)/i);
  });
});
