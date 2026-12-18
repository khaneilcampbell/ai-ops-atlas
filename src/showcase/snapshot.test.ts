import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEPARTMENTS } from "../missions/departments";
import { ARCHITECTURE, CHAPTERS, departments, FLAGSHIP, GOVERNANCE, PRODUCTION, STACK } from "./snapshot";

/** Every string the Showcase can put on screen. */
const shown = () => JSON.stringify({ CHAPTERS, ARCHITECTURE, STACK, GOVERNANCE, FLAGSHIP, depts: departments() });

describe("Showcase snapshot is sanitized (Khaneil, 2026-12-18: no secrets, personal, financial or infrastructure data)", () => {
  it("holds no secret, email, link, account or version id", () => {
    const s = shown();
    expect(s).not.toMatch(/[\w.+-]+@[\w-]+\.\w+/);
    expect(s).not.toMatch(/https?:\/\//);
    expect(s).not.toMatch(/\b(sk|pk|rk|whsec|ghp|gho)_[A-Za-z0-9]/);
    expect(s).not.toMatch(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/);
    expect(s).not.toMatch(/\b[0-9a-f]{32}\b/);
    expect(s).not.toMatch(/khancam|benjaire|stripe|robinhood|etsy|supabase\.co|pages\.dev/i);
  });

  it("shows money only as spend caps", () => {
    const amounts = shown().match(/\$\d[\d,.]*/g) ?? [];
    for (const a of amounts) expect([`$${FLAGSHIP.budgetUsd.toFixed(2)}`, "$3", "$10", "$2"]).toContain(a.replace(/[,.]$/, ""));
  });

  it("names people only as the agent personas from the mission contracts", () => {
    const personas = new Set(DEPARTMENTS.flatMap((d) => d.leads.map((l) => l.person)));
    for (const d of departments()) for (const l of d.leads) expect(personas.has(l.split(",")[0])).toBe(true);
    expect(shown()).not.toMatch(/khaneil|campbell|\.com\b|career|job search|personal/i);
  });

  it("keeps every production number sourced and the counts consistent", () => {
    for (const c of CHAPTERS) for (const m of c.metrics ?? []) expect(m.source.length, m.label).toBeGreaterThan(3);
    expect(PRODUCTION.agentRunsSucceeded30d).toBeLessThanOrEqual(PRODUCTION.agentRuns30d);
    expect(PRODUCTION.workflowsPublished).toBeLessThanOrEqual(PRODUCTION.workflows);
    expect(CHAPTERS.map((c) => c.id)).toEqual(["overview", "city", "architecture", "agents", "stack", "governance", "flagship"]);
  });

  it("marks a department live only when a published workflow runs its work", () => {
    const live = departments().filter((d) => d.live).map((d) => d.id);
    expect(live).toContain("security_infrastructure");
    expect(live).not.toContain("agent_operations");
  });

  it("The Showcase and its snapshot import no store, server client or write action", () => {
    for (const f of ["src/views/showcase/Showcase.tsx", "src/showcase/snapshot.ts"]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/fetch\(|localStorage|sessionStorage|useAtlas|\/api\/|invoke\(|from "\.\.\/\.\.\/(state|actions)|from "\.\.\/(state|actions|data)/);
    }
  });

});
