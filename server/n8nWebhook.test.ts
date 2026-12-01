import { describe, expect, it } from "vitest";
import { postN8nWebhook, readAnswer, sendToN8n } from "./n8nWebhook";

const KEY = "k".repeat(40);
const env = { N8N_BASE_URL: "https://example.app.n8n.cloud", N8N_BRIDGE_TOKEN: ` ${KEY} ` };
const w = { thing: "task", started: "task", workflow: "Mission Orchestrator" };

function capture(status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response("{}", { status });
  }) as unknown as typeof fetch;
  return { calls, fetcher };
}

describe("postN8nWebhook", () => {
  it("posts JSON to the instance's webhook path with the trimmed bridge key", async () => {
    const { calls, fetcher } = capture();
    await postN8nWebhook(env, "atlas-step-runner", { a: 1 }, { idempotencyKey: "idem-1" }, fetcher);
    expect(calls[0].url).toBe("https://example.app.n8n.cloud/webhook/atlas-step-runner");
    const h = calls[0].init.headers as Record<string, string>;
    expect(h.authorization).toBe(`Bearer ${KEY}`);
    expect(h["content-type"]).toBe("application/json");
    expect(h["idempotency-key"]).toBe("idem-1");
    expect(calls[0].init.method).toBe("POST");
    expect(calls[0].init.body).toBe('{"a":1}');
    expect(calls[0].init.signal).toBeInstanceOf(AbortSignal);
  });

  it("leaves the idempotency header out when there is no key", async () => {
    const { calls, fetcher } = capture();
    await postN8nWebhook(env, "p", {}, {}, fetcher);
    expect("idempotency-key" in (calls[0].init.headers as Record<string, string>)).toBe(false);
  });
});

describe("readAnswer", () => {
  it("accepts any 2xx", () => expect(readAnswer(202, true, w)).toEqual({ state: "accepted" }));
  it("names the workflow on a 404", () =>
    expect(readAnswer(404, false, w)).toEqual({ state: "refused", error: "n8n refused the task (404): the Mission Orchestrator workflow isn't published." }));
  it("refuses other 4xx without the workflow note", () => expect(readAnswer(401, false, w)).toEqual({ state: "refused", error: "n8n refused the task (401)." }));
  it("leaves 404 plain when no workflow is named", () => expect(readAnswer(404, false, { thing: "step", started: "step" })).toEqual({ state: "refused", error: "n8n refused the step (404)." }));
  it.each([408, 429, 500, 503])("treats %i as unknown", (s) => expect(readAnswer(s, false, w)).toEqual({ state: "unknown", error: `n8n answered ${s}; the task may or may not have started.` }));
});

describe("sendToN8n", () => {
  it("never throws when n8n can't be reached", async () => {
    const fetcher = (async () => {
      throw new Error("timed out");
    }) as unknown as typeof fetch;
    expect(await sendToN8n(env, "p", {}, "idem", w, fetcher)).toEqual({ state: "unknown", error: "No clear answer from n8n: timed out" });
  });
  it("answers unknown when the key is missing instead of sending an empty one", async () => {
    const { calls, fetcher } = capture();
    const a = await sendToN8n({ N8N_BASE_URL: env.N8N_BASE_URL }, "p", {}, "idem", w, fetcher);
    expect(a.state).toBe("unknown");
    expect(calls).toHaveLength(0);
  });
});
