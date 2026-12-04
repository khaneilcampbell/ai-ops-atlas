// Nina's dashboard (Khaneil's brief, Phase 6), shown inside her existing agent panel. It adds no data
// source: every row is read from something Atlas already has (the website checks in src/properties,
// the GitHub snapshot, the catalog, the Digital Authority drafts) and says where it came from, when, and
// whether it is live, stale, a draft, or not set up. Nothing is estimated. Plain functions; no network.

import type { Agent } from "../catalog/types";
import type { RepoSnapshot } from "../github/types";
import { effectiveLastRun, observedRun } from "../lib/derive";
import type { Deploy } from "../properties/deploys";
import { daysUntil, incidentsFor } from "../properties/incidents";
import type { WebProperty } from "../properties/registry";
import type { Loaded } from "../properties/state";
import type { SiteSnapshot } from "../properties/types";
import { DIGITAL_AUTHORITY, rankedBacklog } from "./digitalAuthority";
import { NINA_AGENT_ID } from "./knowledge";

/** live: measured within its refresh window. stale: measured, but older. draft: proposed, not confirmed. off: not set up. */
export type Freshness = "live" | "stale" | "draft" | "off";

export interface DashRow {
  /** The catalog id, for rows about one automation. */
  id?: string;
  label: string;
  value: string;
  /** Where the value came from. */
  source: string;
  /** When it was measured, if it was. */
  at: string | null;
  freshness: Freshness;
  tone?: "good" | "warn" | "bad";
  url?: string;
}

export interface DashSection {
  title: string;
  rows: DashRow[];
}

/** The site checks refresh every 15 minutes while Atlas is open; two missed rounds is stale. */
export const SITE_STALE_MS = 30 * 60_000;
/** A daily or weekly job counts as stale after 8 days without a run. */
export const JOB_STALE_MS = 8 * 86_400_000;

const fresh = (at: string | null, now: number, windowMs: number): Freshness => (at && now - Date.parse(at) <= windowMs ? "live" : "stale");

function websiteRows(p: WebProperty, site: Loaded<SiteSnapshot>, deploys: Loaded<Deploy[]>, now: number): DashRow[] {
  const src = "Atlas website checks";
  if (site.state === "off" || site.state === "loading" || !site.value) {
    const value = site.state === "loading" ? "Checking…" : site.state === "error" ? `Check failed: ${site.message ?? "no answer"}` : (site.message ?? "Not set up");
    return [{ label: "Website status", value, source: src, at: null, freshness: "off", tone: site.state === "error" ? "bad" : undefined }];
  }
  const freshness = site.state === "error" ? "stale" : fresh(site.at, now, SITE_STALE_MS);
  const s = site.value.checks;
  const incidents = incidentsFor(p, site.value, deploys.value, now);
  const worst = incidents[0]?.severity;
  const rows: DashRow[] = [
    {
      label: "Website status",
      value: incidents.length ? `${incidents.length} open incident${incidents.length === 1 ? "" : "s"}: ${incidents[0].title}` : "Healthy, no open incidents",
      source: src,
      at: site.at,
      freshness,
      tone: !incidents.length ? "good" : worst === "critical" ? "bad" : "warn",
    },
  ];
  if (s.probe.state === "ok") rows.push({ label: "Response", value: `${s.probe.data.status} in ${s.probe.data.ms} ms`, source: s.probe.source, at: s.probe.checkedAt, freshness, tone: s.probe.data.status < 400 ? "good" : "bad" });
  else rows.push({ label: "Response", value: s.probe.state === "error" ? `Check failed: ${s.probe.message}` : `Not set up: ${s.probe.need}`, source: s.probe.source, at: s.probe.state === "error" ? s.probe.checkedAt : null, freshness: s.probe.state === "error" ? freshness : "off", tone: s.probe.state === "error" ? "bad" : undefined });
  if (s.tls.state === "ok") {
    const days = daysUntil(s.tls.data.notAfter, now);
    rows.push({ label: "Certificate", value: `Expires in ${days} days`, source: s.tls.source, at: s.tls.checkedAt, freshness, tone: days > 21 ? "good" : days > 7 ? "warn" : "bad" });
  }
  if (s.performance.state === "ok" && s.performance.data.score !== null) rows.push({ label: "Lighthouse (mobile)", value: `Performance ${s.performance.data.score}`, source: s.performance.source, at: s.performance.checkedAt, freshness, url: s.performance.data.reportUrl });
  const last = deploys.value?.[0];
  if (last) rows.push({ label: "Last deploy", value: last.state === "success" ? "Succeeded" : last.state.replace("_", " "), source: last.label, at: last.at, freshness: deploys.state === "ready" ? "live" : "stale", tone: last.state === "success" ? "good" : last.state === "failure" ? "bad" : undefined, url: last.url });
  return rows;
}

function automationRows(agents: readonly Agent[], snap: RepoSnapshot | undefined, now: number): DashRow[] {
  return agents
    .filter((a) => a.ownedBy === NINA_AGENT_ID)
    .map((a) => {
      const run = observedRun(a, snap);
      const at = effectiveLastRun(a, snap);
      if (a.status === "paused") return { id: a.id, label: a.name, value: `Paused: ${a.trigger ?? "not switched on"}`, source: "Atlas catalog", at, freshness: "off" as const };
      const value = run ? `${run.conclusion === "success" ? "Passed" : run.conclusion === "failure" ? "Failed" : (run.conclusion ?? run.status)}` : at ? "Ran" : "No run recorded";
      return {
        id: a.id,
        label: a.name,
        value,
        source: run ? "GitHub Actions" : "Atlas catalog",
        at,
        freshness: at ? fresh(at, now, JOB_STALE_MS) : ("off" as const),
        tone: run?.conclusion === "success" ? ("good" as const) : run?.conclusion === "failure" ? ("bad" as const) : undefined,
        url: run?.url,
      };
    });
}

function authorityRows(): DashRow[] {
  const goals = DIGITAL_AUTHORITY.filter((g) => g.level === "initiative");
  const confirmed = goals.filter((g) => g.ownerConfirmedAt).length;
  const top = rankedBacklog()[0];
  return [
    { label: "Objectives", value: `${goals.length} proposed, ${confirmed} confirmed by you`, source: "Project Digital Authority drafts", at: null, freshness: "draft" },
    { label: "Top of the backlog", value: `${top.title} (score ${top.score})`, source: "Digital Authority ranking", at: null, freshness: "draft" },
  ];
}

/** Measures the brief asks for that Atlas can't take yet, with the reason, so none is filled with a guess. */
export const NINA_GAPS: readonly DashRow[] = [
  { label: "Visitors and conversions", value: "Not measured: the site promises no analytics (your decision, 4 Dec 2026)", source: "Owner decision", at: null, freshness: "off" },
  { label: "Search impressions", value: "Not set up: needs Google Search Console connected", source: "Google Search Console", at: null, freshness: "off" },
];

export function ninaDashboard(input: { property: WebProperty; site: Loaded<SiteSnapshot>; deploys: Loaded<Deploy[]>; agents: readonly Agent[]; snapshot: RepoSnapshot | undefined; now: number }): DashSection[] {
  return [
    { title: "khaneilcampbell.com", rows: websiteRows(input.property, input.site, input.deploys, input.now) },
    { title: "Checks and monitors Nina owns", rows: automationRows(input.agents, input.snapshot, input.now) },
    { title: "Project Digital Authority", rows: authorityRows() },
    { title: "Not measured yet", rows: [...NINA_GAPS] },
  ];
}
