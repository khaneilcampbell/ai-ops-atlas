// Evidence labels and freshness limits for the Live Intelligence Bridge (docs/context-bridge/
// live-bridge-phase1.md). A fact can carry several labels at once: a live read is not the same as
// an independently verified one, and a derived figure says which records it came from. Conflicting
// labels are kept side by side, never collapsed into one score.

import type { SourceRef, Verification } from "./types";

export const EVIDENCE = [
  "live_observed", // read from an operational source during this request
  "production_recorded", // read from a stored production record (Postgres, D1)
  "synchronized_snapshot", // sent by the Mac app earlier; carries its sync time
  "repository_configured", // declared by code, catalog or docs on main
  "independently_verified", // confirmed by a separate check (e.g. Stripe sync, GitHub verify)
  "derived", // calculated here from the disclosed sources
  "self_reported", // an agent's own claim, not confirmed
  "synthetic", // test, simulation or demonstration data
  "unknown",
] as const;
export type Evidence = (typeof EVIDENCE)[number];

/** Where a source lives. Drives its freshness limit. */
export type SourceType = "repository" | "postgres" | "d1" | "n8n" | "github" | "cloudflare" | "mac_snapshot" | "derived";

/**
 * How old a source may be before its answer is marked stale, in minutes. Proposed targets from the
 * brief, kept in one place; reconcile with real update schedules before relying on them.
 */
export const FRESHNESS_MINUTES = {
  system_health: 15,
  missions: 5,
  workflows: 15,
  engineering: 15,
  commerce: 15,
  agents: 24 * 60,
  strategy: 24 * 60,
  academy: 24 * 60,
  repository: 24 * 60,
  mac_snapshot: 24 * 60,
} as const;
export type FreshnessClass = keyof typeof FRESHNESS_MINUTES;

/** The labels a source has when it does not list its own: from its older single `verification`. */
export function evidenceOf(s: Pick<SourceRef, "verification" | "evidence">): Evidence[] {
  if (s.evidence?.length) return [...s.evidence];
  const byVerification: Record<Verification, Evidence> = { production: "production_recorded", repository: "repository_configured", not_verified: "unknown" };
  return [byVerification[s.verification]];
}

export type Freshness = "current" | "stale" | "unknown";

/** Whether a source is within its limit, from when it was observed (or read, if never observed). */
export function freshnessOf(s: Pick<SourceRef, "readAt" | "observedAt" | "freshnessClass">, now: Date): { freshness: Freshness; ageMinutes: number | null; limitMinutes: number } {
  const limitMinutes = FRESHNESS_MINUTES[s.freshnessClass ?? "repository"];
  const at = s.observedAt ?? s.readAt;
  if (!at || Number.isNaN(Date.parse(at))) return { freshness: "unknown", ageMinutes: null, limitMinutes };
  const ageMinutes = Math.max(0, Math.round((now.getTime() - Date.parse(at)) / 60_000));
  return { freshness: ageMinutes > limitMinutes ? "stale" : "current", ageMinutes, limitMinutes };
}
