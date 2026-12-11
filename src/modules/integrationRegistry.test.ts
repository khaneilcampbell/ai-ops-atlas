import { describe, expect, it } from "vitest";
import { catalog } from "../catalog/index";
import { CAPABILITIES } from "../intelligence/capabilities";
import type { N8nWorkflowRuns } from "../n8n/types";
import { INTEGRATION_IDS } from "./integrations";
import { FRESH_MS, INTEGRATION_REGISTRY, integrationStatus, profileFor, toolsForAgent, unprofiledContracts } from "./integrationRegistry";

const NOW = Date.parse("2026-12-11T12:00:00Z");
const wf = (id: string, runs: Array<[N8nWorkflowRuns["runs"][number]["status"], string]>, extra: Partial<N8nWorkflowRuns> = {}): N8nWorkflowRuns => ({
  id, name: id, active: true, failures24h: 0,
  runs: runs.map(([status, startedAt], i) => ({ id: `${id}-${i}`, status, mode: "trigger", startedAt, stoppedAt: startedAt })),
  ...extra,
});

describe("integration registry", () => {
  it("is one registry: every contract has exactly one profile and ids are unique", () => {
    expect(unprofiledContracts()).toEqual([]);
    const ids = INTEGRATION_REGISTRY.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of INTEGRATION_IDS) expect(INTEGRATION_REGISTRY.filter((p) => p.contract === c)).toHaveLength(1);
  });

  it("lists all twelve tools from the commercial brief", () => {
    for (const id of ["tavily", "payhip", "stripe", "posthog", "brevo", "google-trends", "search-console", "canva", "ollama", "printful", "merchant-center", "google-sheets"])
      expect(profileFor(id), id).toBeDefined();
  });

  it("names only real agents and real capabilities", () => {
    const agents = new Set(catalog.agents.map((a) => a.id));
    const caps = new Set(CAPABILITIES.map((c) => c.id));
    for (const p of INTEGRATION_REGISTRY) {
      for (const a of p.agents) expect(agents.has(a), `${p.id} → ${a}`).toBe(true);
      for (const c of p.capabilities) expect(caps.has(c), `${p.id} → ${c}`).toBe(true);
    }
  });

  it("needs a person's approval for anything that writes, and adds no paid plan", () => {
    for (const p of INTEGRATION_REGISTRY) {
      if (p.access.write && p.plan !== "in_use") expect(p.approvals.length, p.id).toBeGreaterThan(0);
      expect(p.cost.monthlyUsd, p.id).toBe(0);
    }
    expect(profileFor("stripe")!.approvals).toContain("financial");
  });

  it("never claims a measured quota it doesn't have", () => {
    for (const p of INTEGRATION_REGISTRY) if (p.quota && p.quota.remaining !== null) expect(p.quota.remaining, p.id).toBe(0);
  });

  it("gives agents their tools for discovery", () => {
    expect(toolsForAgent("market-research").map((p) => p.id)).toContain("tavily");
    expect(toolsForAgent("nobody")).toEqual([]);
  });
});

describe("integration status comes from evidence only", () => {
  const stripe = profileFor("stripe")!;
  const sales = "mlS4G62If6tl4TGv";

  it("no credential is not connected, whatever n8n says", () => {
    expect(integrationStatus(profileFor("tavily")!, [], NOW).state).toBe("not_connected");
  });
  it("a credential with no workflow, or unreadable n8n, is only configured", () => {
    expect(integrationStatus({ ...stripe, evidenceWorkflows: [] }, [], NOW).state).toBe("configured");
    expect(integrationStatus(stripe, null, NOW).state).toBe("configured");
  });
  it("missing or switched-off workflows are disconnected", () => {
    expect(integrationStatus(stripe, [], NOW).state).toBe("disconnected");
    expect(integrationStatus(stripe, [wf(sales, [], { active: false })], NOW).state).toBe("disconnected");
  });
  it("switched on with no run seen is connected, never operational", () => {
    const s = integrationStatus(stripe, [wf(sales, [])], NOW);
    expect(s.state).toBe("connected");
    expect(integrationStatus(stripe, [wf(sales, [], { savesSuccess: false })], NOW).reason).toMatch(/aren't saved/);
  });
  it("a recent success is operational, an old one only verified", () => {
    expect(integrationStatus(stripe, [wf(sales, [["success", "2026-12-10T00:00:00Z"]])], NOW).state).toBe("operational");
    const old = new Date(NOW - FRESH_MS - 1000).toISOString();
    const s = integrationStatus(stripe, [wf(sales, [["success", old]])], NOW);
    expect(s.state).toBe("verified");
    expect(s.lastSuccessAt).toBe(old);
  });
  it("a newest failed run is degraded even after earlier successes", () => {
    const s = integrationStatus(stripe, [wf(sales, [["error", "2026-12-11T00:00:00Z"], ["success", "2026-12-10T00:00:00Z"]])], NOW);
    expect(s.state).toBe("degraded");
    expect(s.lastSuccessAt).toBe("2026-12-10T00:00:00Z");
  });
});
