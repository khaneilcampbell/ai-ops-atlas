import { expect, it } from "vitest";
import { catalog } from "../catalog";
import { toProfile } from "./profile";
import { OPERATIONAL_LABEL, operationalState, telemetryFor } from "./telemetry";

const IDS = ["benjaire-product-lab", "benjaire-product-lab-research", "benjaire-product-lab-competitors", "benjaire-product-lab-customers", "benjaire-product-lab-scoring", "benjaire-product-lab-brief"];

it("shows Benjaire Product Lab as configured, not verified, until Atlas sees a run", () => {
  for (const id of IDS) {
    const agent = catalog.agents.find((a) => a.id === id)!;
    expect(agent, id).toBeDefined();
    expect(agent.observe).toBeUndefined();
    const project = catalog.projects.find((p) => p.id === agent.projectId);
    const profile = toProfile(agent, project);
    expect(profile.classification).toBe("A");
    expect(profile.governance.autonomy).toBe(1);
    const state = operationalState(profile, telemetryFor(agent, undefined, null));
    expect(OPERATIONAL_LABEL[state]).toBe("Configured, not verified");
  }
});

it("lists exactly the Gmail-to-Khaneil, Notion, web search, Atlas missions, making files, free Gemini, crew Claude and sandbox tool permissions on the lead agent", () => {
  const lead = catalog.agents.find((a) => a.id === "benjaire-product-lab")!;
  expect(lead.permissions).toHaveLength(8);
  // Approved sandbox tools (tool.run_sandboxed) added 2027-01-02, ATLAS-AGENT-DEV-001.
  expect(lead.permissions!.join(" ")).toContain("tool.run_sandboxed");
  // Claude Haiku first for her crew (intelligence.reason) added 2026-12-30 by Khaneil's card, free Gemini as backup.
  expect(lead.permissions!.join(" ")).toContain("intelligence.reason");
  // Free Gemini (intelligence.gemini_free) added 2026-12-19 by Khaneil's card, for the CrewAI pilot only.
  expect(lead.permissions!.join(" ")).toContain("intelligence.gemini_free");
  // Making files (design.render) added 2026-12-17: Orshot renders, no shop, post or send.
  expect(lead.permissions!.join(" ")).toContain("design.render");
  expect(lead.permissions!.join(" ")).toContain("Atlas missions");
  expect(lead.permissions!.join(" ")).toContain("sends only to benjaireco@gmail.com");
  expect(lead.permissions!.join(" ")).toContain("Notion");
});
