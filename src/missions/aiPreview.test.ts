import { describe, expect, it } from "vitest";
import { aiPreview, paidAiOf } from "./aiPreview";
import { AGENT_INTELLIGENCE } from "../intelligence/providers";

const task = (key: string, agentId: string) => ({ key, title: `Step ${key}`, agentId }) as never;

describe("mission AI and cost preview (ATLAS-CTRL-001 Phase 4)", () => {
  it("names each agent's AI from the code ceiling and adds up the paid caps", () => {
    const p = aiPreview({ tasks: [task("a", "documentation-lead"), task("b", "repo-intelligence"), task("c", "documentation-lead"), task("d", "atlas-health-monitor")] })!;
    expect(p.rows).toEqual([
      { agentId: "documentation-lead", steps: ["Step a", "Step c"], ai: "Gemini free tier, then Claude, then GPT", kind: "paid", monthlyCapUsd: AGENT_INTELLIGENCE["documentation-lead"]!.monthlyUsd.anthropic! + AGENT_INTELLIGENCE["documentation-lead"]!.monthlyUsd.openai!, configurable: true },
      { agentId: "repo-intelligence", steps: ["Step b"], ai: "Claude", kind: "paid", monthlyCapUsd: AGENT_INTELLIGENCE["repo-intelligence"]!.monthlyUsd.anthropic, configurable: false },
      { agentId: "atlas-health-monitor", steps: ["Step d"], ai: "No AI", kind: "none", monthlyCapUsd: 0, configurable: false },
    ]);
    expect(p.paidCapUsd).toBe(AGENT_INTELLIGENCE["repo-intelligence"]!.monthlyUsd.anthropic! + AGENT_INTELLIGENCE["documentation-lead"]!.monthlyUsd.anthropic! + AGENT_INTELLIGENCE["documentation-lead"]!.monthlyUsd.openai!);
    expect(p.freeOnly).toBe(false);
  });

  it("says a mission with only free or no-AI agents spends nothing, and shows nothing without a plan", () => {
    // Andre's read-only cloud review uses no model, so it spends nothing even though his crew may use Claude.
    expect(aiPreview({ tasks: [{ key: "a", title: "Review", agentId: "benjaire-ops-monitor", work: "operations.cloud_review" } as never] })).toMatchObject({ paidCapUsd: 0, freeOnly: true });
    expect(aiPreview(null)).toBeNull();
    expect(aiPreview({ tasks: [] })).toBeNull();
    expect(aiPreview({ tasks: [task("g", "owner"), task("a", "benjaire-ops-monitor")] })!.rows.map((r) => r.agentId)).toEqual(["benjaire-ops-monitor"]);
  });

  // A cloud job that names its own route is judged by that route. Yusuf's executive assessment uses Claude Haiku
  // first since Dec 30 (EXEC_ROUTE), so it counts as paid and "Free AI only" holds it; a job whose route left
  // Claude out would not.
  it("judges a cloud job with its own route by that route", () => {
    expect(paidAiOf("agent-operations-lead", "operations.executive_assessment")).toBe("Claude");
    expect(paidAiOf("agent-operations-lead")).toBe("Claude");
    expect(paidAiOf("benjaire-ops-monitor", "operations.cloud_review")).toBeNull();
    const p = aiPreview({ tasks: [{ key: "a", title: "Assess", agentId: "agent-operations-lead", work: "operations.executive_assessment" } as never] })!;
    expect(p.rows[0]).toMatchObject({ kind: "paid" });
    expect(p.freeOnly).toBe(false);
    // The crews ask Claude first, then Gemini (Khaneil's card 2026-12-30).
    const crew = aiPreview({ tasks: [{ key: "a", title: "Research", agentId: "benjaire-product-lab", work: "research.product_intelligence" } as never] })!;
    expect(crew.rows[0]).toMatchObject({ ai: "Claude, then Gemini free tier", kind: "paid", monthlyCapUsd: 0.5 });
  });
});
