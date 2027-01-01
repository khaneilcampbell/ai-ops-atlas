import { describe, expect, it } from "vitest";
import { AGENT_MODELS, assignedClaudeModel, CLAUDE_TIER_MODEL } from "./agentModels";
import { AGENT_INTELLIGENCE, allocatedUsd, PROVIDER_BUDGETS, priceOfModel } from "./providers";
import { routeModel } from "./routing";

describe("each agent's Claude model (Khaneil, 2026-12-31)", () => {
  it("names only models Atlas prices, and no Fable model", () => {
    for (const m of Object.values(CLAUDE_TIER_MODEL)) {
      expect(priceOfModel(m)?.provider).toBe("anthropic");
      expect(m).not.toMatch(/fable|mythos/);
    }
  });

  it("gives every entry a reason", () => {
    for (const [id, a] of Object.entries(AGENT_MODELS)) expect(a.why.length, id).toBeGreaterThan(20);
  });

  it("tier 2 Claude work uses the agent's model; tier 1 stays on Haiku", () => {
    expect(routeModel({ taskType: "planning", complexity: "high", provider: "anthropic", agent: "atlas-engineering-review" }).model).toBe("claude-opus-5-6");
    expect(routeModel({ taskType: "code", complexity: "high", provider: "anthropic", agent: "soc-detection-lead" }).model).toBe("claude-sonnet-5-6");
    expect(routeModel({ taskType: "planning", complexity: "high", provider: "anthropic", agent: "atlas-health-monitor" }).model).toBe("claude-haiku-5-5");
    expect(routeModel({ taskType: "classification", provider: "anthropic", agent: "atlas-engineering-review" }).model).toBe("claude-haiku-5-5");
    expect(assignedClaudeModel("benjaire-shop-manager")).toBeNull();
  });

  it("leaves other providers and unassigned callers on the shared slots", () => {
    expect(routeModel({ taskType: "code", complexity: "high", provider: "anthropic" }).model).toBe("claude-opus-5-6");
    expect(routeModel({ taskType: "planning", complexity: "high", provider: "openai", agent: "atlas-engineering-review" }).model).toBe("gpt-6.1-terra");
  });

  it("adds no spending: Claude shares still fit under the Atlas stop", () => {
    expect(allocatedUsd("anthropic")).toBeLessThanOrEqual(PROVIDER_BUDGETS.anthropic.atlasStopUsd);
    expect(Object.keys(AGENT_INTELLIGENCE).length).toBeGreaterThan(0);
  });
});
