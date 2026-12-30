import { describe, expect, it } from "vitest";
import { aiPreview, paidAiOf } from "./aiPreview";
import { AGENT_INTELLIGENCE } from "../intelligence/providers";

const task = (key: string, agentId: string) => ({ key, title: `Step ${key}`, agentId }) as never;

describe("mission AI and cost preview (ATLAS-CTRL-001 Phase 4)", () => {
  it("names each agent's AI from the code ceiling and adds up the paid caps", () => {
    const p = aiPreview({ tasks: [task("a", "benjaire-ops-monitor"), task("b", "repo-intelligence"), task("c", "benjaire-ops-monitor"), task("d", "atlas-health-monitor")] })!;
    expect(p.rows).toEqual([
      { agentId: "benjaire-ops-monitor", steps: ["Step a", "Step c"], ai: "Gemini free tier", kind: "free", monthlyCapUsd: 0, configurable: true },
      { agentId: "repo-intelligence", steps: ["Step b"], ai: "Claude", kind: "paid", monthlyCapUsd: AGENT_INTELLIGENCE["repo-intelligence"]!.monthlyUsd.anthropic, configurable: false },
      { agentId: "atlas-health-monitor", steps: ["Step d"], ai: "No AI", kind: "none", monthlyCapUsd: 0, configurable: false },
    ]);
    expect(p.paidCapUsd).toBe(AGENT_INTELLIGENCE["repo-intelligence"]!.monthlyUsd.anthropic);
    expect(p.freeOnly).toBe(false);
  });

  it("says a mission with only free or no-AI agents spends nothing, and shows nothing without a plan", () => {
    expect(aiPreview({ tasks: [task("a", "benjaire-ops-monitor")] })).toMatchObject({ paidCapUsd: 0, freeOnly: true });
    expect(aiPreview(null)).toBeNull();
    expect(aiPreview({ tasks: [] })).toBeNull();
    expect(aiPreview({ tasks: [task("g", "owner"), task("a", "benjaire-ops-monitor")] })!.rows.map((r) => r.agentId)).toEqual(["benjaire-ops-monitor"]);
  });

  // Yusuf's executive assessment names its own route (Gemini free tier only), so it isn't paid even though his
  // Ask Atlas grant is Claude; "Free AI only" must not block it. His other work still counts his Claude grant.
  it("judges a cloud job with its own route by that route", () => {
    expect(paidAiOf("agent-operations-lead", "operations.executive_assessment")).toBeNull();
    expect(paidAiOf("agent-operations-lead")).toBe("Claude");
    const p = aiPreview({ tasks: [{ key: "a", title: "Assess", agentId: "agent-operations-lead", work: "operations.executive_assessment" } as never] })!;
    expect(p.rows[0]).toMatchObject({ ai: "Gemini free tier", kind: "free", monthlyCapUsd: 0 });
    expect(p.freeOnly).toBe(true);
  });
});
