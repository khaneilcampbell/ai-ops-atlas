import { describe, expect, it } from "vitest";
import { suggestPlan, suggestionEvent } from "./directorPlanner";

const KEY = "k".repeat(40);
const ON = { ATLAS_DIRECTOR_MODEL_PLANNING: "true", N8N_BRIDGE_TOKEN: KEY, N8N_BASE_URL: "https://n8n.test" };
const answer = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
const OBJ = "Find three consumer technology products Benjaire could launch within 30 days.";
const text = JSON.stringify({ schema: "atlas-plan-suggestion/1", classification: "business", work: ["research.market", "invented.work"], successCriteria: ["Three ranked opportunities"], deliverables: ["Brief"], rationale: "Demand first." });
const usage = { model: "claude-haiku-5-5", modelCalls: 1, inputTokens: 900, outputTokens: 120, costUsd: 0.00015 };

describe("Director planning call", () => {
  it("does nothing while the switch is off or the bridge key is missing", async () => {
    let called = false;
    const f = (async () => ((called = true), new Response("{}"))) as unknown as typeof fetch;
    expect((await suggestPlan({ N8N_BRIDGE_TOKEN: KEY }, OBJ, "plan-1234", f)).state).toBe("off");
    expect((await suggestPlan({ ATLAS_DIRECTOR_MODEL_PLANNING: "true" }, OBJ, "plan-1234", f)).state).toBe("off");
    expect(called).toBe(false);
  });
  it("falls back quietly while the workflow isn't published", async () => {
    const r = await suggestPlan(ON, OBJ, "plan-1234", answer(404, {}));
    expect(r).toMatchObject({ state: "fell_back", reason: expect.stringMatching(/isn't published/) });
  });
  it("uses a clean answer, drops invented work and keeps the usage", async () => {
    const r = await suggestPlan(ON, OBJ, "plan-1234", answer(200, { ok: true, text, usage, executionId: "1500" }));
    expect(r.state).toBe("used");
    if (r.state !== "used") return;
    expect(r.suggestion.work).toEqual(["research.market"]);
    expect(r.dropped).toEqual(["invented.work"]);
    expect(r.usage).toMatchObject({ modelCalls: 1, inputTokens: 900 });
    expect(suggestionEvent(r).length).toBeLessThanOrEqual(500);
  });
  it("falls back on a model error or an off-contract answer, still recording usage", async () => {
    expect((await suggestPlan(ON, OBJ, "plan-1234", answer(200, { ok: false, error: "Anthropic error: overloaded", usage }))).state).toBe("fell_back");
    const r = await suggestPlan(ON, OBJ, "plan-1234", answer(200, { ok: true, text: "not json", usage }));
    expect(r).toMatchObject({ state: "fell_back", usage: { modelCalls: 1 } });
  });
  it("never throws when n8n can't be reached", async () => {
    const f = (async () => { throw new Error("network down"); }) as unknown as typeof fetch;
    expect((await suggestPlan(ON, OBJ, "plan-1234", f)).state).toBe("fell_back");
  });
});
