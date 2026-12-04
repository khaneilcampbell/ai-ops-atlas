// NINA-001 Website Reliability Monitor: one plain-code health verdict for a website property.
// n8n's "Nina · Website Reliability Monitor" asks GET /api/hooks/website-health?domain=… with the
// sync key. It reuses the property checks (server/properties.ts: DNS, certificate, registration,
// reachability, PageSpeed, all cached) and the incident rules (src/properties/incidents.ts), and adds
// one thing they lack: every page in the site's sitemap must answer. No model calls.
//
// A check that couldn't run makes the verdict "unknown", never "healthy". The fingerprint changes
// only when the set of open incidents changes, so the workflow reports changes, not every run.

import { propertyByDomain, PROPERTY_DOMAINS, type WebProperty } from "../src/properties/registry";
import { siteIncidents, type Incident } from "../src/properties/incidents";
import type { Check, SiteSnapshot } from "../src/properties/types";
import { bearerOk } from "./live";
import { reply } from "./http";
import { edgeCache, snapshot, type CheckCache, type PropertyEnv } from "./properties";

type Fetcher = typeof fetch;

/** Pages the monitor reads from the sitemap, at most. The portfolio has 13. */
export const MAX_PAGES = 25;
/** A home page slower than this (time to the response headers) is a warning. */
export const SLOW_RESPONSE_MS = 3000;
const PAGE_TIMEOUT_MS = 10_000;
const SOURCE_PAGES = "Sitemap pages (one HEAD request each)";

export interface PageResult {
  url: string;
  /** HTTP status after redirects, or null when the page didn't answer. */
  status: number | null;
  ms: number | null;
  error?: string;
}

export type Verdict = "healthy" | "degraded" | "down" | "unknown";

export interface WebsiteHealth {
  domain: string;
  checkedAt: string;
  verdict: Verdict;
  /** Sorted incident keys; changes only when an incident opens or closes. */
  fingerprint: string;
  incidents: Incident[];
  /** Each check's state and source, so the report can say what was and wasn't measured. */
  checks: { name: string; state: Check<unknown>["state"]; source: string; detail: string }[];
  pages: Check<PageResult[]>;
  summary: string;
}

/** Same-site page URLs from a sitemap, in order, without duplicates. */
export function sitemapUrls(xml: string, domain: string, max = MAX_PAGES): string[] {
  const out: string[] = [];
  for (const m of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)) {
    let u: URL;
    try {
      u = new URL(m[1].replace(/&amp;/g, "&"));
    } catch {
      continue;
    }
    if (u.protocol !== "https:" || u.hostname.replace(/^www\./, "") !== domain) continue;
    if (!out.includes(u.href)) out.push(u.href);
    if (out.length >= max) break;
  }
  return out;
}

/** Reads the sitemap and sends one HEAD request per page. A missing sitemap is an error, not a pass. */
export async function checkSitemapPages(domain: string, fetcher: Fetcher, now = Date.now()): Promise<Check<PageResult[]>> {
  const checkedAt = new Date(now).toISOString();
  let urls: string[];
  try {
    const r = await fetcher(`https://${domain}/sitemap.xml`, { headers: { "user-agent": "Atlas site check" }, signal: AbortSignal.timeout(PAGE_TIMEOUT_MS) });
    if (!r.ok) return { state: "error", source: SOURCE_PAGES, checkedAt, message: `sitemap.xml answered HTTP ${r.status}` };
    urls = sitemapUrls(await r.text(), domain);
  } catch (e) {
    return { state: "error", source: SOURCE_PAGES, checkedAt, message: `sitemap.xml: ${why(e)}` };
  }
  if (!urls.length) return { state: "error", source: SOURCE_PAGES, checkedAt, message: "sitemap.xml lists no pages on this domain" };
  const data = await Promise.all(
    urls.map(async (url): Promise<PageResult> => {
      const t = Date.now();
      try {
        const r = await fetcher(url, { method: "HEAD", redirect: "follow", headers: { "user-agent": "Atlas site check" }, signal: AbortSignal.timeout(PAGE_TIMEOUT_MS) });
        return { url, status: r.status, ms: Date.now() - t };
      } catch (e) {
        return { url, status: null, ms: null, error: why(e) };
      }
    }),
  );
  return { state: "ok", source: SOURCE_PAGES, checkedAt, data };
}

const why = (e: unknown) => (e instanceof Error ? (e.name === "TimeoutError" ? "no answer in time" : e.message) : "unknown error");
const dateOnly = (iso: string) => iso.slice(0, 10);

function pageIncidents(p: WebProperty, pages: Check<PageResult[]>): Incident[] {
  if (pages.state !== "ok") return [];
  const broken = pages.data.filter((r) => r.status === null || r.status >= 400);
  if (!broken.length) return [];
  const list = broken.map((r) => `${r.url} (${r.status ?? r.error})`).join(", ");
  return [{
    key: `${p.id}:pages:${broken.map((r) => r.url).sort().join("|")}`,
    propertyId: p.id,
    kind: "page-broken",
    severity: "warning",
    title: broken.length === 1 ? "A sitemap page doesn't load" : `${broken.length} sitemap pages don't load`,
    detail: `Listed in sitemap.xml but not answering: ${list}. Checked ${dateOnly(pages.checkedAt)}.`,
    since: pages.checkedAt,
    actions: [{ label: "Open the sitemap", url: `${p.url}/sitemap.xml` }, p.deployConsole],
  }];
}

function slowIncidents(p: WebProperty, s: SiteSnapshot): Incident[] {
  const pr = s.checks.probe;
  if (pr.state !== "ok" || pr.data.status >= 500 || pr.data.ms <= SLOW_RESPONSE_MS) return [];
  return [{
    key: `${p.id}:slow-response:${dateOnly(pr.checkedAt)}`,
    propertyId: p.id,
    kind: "slow-response",
    severity: "warning",
    title: `Home page took ${(pr.data.ms / 1000).toFixed(1)} s to answer`,
    detail: `${p.url} took ${pr.data.ms} ms to send its response headers (warning above ${SLOW_RESPONSE_MS} ms).`,
    since: pr.checkedAt,
    actions: [{ label: "Open the site", url: p.url }],
  }];
}

function detailOf(c: Check<unknown>): string {
  if (c.state === "ok") return `checked ${c.checkedAt}`;
  if (c.state === "error") return c.message;
  return `needs ${c.need}`;
}

/** The verdict from a snapshot and the page check. Pure, so the tests can drive every case. */
export function assessHealth(p: WebProperty, s: SiteSnapshot, pages: Check<PageResult[]>, now: number): WebsiteHealth {
  const incidents = [...siteIncidents(p, s, now), ...slowIncidents(p, s), ...pageIncidents(p, pages)].sort(
    (a, b) => (a.severity === b.severity ? a.key.localeCompare(b.key) : a.severity === "critical" ? -1 : 1),
  );
  const core = { probe: s.checks.probe, dns: s.checks.dns, tls: s.checks.tls, domain: s.checks.domain, performance: s.checks.performance };
  const checks = [
    ...Object.entries(core).map(([name, c]) => ({ name, state: c.state, source: c.source, detail: detailOf(c) })),
    { name: "pages", state: pages.state, source: pages.source, detail: detailOf(pages) },
  ];
  const down = incidents.some((i) => i.severity === "critical" && (i.kind === "site-down" || i.kind === "no-address"));
  // Reachability and the page check decide whether "healthy" can be said at all.
  const measured = s.checks.probe.state === "ok" && pages.state === "ok";
  const verdict: Verdict = down ? "down" : incidents.length ? "degraded" : measured ? "healthy" : "unknown";
  const notRun = checks.filter((c) => c.state !== "ok").map((c) => c.name);
  const summary =
    verdict === "healthy"
      ? `${p.domain} is healthy${pages.state === "ok" ? `: home page and ${pages.data.length} sitemap pages answered` : ""}.${notRun.length ? ` Not measured: ${notRun.join(", ")}.` : ""}`
      : verdict === "unknown"
        ? `${p.domain} could not be fully checked (${notRun.join(", ")} did not run). No incident found in what was measured.`
        : `${p.domain} is ${verdict}: ${incidents.map((i) => i.title).join("; ")}.`;
  return {
    domain: p.domain,
    checkedAt: new Date(now).toISOString(),
    verdict,
    fingerprint: incidents.map((i) => i.key).sort().join(",") || "none",
    incidents,
    checks,
    pages,
    summary,
  };
}

export async function websiteHealth(domain: string, env: PropertyEnv, cache: CheckCache | null, fetcher: Fetcher = fetch, now = Date.now()): Promise<WebsiteHealth | null> {
  const p = propertyByDomain(domain);
  if (!p) return null;
  const [s, pages] = await Promise.all([snapshot(domain, env, cache, fetcher, now), checkSitemapPages(domain, fetcher, now)]);
  return assessHealth(p, s, pages, now);
}

/** GET /api/hooks/website-health?domain=…, with the sync key (n8n's "Atlas Sync" credential). Read only. */
export async function readWebsiteHealth(req: Request, env: PropertyEnv, cache = edgeCache(), fetcher: Fetcher = fetch): Promise<Response> {
  if (!env.USAGE_SYNC_TOKEN) return reply(503, { message: "Website sync isn't set up on the site yet (USAGE_SYNC_TOKEN missing)." });
  if (!bearerOk(req, env.USAGE_SYNC_TOKEN)) return reply(401, { message: "The sync key doesn't match the site's USAGE_SYNC_TOKEN." });
  const d = (new URL(req.url).searchParams.get("domain") ?? "").trim().toLowerCase();
  if (!PROPERTY_DOMAINS.includes(d)) return reply(400, { message: `Unknown property. Atlas checks only: ${PROPERTY_DOMAINS.join(", ")}.` });
  return reply(200, (await websiteHealth(d, env, cache, fetcher)) as never);
}
