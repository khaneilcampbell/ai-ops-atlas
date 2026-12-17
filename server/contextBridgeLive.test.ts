import { describe, expect, it } from "vitest";
import { defaultLive } from "./contextBridge";

const NOW = Date.parse("2026-12-17T12:00:00Z");
const catalog = [{ id: "WfOrchestr8", label: "Orchestrator (n8n)", url: "https://x.app.n8n.cloud/workflow/WfOrchestr8", agentId: "atlas-executive", agentStatus: "active", trigger: null }];

function recordingFetch(answer: (url: string) => Response | Promise<Response>) {
  const calls: { url: string; method: string }[] = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, method: (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase() });
    return answer(url);
  }) as typeof fetch;
  return { f, calls };
}

describe("live reads for the bridge", () => {
  it("reads n8n with GET only and labels it live", async () => {
    const { f, calls } = recordingFetch((url) =>
      url.includes("/workflows")
        ? Response.json({ data: [{ id: "WfOrchestr8", name: "Orchestrator", active: true, nodes: [] }] })
        : Response.json({ data: [{ id: "1", workflowId: "WfOrchestr8", status: "success", mode: "webhook", startedAt: "2026-12-17T11:00:00Z", stoppedAt: "2026-12-17T11:00:05Z" }] }),
    );
    const { live, sources } = await defaultLive({ N8N_API_KEY: "read-only-test-key" }, ["workflows"], catalog, NOW, f);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((c) => c.method === "GET")).toBe(true);
    expect(live.workflowHealth?.workflows[0]).toMatchObject({ id: "WfOrchestr8", active: true });
    expect(sources[0]).toMatchObject({ id: "n8n", evidence: ["live_observed"] });
    expect(JSON.stringify(live)).not.toContain("read-only-test-key");
  });

  it("reads nothing for domains the tool doesn't need", async () => {
    const { f, calls } = recordingFetch(() => Response.json({}));
    const { live } = await defaultLive({ N8N_API_KEY: "k" }, ["overview"], catalog, NOW, f);
    expect(calls).toEqual([]);
    expect(live.workflowHealth).toBeUndefined();
  });

  it("answers partial with a reason when n8n fails or isn't set up", async () => {
    const broken = recordingFetch(() => new Response("boom", { status: 500 }));
    const a = await defaultLive({ N8N_API_KEY: "k" }, ["workflows"], catalog, NOW, broken.f);
    expect(a.live.unavailable).toEqual([{ sourceId: "n8n", reason: "The source returned an error." }]);
    const none = await defaultLive({}, ["workflows"], catalog, NOW, broken.f);
    expect(none.live.unavailable?.[0].sourceId).toBe("n8n");
    expect(broken.calls.length).toBeGreaterThan(0);
  });
});
