import { describe, expect, it } from "vitest";
import { propertyByDomain } from "../src/properties/registry";
import type { SiteSnapshot } from "../src/properties/types";
import { assessHealth, checkSitemapPages, readWebsiteHealth, sitemapUrls, websiteHealth, type PageResult } from "./websiteHealth";
import type { Check } from "../src/properties/types";

const NOW = Date.parse("2026-12-04T13:00:00Z");
const AT = new Date(NOW).toISOString();
const SYNC = "s".repeat(43);
const P = propertyByDomain("khaneilcampbell.com")!;

const SITEMAP = `<?xml version="1.0"?><urlset>
  <url><loc>https://khaneilcampbell.com/</loc></url>
  <url><loc>https://khaneilcampbell.com/about.html</loc></url>
  <url><loc>https://khaneilcampbell.com/about.html</loc></url>
  <url><loc>https://elsewhere.example/page</loc></url>
  <url><loc>http://khaneilcampbell.com/insecure.html</loc></url>
  <url><loc>https://khaneilcampbell.com/projects.html?a=1&amp;b=2</loc></url>
</urlset>`;

function snap(over: Partial<SiteSnapshot["checks"]> = {}): SiteSnapshot {
  const ok = <T,>(source: string, data: T) => ({ state: "ok" as const, source, checkedAt: AT, data });
  return {
    domain: P.domain,
    checks: {
      domain: ok("RDAP", { registrar: "Cloudflare", registeredAt: null, expiresAt: "2027-10-01T00:00:00Z", updatedAt: null, status: [], nameservers: [], dnssec: null }),
      dns: ok("DoH", { a: ["185.199.108.153"], aaaa: [], ns: [], mx: [], caa: [], www: [], validated: false }),
      tls: ok("crt.sh", { issuer: "Let's Encrypt", notBefore: "2026-11-01T00:00:00Z", notAfter: "2027-01-30T00:00:00Z", names: [P.domain], current: 1 }),
      probe: ok("HTTPS", { status: 200, ms: 120, finalUrl: P.url + "/", cloudflare: false, hsts: true }),
      performance: ok("PSI", { strategy: "mobile" as const, score: 98, lcpMs: 900, cls: 0, tbtMs: 0, field: null, reportUrl: "https://pagespeed.web.dev/x" }),
      traffic: { state: "not-configured", source: "Cloudflare", need: "token" },
      edgeEvents: { state: "not-configured", source: "Cloudflare", need: "token" },
      uptime: { state: "not-configured", source: "Kuma", need: "url" },
      ...over,
    },
  } as SiteSnapshot;
}

const pagesOk = (data: PageResult[] = [{ url: P.url + "/", status: 200, ms: 50 }]): Check<PageResult[]> => ({ state: "ok", source: "Sitemap", checkedAt: AT, data });

describe("sitemapUrls", () => {
  it("keeps same-domain https pages once, in order, and decodes entities", () => {
    expect(sitemapUrls(SITEMAP, "khaneilcampbell.com")).toEqual([
      "https://khaneilcampbell.com/",
      "https://khaneilcampbell.com/about.html",
      "https://khaneilcampbell.com/projects.html?a=1&b=2",
    ]);
  });
  it("stops at the page limit", () => {
    expect(sitemapUrls(SITEMAP, "khaneilcampbell.com", 1)).toHaveLength(1);
  });
});

describe("assessHealth", () => {
  it("says healthy only when reachability and pages were measured and nothing is wrong", () => {
    const h = assessHealth(P, snap(), pagesOk(), NOW);
    expect(h.verdict).toBe("healthy");
    expect(h.fingerprint).toBe("none");
    expect(h.summary).toContain("1 sitemap pages answered");
  });

  it("says unknown, never healthy, when the site couldn't be reached and DNS also failed", () => {
    const h = assessHealth(P, snap({ probe: { state: "error", source: "HTTPS", checkedAt: AT, message: "no answer" }, dns: { state: "error", source: "DoH", checkedAt: AT, message: "resolver down" } }), pagesOk(), NOW);
    expect(h.verdict).toBe("unknown");
    expect(h.incidents).toEqual([]);
    expect(h.summary).toContain("probe, dns");
  });

  it("says down on a 5xx home page and lists it first", () => {
    const h = assessHealth(P, snap({ probe: { state: "ok", source: "HTTPS", checkedAt: AT, data: { status: 503, ms: 80, finalUrl: P.url, cloudflare: false, hsts: false } } }), pagesOk([{ url: P.url + "/about.html", status: 404, ms: 40 }]), NOW);
    expect(h.verdict).toBe("down");
    expect(h.incidents.map((i) => i.kind)).toEqual(["site-down", "page-broken"]);
  });

  it("marks broken sitemap pages and a slow home page as degraded", () => {
    const h = assessHealth(
      P,
      snap({ probe: { state: "ok", source: "HTTPS", checkedAt: AT, data: { status: 200, ms: 4200, finalUrl: P.url, cloudflare: false, hsts: true } } }),
      pagesOk([{ url: P.url + "/", status: 200, ms: 50 }, { url: P.url + "/labs.html", status: null, ms: null, error: "no answer in time" }]),
      NOW,
    );
    expect(h.verdict).toBe("degraded");
    expect(h.incidents.map((i) => i.kind).sort()).toEqual(["page-broken", "slow-response"]);
    expect(h.incidents.find((i) => i.kind === "page-broken")?.detail).toContain("labs.html (no answer in time)");
  });

  it("keeps the fingerprint stable while the same incidents stay open", () => {
    const broken = pagesOk([{ url: P.url + "/a.html", status: 404, ms: 1 }]);
    const a = assessHealth(P, snap(), broken, NOW);
    const b = assessHealth(P, snap(), broken, NOW + 30 * 60_000);
    expect(a.fingerprint).toBe(b.fingerprint);
    expect(a.fingerprint).not.toBe("none");
  });

  it("raises a certificate incident from the shared rules", () => {
    const h = assessHealth(P, snap({ tls: { state: "ok", source: "crt.sh", checkedAt: AT, data: { issuer: "LE", notBefore: "2026-09-10T00:00:00Z", notAfter: "2026-12-06T00:00:00Z", names: [], current: 1 } } }), pagesOk(), NOW);
    expect(h.incidents[0]).toMatchObject({ kind: "tls-expiring", severity: "critical" });
    expect(h.verdict).toBe("degraded");
  });
});

describe("checkSitemapPages and the hook", () => {
  const fake = (pageStatus = 200, sitemap: number | string = SITEMAP) =>
    (async (input: RequestInfo | URL, init?: RequestInit) => {
      const u = new URL(String(input));
      if (u.pathname === "/sitemap.xml") return typeof sitemap === "number" ? new Response("x", { status: sitemap }) : new Response(sitemap);
      if (u.host === "khaneilcampbell.com") return new Response(null, { status: init?.method === "HEAD" && u.pathname === "/about.html" ? pageStatus : 200 });
      if (u.host === "rdap.org") return Response.json({ events: [] });
      if (u.host === "cloudflare-dns.com") return Response.json({ Status: 0, Answer: u.searchParams.get("type") === "A" ? [{ type: 1, data: "185.199.108.153" }] : [] });
      return new Response("nope", { status: 404 });
    }) as typeof fetch;

  it("HEADs every sitemap page and reports their status", async () => {
    const c = await checkSitemapPages("khaneilcampbell.com", fake(404), NOW);
    expect(c.state).toBe("ok");
    if (c.state === "ok") expect(c.data.map((r) => r.status)).toEqual([200, 404, 200]);
  });

  it("treats a missing sitemap as a check that couldn't run", async () => {
    const c = await checkSitemapPages("khaneilcampbell.com", fake(200, 404), NOW);
    expect(c).toMatchObject({ state: "error", message: "sitemap.xml answered HTTP 404" });
  });

  it("returns a verdict end to end without a cache", async () => {
    const h = await websiteHealth("khaneilcampbell.com", {}, null, fake(), NOW);
    expect(h?.verdict).toBe("healthy");
    expect(h?.checks.find((c) => c.name === "tls")?.state).toBe("error");
  });

  it("refuses without the sync key and for unknown domains", async () => {
    const env = { USAGE_SYNC_TOKEN: SYNC };
    const url = "https://atlas.example/api/hooks/website-health?domain=";
    expect((await readWebsiteHealth(new Request(url + "khaneilcampbell.com"), {}, null, fake())).status).toBe(503);
    expect((await readWebsiteHealth(new Request(url + "khaneilcampbell.com"), env, null, fake())).status).toBe(401);
    const auth = { headers: { authorization: `Bearer ${SYNC}` } };
    expect((await readWebsiteHealth(new Request(url + "example.com", auth), env, null, fake())).status).toBe(400);
    const ok = await readWebsiteHealth(new Request(url + "khaneilcampbell.com", auth), env, null, fake());
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { verdict: string }).verdict).toBe("healthy");
  });
});
