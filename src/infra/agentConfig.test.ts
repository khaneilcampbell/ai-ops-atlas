import { describe, expect, it } from "vitest";
import { configFromDraft, draftFrom, saveAgentConfig, type AgentConfigView } from "./agentConfig";

const view = (config: AgentConfigView["saved"]["config"] = {}, revision = 0): AgentConfigView => ({
  agent: "benjaire-ops-monitor", configurable: true, note: "", choices: [], freeSlots: ["light", "advanced"], freeModels: ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"],
  defaults: { light: "gemini-3.5-flash-lite", advanced: "gemini-3.8-flash" }, providers: [], saved: { revision, config, at: null, by: null, reason: "" }, effective: {}, limits: null, lastCall: null, verified: null, history: [],
});

describe("agent config client", () => {
  it("starts the draft from what is saved, defaults filled in", () => {
    expect(draftFrom(view())).toEqual({ policy: "free_only", models: { light: "gemini-3.5-flash-lite", advanced: "gemini-3.8-flash" } });
    expect(draftFrom(view({ policy: "free_only", models: { advanced: "gemini-3.6-flash" } }, 1)).models.advanced).toBe("gemini-3.6-flash");
  });

  it("saves only what differs from the defaults", () => {
    const v = view();
    expect(configFromDraft(v, draftFrom(v))).toEqual({ policy: "free_only" });
    expect(configFromDraft(v, { policy: "free_only", models: { light: "gemini-3.5-flash-lite", advanced: "gemini-3.6-flash" } })).toEqual({ policy: "free_only", models: { advanced: "gemini-3.6-flash" } });
    expect(configFromDraft(v, { policy: "no_ai", models: {} })).toEqual({ policy: "no_ai" });
  });

  it("never reports a save as done unless the record read back holds the new revision", async () => {
    const answer = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
    expect((await saveAgentConfig("a", 0, { config: {} }, "", answer({ saved: true, revision: 1, view: view({}, 1) }), false)).ok).toBe(true);
    expect((await saveAgentConfig("a", 0, { config: {} }, "", answer({ saved: true, revision: 1, view: view({}, 0) }), false)).ok).toBe(false);
    expect((await saveAgentConfig("a", 0, { config: {} }, "", answer({ accepted: true }, 202), false)).ok).toBe(false);
    const stale = await saveAgentConfig("a", 0, { config: {} }, "", answer({ message: "Someone saved revision 2", revision: 2 }, 409), false);
    expect(stale).toMatchObject({ ok: false, status: 409, message: "Someone saved revision 2" });
  });
});
