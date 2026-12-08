import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { decideCode, sdkSource } from "./build-sdk.mjs";

const require = createRequire(import.meta.url);
const { readVerdict, decide, runRecord, HEARTBEAT_MS } = require("./engine.cjs");

const NOW = Date.parse("2026-12-04T13:00:00Z");
const healthy = { domain: "khaneilcampbell.com", verdict: "healthy", fingerprint: "none", incidents: [], checks: [], summary: "khaneilcampbell.com is healthy.", checkedAt: "2026-12-04T13:00:00Z" };
const down = { ...healthy, verdict: "down", fingerprint: "k:down", incidents: [{ key: "k:down", kind: "site-down", severity: "critical", title: "Site is returning errors" }], summary: "khaneilcampbell.com is down." };

describe("Nina · Website Reliability Monitor decisions", () => {
  it("never reads a failed Atlas answer as healthy", () => {
    expect(readVerdict({ statusCode: 401, body: { message: "The sync key doesn't match" } })).toMatchObject({ verdict: "unknown", fingerprint: "atlas-unreachable" });
    expect(readVerdict(undefined).verdict).toBe("unknown");
    // Live finding 2026-12-04 (n8n execution 1660): before the hook ships, the site answers 200 with its HTML page.
    expect(readVerdict({ statusCode: 200, body: "<!doctype html><html></html>" })).toMatchObject({ verdict: "unknown", fingerprint: "atlas-hook-missing" });
    expect(readVerdict({ statusCode: 200, body: "<html>" }).summary).toContain("not live yet");
    expect(readVerdict({ statusCode: 200, body: healthy }).verdict).toBe("healthy");
  });

  it("records the first run, then stays quiet while nothing changes", () => {
    const first = decide(healthy, {}, NOW);
    expect(first).toMatchObject({ record: true, reason: "change" });
    const again = decide(healthy, first.state, NOW + 30 * 60_000);
    expect(again).toMatchObject({ record: false, reason: "unchanged" });
    expect(again.state.recordedAt).toBe(first.state.recordedAt);
  });

  it("records a daily heartbeat", () => {
    const first = decide(healthy, {}, NOW);
    expect(decide(healthy, first.state, NOW + HEARTBEAT_MS).reason).toBe("heartbeat");
  });

  it("flags a new critical incident for Khaneil, then its recovery", () => {
    const ok = decide(healthy, {}, NOW).state;
    const bad = decide(down, ok, NOW + 1);
    expect(bad.critical).toHaveLength(1);
    const body = runRecord(down, bad, { execution: "9", nowMs: NOW + 1 });
    expect(body.artifacts[0]).toMatchObject({ outputKey: "site-builder:website-reliability", requiresApproval: true });
    expect(body.source).toMatchObject({ agent: "site-builder", via: "n8n", execution: "n8n-9" });
    const back = decide(healthy, bad.state, NOW + 2);
    expect(back).toMatchObject({ record: true, recovered: true, closed: ["k:down"] });
    expect(runRecord(healthy, back, { execution: "10", nowMs: NOW + 2 }).artifacts[0].requiresApproval).toBe(false);
  });

  it("does not raise the same critical incident twice", () => {
    const bad = decide(down, {}, NOW);
    expect(decide(down, bad.state, NOW + 30 * 60_000)).toMatchObject({ record: false, critical: [] });
  });
});

describe("generated n8n workflow", () => {
  it("is current with the engine", () => {
    expect(readFileSync(new URL("../n8n/nina-website-reliability.sdk.js", import.meta.url), "utf8")).toBe(sdkSource());
  });

  it("Decide runs as an n8n Code node and makes no network calls", () => {
    const src = decideCode();
    expect(src).not.toMatch(/module\.exports|require\(|fetch\(/);
    const store = {};
    const $ = (name) => ({ first: () => ({ json: name === "Read website health" ? { statusCode: 200, body: down } : {} }) });
    const run = () => new Function("$", "$execution", "$getWorkflowStaticData", src)($, { id: "77" }, () => store);
    const out = run();
    expect(out).toHaveLength(1);
    expect(out[0].json).toMatchObject({ verdict: "down", reason: "change" });
    expect(run()).toEqual([]);
  });

  it("has no schedule turned on by itself and uses only the existing Atlas credentials", () => {
    const sdk = sdkSource();
    expect(sdk).toContain("Every 30 minutes");
    expect(sdk).not.toMatch(/anthropic|openai|api\.resend/i);
    expect(sdk.match(/credentials: \{ httpBearerAuth: \{ id: "([A-Za-z0-9]+)"/g)).toHaveLength(2);
  });
});
