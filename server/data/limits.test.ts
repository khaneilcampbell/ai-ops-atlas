import { describe, expect, it } from "vitest";
import { n8nPace, readCloudflare, readGithub, readN8nPace } from "./limits";

const now = Date.parse("2026-12-31T02:30:00Z");
const hoursAgo = (h: number) => new Date(now - h * 3_600_000).toISOString();
const fake = (status: number, body: unknown): typeof fetch => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe("service limits readings", () => {
  it("projects n8n's month from the last 7 days of runs", () => {
    const starts = Array.from({ length: 238 }, (_, i) => hoursAgo((i * 168) / 238));
    expect(n8nPace(starts, now)).toMatchObject({ used: 1020, limit: 2500, estimate: true, detail: "~34 a day (last 7 days)" });
    expect(n8nPace([], now)).toMatchObject({ used: null, note: "No n8n runs in the last 7 days to measure" });
  });

  it("measures over the span 250 runs cover when they don't reach back a week", () => {
    const starts = Array.from({ length: 250 }, (_, i) => hoursAgo(i * 0.2));
    // 250 runs over ~50 hours is ~120 a day, not 250 a week.
    expect(n8nPace(starts, now)).toMatchObject({ used: 3614, detail: "~120 a day (last 50 hours)" });
  });

  it("says why when a key is missing or a service refuses", async () => {
    expect((await readN8nPace({}, fake(200, {}), now)).note).toMatch(/N8N_API_KEY/);
    expect((await readN8nPace({ N8N_API_KEY: "k" }, fake(401, {}), now)).note).toBe("n8n answered 401");
    expect((await readGithub({}, fake(200, {}))).note).toMatch(/GITHUB_TOKEN/);
    const cf = await readCloudflare({ CLOUDFLARE_API_TOKEN: "t" }, fake(200, { data: null, errors: [{ message: "not authorized for that account" }] }), now);
    expect(cf).toMatchObject({ used: null, limit: 10_000_000, note: "The site's Cloudflare token needs Account Analytics Read" });
  });

  it("reads GitHub's hourly limit and Cloudflare's monthly requests", async () => {
    expect(await readGithub({ GITHUB_TOKEN: "t" }, fake(200, { resources: { core: { limit: 5000, used: 42, reset: 1798686049 } } }))).toMatchObject({ used: 42, limit: 5000 });
    const cf = await readCloudflare({ CLOUDFLARE_API_TOKEN: "t" }, fake(200, { data: { viewer: { accounts: [{ w: [{ sum: { requests: 1200 } }], p: [{ sum: { requests: 800 } }, { sum: { requests: 1000 } }] }] } } }), now);
    expect(cf).toMatchObject({ used: 3000, limit: 10_000_000 });
  });
});
