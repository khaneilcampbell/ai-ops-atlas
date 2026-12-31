import { describe, expect, it } from "vitest";
import { ceilingFor, diffConfig, mergeLayers, policyChoices, resolveGeminiModel, validateAgentConfig } from "./agentConfig";
import { AGENT_GRANTS } from "./capabilities";
import { AGENT_INTELLIGENCE, GEMINI_FREE_MODELS, GEMINI_PILOT, PROVIDER_MODELS } from "./providers";

const ANDRE = "benjaire-ops-monitor";
const CONNOR = "soc-detection-lead";
const EXEC = "atlas-executive";
const freeOther = GEMINI_FREE_MODELS.find((m) => m !== PROVIDER_MODELS.gemini.advanced.model)!;

describe("agent AI config ceiling", () => {
  it("reads Andre's ceiling from the code policy: free tier plus Claude (crews, 2026-12-30), no frontier", () => {
    expect(ceilingFor(ANDRE)).toEqual({ agent: ANDRE, freeSlots: GEMINI_PILOT[ANDRE].slots, paidProviders: ["anthropic"], frontier: false });
    expect(ceilingFor("not-an-agent")).toBeNull();
  });

  it("offers only the policies the code allows, with a reason for each unavailable one", () => {
    const andre = Object.fromEntries(policyChoices(ceilingFor(ANDRE)!).map((p) => [p.policy, p.available]));
    expect(andre).toEqual({ no_ai: true, free_only: true, balanced: true, performance: false, manual: true });
    const exec = Object.fromEntries(policyChoices(ceilingFor(EXEC)!).map((p) => [p.policy, p.available]));
    expect(exec).toEqual({ no_ai: true, free_only: false, balanced: true, performance: AGENT_INTELLIGENCE[EXEC].frontier, manual: true });
  });
});

describe("validateAgentConfig", () => {
  it("accepts a free model for an allowed slot under Free only", () => {
    expect(validateAgentConfig(ANDRE, { policy: "free_only", models: { advanced: freeOther } })).toEqual({ ok: true, value: { policy: "free_only", models: { advanced: freeOther } } });
  });

  it("refuses an agent outside every pilot", () => {
    expect(validateAgentConfig("not-an-agent", { policy: "no_ai" }).ok).toBe(false);
  });

  it("refuses unknown keys, policies, slots and models instead of dropping them", () => {
    const r = validateAgentConfig(ANDRE, { policy: "free_only", models: { light: "gpt-6-luna" }, budget: 99 });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.join(" ")).toMatch(/Unknown setting "budget"/);
      expect(r.errors.join(" ")).toMatch(/isn't a free-tier model/);
    }
    expect(validateAgentConfig(ANDRE, { policy: "turbo" }).ok).toBe(false);
    expect(validateAgentConfig(CONNOR, { policy: "free_only", models: { light: GEMINI_FREE_MODELS[0] } }).ok).toBe(false); // Connor has only the advanced slot
  });

  it("never lets an agent reach a provider it has no share with, or a paid provider under Free only", () => {
    expect(validateAgentConfig(ANDRE, { policy: "performance" }).ok).toBe(false);
    expect(validateAgentConfig(ANDRE, { policy: "manual", manual: { provider: "openai", model: PROVIDER_MODELS.openai.light.model } }).ok).toBe(false);
    expect(validateAgentConfig(ANDRE, { policy: "free_only", fallback: "openai" }).ok).toBe(false);
    expect(validateAgentConfig(ANDRE, { policy: "free_only", fallback: "anthropic" }).ok).toBe(false);
    expect(validateAgentConfig(ANDRE, { policy: "manual", manual: { provider: "gemini", model: "gemini-4-argon" } }).ok).toBe(false);
  });

  it("keeps paid agents inside their own provider list and fallback rules", () => {
    expect(validateAgentConfig(EXEC, { policy: "manual", manual: { provider: "anthropic", model: PROVIDER_MODELS.anthropic.light.model }, fallback: "openai" }).ok).toBe(true);
    expect(validateAgentConfig(EXEC, { policy: "manual", manual: { provider: "anthropic", model: PROVIDER_MODELS.anthropic.light.model }, fallback: "anthropic" }).ok).toBe(false);
    expect(validateAgentConfig(EXEC, { policy: "free_only" }).ok).toBe(false);
    expect(validateAgentConfig("repo-intelligence", { policy: "balanced", fallback: "openai" }).ok).toBe(false); // Samuel has Claude only
    expect(validateAgentConfig(EXEC, { policy: "manual" }).ok).toBe(false);
  });

  it("grants nothing: validation never reads or changes capability grants", () => {
    const before = JSON.stringify(AGENT_GRANTS);
    validateAgentConfig(ANDRE, { policy: "manual", manual: { provider: "gemini", model: GEMINI_FREE_MODELS[0] } });
    expect(JSON.stringify(AGENT_GRANTS)).toBe(before);
  });
});

describe("resolveGeminiModel", () => {
  it("with nothing saved, uses exactly today's model for the slot", () => {
    expect(resolveGeminiModel(ANDRE, null, "light")).toEqual({ ok: true, provider: "gemini", model: PROVIDER_MODELS.gemini.light.model, source: "default" });
    expect(resolveGeminiModel(ANDRE, {}, "advanced")).toEqual({ ok: true, provider: "gemini", model: PROVIDER_MODELS.gemini.advanced.model, source: "default" });
  });

  it("uses the saved free model for that slot and the default for the other", () => {
    const cfg = { policy: "free_only" as const, models: { advanced: freeOther } };
    expect(resolveGeminiModel(ANDRE, cfg, "advanced")).toMatchObject({ ok: true, model: freeOther, source: "saved" });
    expect(resolveGeminiModel(ANDRE, cfg, "light")).toMatchObject({ ok: true, model: PROVIDER_MODELS.gemini.light.model, source: "default" });
  });

  it("refuses the call under No AI and for slots or agents outside the pilot", () => {
    expect(resolveGeminiModel(ANDRE, { policy: "no_ai" }, "light").ok).toBe(false);
    expect(resolveGeminiModel(CONNOR, null, "light").ok).toBe(false);
    expect(resolveGeminiModel(EXEC, null, "light").ok).toBe(false);
  });

  // ATLAS-022 (Dec 30): Khaneil saved Balanced for Yusuf, and every free-tier call of his authorized executive
  // assessment was denied "Balanced uses paid providers". A global preference must not cancel a code grant, and
  // it must not widen one either.
  const YUSUF = "agent-operations-lead";
  it("keeps code-granted free-tier work on its free model under Balanced or Performance", () => {
    expect(resolveGeminiModel(YUSUF, { policy: "balanced" }, "light")).toEqual({ ok: true, provider: "gemini", model: PROVIDER_MODELS.gemini.light.model, source: "default" });
    // Performance is the same for an agent allowed it; Yusuf isn't (no frontier), so a saved Performance row is refused.
    expect(resolveGeminiModel(YUSUF, { policy: "performance" }, "light")).toMatchObject({ ok: false, reason: expect.stringMatching(/no longer fits/) });
    // An agent outside the free-tier pilot gets nothing from Balanced.
    expect(resolveGeminiModel(EXEC, { policy: "balanced" }, "light").ok).toBe(false);
  });

  it("a saved preference never widens a free-tier grant", () => {
    // Balanced gives no slot Yusuf's pilot lacks and no paid model on the Gemini path.
    expect(resolveGeminiModel(YUSUF, { policy: "balanced" }, "advanced").ok).toBe(false);
    const r = resolveGeminiModel(YUSUF, { policy: "balanced" }, "light");
    expect(r.ok && (GEMINI_FREE_MODELS as readonly string[]).includes(r.model)).toBe(true);
    // Free-tier models per slot and a fallback still need their own policy.
    expect(validateAgentConfig(YUSUF, { policy: "balanced", models: { light: GEMINI_FREE_MODELS[0] } }).ok).toBe(false);
    expect(validateAgentConfig(YUSUF, { policy: "free_only", fallback: "anthropic" }).ok).toBe(false);
  });

  it("still lets the narrowing preferences stop a free-tier grant", () => {
    expect(resolveGeminiModel(YUSUF, { policy: "no_ai" }, "light").ok).toBe(false);
    const paidManual = { policy: "manual" as const, manual: { provider: "anthropic" as const, model: PROVIDER_MODELS.anthropic.light.model } };
    expect(validateAgentConfig(YUSUF, paidManual).ok).toBe(true);
    const r = resolveGeminiModel(YUSUF, paidManual, "light");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/paid provider/);
  });

  it("refuses a saved row that no longer fits the code policy instead of widening it", () => {
    const r = resolveGeminiModel(ANDRE, { policy: "free_only", models: { advanced: "gemini-4-argon" } }, "advanced");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/no longer fits/);
  });
});

describe("layers and review", () => {
  it("the most specific layer wins per field", () => {
    const org = { policy: "free_only" as const, models: { light: GEMINI_FREE_MODELS[1] } };
    const agent = { models: { advanced: freeOther } };
    const mission = { policy: "no_ai" as const };
    expect(mergeLayers(org, agent)).toEqual({ policy: "free_only", models: { light: GEMINI_FREE_MODELS[1], advanced: freeOther } });
    expect(mergeLayers(org, agent, mission).policy).toBe("no_ai");
    expect(mergeLayers(null, undefined)).toEqual({});
  });

  it("lists only the fields that change", () => {
    expect(diffConfig({ policy: "free_only" }, { policy: "free_only", models: { advanced: freeOther } })).toEqual([{ field: "advanced model", before: "default", after: freeOther }]);
    expect(diffConfig({ policy: "free_only" }, { policy: "free_only" })).toEqual([]);
  });
});
