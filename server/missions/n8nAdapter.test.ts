import { describe, expect, it } from "vitest";
import { missionAdapter, missionKeysConfigured, missionsLive } from "./n8nAdapter";
import type { MissionEnvelope } from "./engine";

const KEY = "b".repeat(40);
const env = { N8N_BASE_URL: "https://n8n.example.com", N8N_BRIDGE_TOKEN: KEY, ATLAS_MISSION_CALLBACK_TOKEN: "c".repeat(40) };
const envelope = { idempotency_key: "m:t:1:abcd" } as MissionEnvelope;
const answering = (status: number) => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response("{}", { status });
  }) as unknown as typeof fetch;
  return { calls, fetcher };
};

describe("mission n8n adapter", () => {
  it("needs both keys and Khaneil's switch", () => {
    expect(missionKeysConfigured(env)).toBe(true);
    expect(missionKeysConfigured({ ...env, ATLAS_MISSION_CALLBACK_TOKEN: "short" })).toBe(false);
    expect(missionKeysConfigured({ ...env, N8N_BRIDGE_TOKEN: undefined })).toBe(false);
    expect(missionsLive({ ATLAS_MISSIONS_LIVE: "true" })).toBe(true);
    expect(missionsLive({ ATLAS_MISSIONS_LIVE: "yes" })).toBe(false);
    expect(missionsLive({})).toBe(false);
  });

  it("posts to the orchestrator webhook with the bridge key and the attempt's idempotency key", async () => {
    const { calls, fetcher } = answering(200);
    expect(await missionAdapter(env, fetcher).dispatch(envelope)).toEqual({ state: "accepted" });
    expect(calls[0]!.url).toBe("https://n8n.example.com/webhook/atlas-mission-orchestrator");
    const h = calls[0]!.init.headers as Record<string, string>;
    expect(h.authorization).toBe(`Bearer ${KEY}`);
    expect(h["idempotency-key"]).toBe("m:t:1:abcd");
  });

  it("treats a 4xx as refused (404 = not published) and 5xx, 429 or a network error as unclear", async () => {
    const r404 = await missionAdapter(env, answering(404).fetcher).dispatch(envelope);
    expect(r404.state).toBe("refused");
    expect("error" in r404 && r404.error).toMatch(/isn't published/);
    expect((await missionAdapter(env, answering(429).fetcher).dispatch(envelope)).state).toBe("unknown");
    expect((await missionAdapter(env, answering(502).fetcher).dispatch(envelope)).state).toBe("unknown");
    const broken = (async () => { throw new Error("offline"); }) as unknown as typeof fetch;
    expect((await missionAdapter(env, broken).dispatch(envelope)).state).toBe("unknown");
  });
});
