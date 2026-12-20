import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Contract for every route under /api/hooks/. These routes skip Cloudflare Access (server/middleware.ts)
// and must check their own key, so each one is called here with every secret configured but none sent.
// A route passes when it refuses (401/403, 400 for a body it rejects before the key, 405 for a wrong method) and never touches storage, the
// database or the network first. A new hook route is picked up automatically, so it can't ship open.

const ROOT = join(__dirname, "..", "functions", "api", "hooks");
const SECRET = "contract-test-secret-0123456789abcdef";

const routeFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return routeFiles(path);
    return /\.ts$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
  });

// Any read of a binding before the key check is a failure: storage must stay untouched for strangers.
const touched: string[] = [];
const tripwire = (name: string) =>
  new Proxy({}, { get: (_t, prop) => { if (prop === "then") return undefined; touched.push(`${name}.${String(prop)}`); throw new Error(`${name} touched before auth`); } });

const env = (): Record<string, unknown> => ({
  ACCESS_AUD: SECRET, ACCESS_TEAM_DOMAIN: "example.cloudflareaccess.com", ALLOWED_EMAILS: "owner@example.com",
  ALLOWED_OWNERS: "khaneilcampbell", AGENT_FEED_TOKEN: SECRET, ATLAS_DATA_KEYS: `n8n:${SECRET}`,
  ATLAS_ENGINEERING_CALLBACK_TOKEN: SECRET, ATLAS_MISSION_CALLBACK_TOKEN: SECRET, ATLAS_MISSION_TICK_TOKEN: SECRET, ATLAS_RUNTIME_TOKEN: SECRET, ATLAS_SELF_REPORTS_KEY: SECRET,
  GITHUB_WEBHOOK_SECRET: SECRET, N8N_BRIDGE_CALLBACK_TOKEN: SECRET, N8N_BRIDGE_TOKEN: SECRET, N8N_START_SECRET: SECRET,
  PRODUCTION_AGENT_KEYS: JSON.stringify({ "atlas-executive": { token: SECRET, repo: "khaneilcampbell/ai-ops-atlas" } }), USAGE_SYNC_TOKEN: SECRET, N8N_API_KEY: SECRET, N8N_BASE_URL: "https://n8n.example.com",
  ATLAS_MISSIONS_LIVE: "1", ATLAS_ENGINEERING_ENABLED: "1", LIBRARY_ENV: "production",
  LIVE: tripwire("LIVE"), USAGE: tripwire("USAGE"), OUTPUTS: tripwire("OUTPUTS"), ATLAS_DB: tripwire("ATLAS_DB"),
});

const METHODS = { onRequestGet: "GET", onRequestPost: "POST", onRequest: "PUT" } as const;
type Handler = (ctx: { request: Request; env: Record<string, unknown>; params: Record<string, unknown>; waitUntil: (p: Promise<unknown>) => void; next: () => Promise<Response> }) => Response | Promise<Response>;

const strangerRequest = (method: string, path: string) =>
  new Request(`https://ai-ops-atlas.pages.dev/api/hooks/${path}?after=0&domain=example.com&agent=x`, {
    method,
    headers: { "content-type": "application/json", "user-agent": "contract-test" },
    body: method === "GET" ? undefined : JSON.stringify({ agentId: "atlas-executive", agent: "atlas-executive", eventId: "e1", kind: "run", runId: "r1", status: "succeeded", durationMs: 1, costUsd: 0, event: "push" }),
  });

describe("every /api/hooks route refuses a caller without its key", () => {
  beforeEach(() => {
    touched.length = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: unknown) => { touched.push(`fetch ${String(url)}`); throw new Error("network before auth"); }));
  });
  afterEach(() => vi.unstubAllGlobals());

  const files = routeFiles(ROOT);
  it("finds the hook routes", () => expect(files.length).toBeGreaterThanOrEqual(30));

  for (const file of files) {
    const path = relative(ROOT, file).replace(/\.ts$/, "").replace(/\[\[path\]\]/, "runs");
    it(`/api/hooks/${path}`, async () => {
      const mod = (await import(file)) as Partial<Record<keyof typeof METHODS, Handler>>;
      const handlers = (Object.keys(METHODS) as (keyof typeof METHODS)[]).filter((k) => typeof mod[k] === "function");
      expect(handlers.length).toBeGreaterThan(0);
      for (const key of handlers) {
        const method = METHODS[key];
        let res: Response;
        try {
          res = await mod[key]!({ request: strangerRequest(method, path), env: env(), params: { path: ["runs"] }, waitUntil: () => {}, next: async () => new Response(null, { status: 404 }) });
        } catch (e) {
          throw new Error(`${method} threw instead of refusing: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
        }
        expect(touched, `${method} touched ${touched.join(", ")} before checking the key`).toEqual([]);
        expect([400, 401, 403, 405], `${method} answered ${res.status}`).toContain(res.status);
      }
    });
  }
});
