// Nina's Website Operations Studio (Khaneil's brief, Phase 5): a fitted-out floor inside the Projects &
// Portfolio Studio, the building she already works in. No new building, no change to the tower's shape.
// Each station stands for one real capability and shows the same rows as her dashboard
// (src/nina/dashboard.ts), so a station's screen changes only when the work behind it does. No station
// has a control: running, merging and publishing stay where they are (n8n, GitHub, Khaneil).

import type { DashRow, DashSection } from "./dashboard";

export const WEBSITE_STUDIO = {
  name: "Website Operations Studio",
  projectId: "portfolio-site",
  /** Shared floors the studio may take, in order; it takes the first without desks. */
  floors: [2, 3, 1] as const,
};

/** What a station's screen shows; the office draws it with its own status colours. */
export type StationState = "healthy" | "attention" | "failing" | "draft" | "off";

export interface StationDef {
  id: string;
  label: string;
  /** The capability behind it, in plain words. */
  capability: string;
  /** Dashboard rows it shows: catalog ids or row labels. */
  rows: readonly string[];
}

export const STUDIO_STATIONS: readonly StationDef[] = [
  { id: "reliability", label: "Reliability console", capability: "Site checks and the 30-minute reliability monitor (NINA-001)", rows: ["Website status", "Response", "Certificate", "nina-website-reliability"] },
  { id: "engineering", label: "Engineering bench", capability: "Build, links, accessibility, page quality and workflow checks on every pull request", rows: ["site-ci", "site-checks", "site-audit", "site-workflow-lint", "Last deploy"] },
  { id: "security", label: "Security desk", capability: "Security policy check and CodeQL scanning", rows: ["security-check", "site-codeql"] },
  { id: "search", label: "Search desk", capability: "Search Console, once connected; no visitor analytics by Khaneil's decision", rows: ["Search impressions", "Visitors and conversions"] },
  { id: "strategy", label: "Digital Authority board", capability: "Project Digital Authority objectives and the ranked backlog", rows: ["Objectives", "Top of the backlog"] },
];

export interface Station extends StationDef {
  state: StationState;
  /** The worst row's value, for the screen. */
  line: string;
  /** Where that row came from. */
  source: string;
  at: string | null;
}

/** The first allowed floor without desks, or null when every one has desks. */
export function studioFloor(deskFloors: Iterable<number>): number | null {
  const taken = new Set(deskFloors);
  return WEBSITE_STUDIO.floors.find((f) => !taken.has(f)) ?? null;
}

const rank = (r: DashRow): number => (r.tone === "bad" ? 4 : r.tone === "warn" || r.freshness === "stale" ? 3 : r.freshness === "draft" ? 2 : r.freshness === "off" ? 1 : 0);
const STATE: readonly StationState[] = ["healthy", "off", "draft", "attention", "failing"];

export function studioStations(sections: readonly DashSection[]): Station[] {
  const rows = sections.flatMap((s) => s.rows);
  return STUDIO_STATIONS.map((def) => {
    const mine = rows.filter((r) => def.rows.includes(r.id ?? r.label));
    if (!mine.length) return { ...def, state: "off", line: "Not measured yet", source: "Atlas", at: null };
    const live = mine.filter((r) => r.freshness === "live");
    // A station is healthy only if something behind it is live and nothing is worse than "not set up".
    const worst = mine.reduce((a, b) => (rank(b) > rank(a) ? b : a));
    const state: StationState = rank(worst) === 1 && live.length ? "healthy" : STATE[rank(worst)];
    const shown = state === "healthy" ? live[0] : worst;
    return { ...def, state, line: `${shown.label}: ${shown.value}`, source: shown.source, at: shown.at };
  });
}
