import { describe, expect, it } from "vitest";
import { SMART_COLLECTIONS, collectionById, inCollection } from "./collections";

const v = (title: string, agent = "someone", workflow: string | null = null, category?: never) => ({ title, agent, workflow, category });

describe("Smart collections", () => {
  it("has the nine named collections with unique ids", () => {
    expect(SMART_COLLECTIONS.map((c) => c.name)).toEqual([
      "Atlas System Health",
      "Benjaire Business Intelligence",
      "Website Operations",
      "Security Intelligence",
      "Career & Portfolio",
      "Financial Intelligence",
      "Engineering & Release",
      "Research & Development",
      "Executive Briefings",
    ]);
    expect(new Set(SMART_COLLECTIONS.map((c) => c.id)).size).toBe(9);
  });

  it("matches by words, agent or category, and an output can sit in several", () => {
    expect(inCollection("system-health", v("System Health Check report"))).toBe(true);
    expect(inCollection("website-ops", v("Weekly status", "site-builder"))).toBe(true);
    expect(inCollection("financial", { title: "x", agent: "a", workflow: null, category: "financial" })).toBe(true);
    expect(inCollection("executive", v("Weekly security briefing"))).toBe(true);
    expect(inCollection("security", v("Weekly security briefing"))).toBe(true);
    expect(inCollection("career", v("System Health Check report"))).toBe(false);
    expect(inCollection("nope", v("anything"))).toBe(false);
    expect(collectionById("research")?.name).toBe("Research & Development");
  });
});
