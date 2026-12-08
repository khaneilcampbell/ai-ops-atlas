import { describe, expect, it } from "vitest";
import type { Agent } from "../catalog/types";
import { propertyByDomain } from "../properties/registry";
import type { SiteSnapshot } from "../properties/types";
import { ninaDashboard, SITE_STALE_MS } from "./dashboard";

const NOW = Date.parse("2026-12-04T14:00:00Z");
const p = propertyByDomain("khaneilcampbell.com")!;
const at = (msAgo: number) => new Date(NOW - msAgo).toISOString();
const nc = (source: string) => ({ state: "not-configured" as const, source, need: "token" });

function snapshot(checkedAt: string): SiteSnapshot {
  return {
    domain: p.domain,
    checks: {
      domain: nc("RDAP"),
      dns: nc("DNS"),
      tls: { state: "ok", source: "crt.sh", checkedAt, data: { issuer: "Let's Encrypt", notBefore: at(30 * 86400000), notAfter: new Date(NOW + 60 * 86400000).toISOString(), names: [p.domain], current: 1 } },
      probe: { state: "ok", source: "HTTPS probe", checkedAt, data: { status: 200, ms: 55, finalUrl: p.url, cloudflare: false, hsts: true } },
      performance: nc("PageSpeed"),
      traffic: nc("Cloudflare"),
      edgeEvents: nc("Cloudflare"),
      uptime: nc("Uptime Kuma"),
    },
  };
}
const agent = (a: Partial<Agent>) => ({ id: "x", name: "X", status: "active", lastRun: null, ownedBy: "site-builder", trigger: null, ...a }) as Agent;

describe("Nina's dashboard", () => {
  it("labels every website row with its source, age and freshness, and never fills a gap", () => {
    const fresh = ninaDashboard({ property: p, site: { state: "ready", message: null, value: snapshot(at(60_000)), at: at(60_000) }, deploys: { state: "ready", message: null, value: [], at: at(0) }, agents: [], snapshot: undefined, now: NOW });
    const site = fresh[0].rows;
    expect(site.map((r) => [r.label, r.value, r.freshness])).toEqual([
      ["Website status", "Healthy, no open incidents", "live"],
      ["Response", "200 in 55 ms", "live"],
      ["Certificate", "Expires in 60 days", "live"],
    ]);
    for (const r of site) expect(r.source).toBeTruthy();

    const old = ninaDashboard({ property: p, site: { state: "ready", message: null, value: snapshot(at(SITE_STALE_MS + 1)), at: at(SITE_STALE_MS + 1) }, deploys: { state: "loading", message: null, value: null, at: null }, agents: [], snapshot: undefined, now: NOW });
    expect(old[0].rows[0].freshness).toBe("stale");

    const off = ninaDashboard({ property: p, site: { state: "off", message: "Site checks run on the hosted site and in the Mac app.", value: null, at: null }, deploys: { state: "loading", message: null, value: null, at: null }, agents: [], snapshot: undefined, now: NOW });
    expect(off[0].rows).toEqual([{ label: "Website status", value: "Site checks run on the hosted site and in the Mac app.", source: "Atlas website checks", at: null, freshness: "off", tone: undefined }]);
  });

  it("lists only automations Nina owns, paused ones as not set up", () => {
    const d = ninaDashboard({ property: p, site: { state: "loading", message: null, value: null, at: null }, deploys: { state: "loading", message: null, value: null, at: null }, now: NOW, snapshot: undefined, agents: [agent({ id: "a", name: "Site audit", lastRun: at(86400000) }), agent({ id: "b", name: "Monitor", status: "paused", trigger: "unpublished draft" }), agent({ id: "c", name: "Other", ownedBy: "someone" })] });
    expect(d[1].rows.map((r) => [r.label, r.value, r.source, r.freshness])).toEqual([
      ["Site audit", "Ran", "Atlas catalog", "live"],
      ["Monitor", "Paused: unpublished draft", "Atlas catalog", "off"],
    ]);
  });

  it("shows Digital Authority as drafts and the gaps with their reasons", () => {
    const d = ninaDashboard({ property: p, site: { state: "loading", message: null, value: null, at: null }, deploys: { state: "loading", message: null, value: null, at: null }, agents: [], snapshot: undefined, now: NOW });
    expect(d[2].rows.every((r) => r.freshness === "draft")).toBe(true);
    expect(d[2].rows[0].value).toBe("8 proposed, 0 confirmed by you");
    expect(d[3].rows.map((r) => r.freshness)).toEqual(["off", "off"]);
  });
});
