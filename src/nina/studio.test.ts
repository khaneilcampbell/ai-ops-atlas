import { describe, expect, it } from "vitest";
import type { DashSection } from "./dashboard";
import { STUDIO_STATIONS, studioFloor, studioStations } from "./studio";

const row = (label: string, freshness: "live" | "stale" | "draft" | "off", extra: { id?: string; tone?: "good" | "warn" | "bad" } = {}) => ({ label, value: `${label} value`, source: "src", at: null, freshness, ...extra });

describe("Website Operations Studio", () => {
  it("takes the first shared floor without desks, never a desk floor", () => {
    expect(studioFloor([1])).toBe(2);
    expect(studioFloor([1, 2])).toBe(3);
    expect(studioFloor([1, 2, 3])).toBeNull();
  });

  it("every station stands for a capability and only reads dashboard rows", () => {
    expect(STUDIO_STATIONS.map((s) => s.id)).toEqual(["reliability", "engineering", "security", "search", "strategy"]);
    for (const s of STUDIO_STATIONS) expect(s.capability.length, s.id).toBeGreaterThan(10);
  });

  it("shows the worst row behind each station, and healthy only when something is live", () => {
    const sections: DashSection[] = [
      { title: "site", rows: [row("Website status", "live", { tone: "good" }), row("Monitor", "off", { id: "nina-website-reliability" })] },
      { title: "checks", rows: [row("Build", "live", { id: "site-ci", tone: "good" }), row("Lint", "live", { id: "site-workflow-lint", tone: "bad" }), row("Sec", "stale", { id: "security-check" })] },
      { title: "pda", rows: [row("Objectives", "draft")] },
      { title: "gaps", rows: [row("Search impressions", "off")] },
    ];
    const by = Object.fromEntries(studioStations(sections).map((s) => [s.id, s]));
    expect(by.reliability).toMatchObject({ state: "healthy", line: "Website status: Website status value" });
    expect(by.engineering).toMatchObject({ state: "failing", line: "Lint: Lint value" });
    expect(by.security.state).toBe("attention");
    expect(by.strategy.state).toBe("draft");
    expect(by.search.state).toBe("off");
    expect(studioStations([]).every((s) => s.state === "off")).toBe(true);
  });
});
