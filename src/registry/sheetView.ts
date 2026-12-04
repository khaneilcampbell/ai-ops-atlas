// Agents > Sheet: how the grid reads a sheet copy (src/registry/sheet.ts). Cell kinds, colours,
// links, times in Khaneil's zone, sort, filters and the summary strip. Pure; the screen is
// src/views/agents/Sheet.tsx.

import { formatDateTime, formatDay, getTimeZone } from "../lib/timezone";
import type { SheetTab } from "./sheet";


export type CellKind = "status" | "link" | "time" | "number" | "text";

const STATUS_COLS = /^(status|health|workflow_status|test_result)$/i;
const TIME_COLS = /(last_run|last run|first_seen|last_changed|retired_on|retired on|tested_at|last_real_run|generated_at)/i;

/** Columns kept behind the Columns menu by default: ids, sources and test bookkeeping. */
export const HIDDEN_BY_DEFAULT = /^(agent_id|source|first_seen|retired_on|tested_at|test_note|last_real_run|workflow_id|building_id)$/i;

/** Lower-case header with spaces as underscores, so "Last run (UTC)" and "last_run" compare alike. */
export const keyOf = (h: string) => h.trim().toLowerCase().replace(/\(.*?\)/g, "").trim().replace(/\s+/g, "_");

/** Human label for a header: "where_it_runs" -> "Where it runs". */
export function labelOf(h: string): string {
  const s = h.replace(/_/g, " ").trim();
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

export function kindOf(header: string): CellKind {
  const k = keyOf(header);
  if (STATUS_COLS.test(k)) return "status";
  if (/^(links?|link)$/.test(k)) return "link";
  if (TIME_COLS.test(k)) return "time";
  if (/^(rank|count|ai_agents|automations|impact_1_to_5|effort_1_to_5)$/.test(k)) return "number";
  return "text";
}

export type Tone = "good" | "warn" | "bad" | "gray";

/** Colour of a status or health value. Unknown words stay grey rather than guessed. */
export function toneOf(value: string): Tone {
  const v = value.trim().toLowerCase();
  if (!v) return "gray";
  if (/^(live|active|healthy|pass|passing|verified)/.test(v)) return "good";
  if (/(fail|error|broken|down|unhealthy)/.test(v)) return "bad";
  if (/^(draft|configured|paused|idle|planned|stale|no recent|warning|idea)/.test(v)) return "warn";
  return "gray";
}

export interface SheetLink {
  url: string;
  label: string;
}

/** "a | b | c" -> labelled links. Only http(s) URLs; anything else is dropped. */
export function linksOf(value: string): SheetLink[] {
  const out: SheetLink[] = [];
  for (const part of value.split(/\s*\|\s*|\s+/)) {
    if (!/^https?:\/\/\S+$/i.test(part)) continue;
    let host: string;
    try {
      host = new URL(part).hostname;
    } catch {
      continue;
    }
    const label = /n8n\.cloud$/.test(host) ? "n8n" : host === "github.com" ? "GitHub" : /docs\.google\.com$/.test(host) ? "Sheet" : host.replace(/^www\./, "");
    out.push({ url: part, label });
  }
  return out;
}

/** An ISO time from the sheet in Khaneil's zone (src/lib/timezone.ts), or the text as written when it isn't a time. */
export function timeText(value: string, timeZone = getTimeZone()): string {
  const v = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}/.test(v)) return v;
  const dateOnly = v.length === 10;
  const t = Date.parse(dateOnly ? `${v}T12:00:00Z` : v);
  if (!Number.isFinite(t)) return v;
  return dateOnly ? formatDay(t, { month: "short", day: "numeric", year: "numeric" }, timeZone) : formatDateTime(t, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }, timeZone);
}

export interface SortState {
  col: number;
  desc: boolean;
}

/** Rows of a tab after search, filter chips and sort. Stable; numbers and times sort by value. */
export function viewRows(tab: SheetTab, query: string, filters: Record<number, string>, sort: SortState | null): string[][] {
  const q = query.trim().toLowerCase();
  let rows = tab.rows.filter((r) => (!q || r.some((c) => c.toLowerCase().includes(q))) && Object.entries(filters).every(([i, v]) => !v || r[Number(i)] === v));
  if (sort && sort.col < tab.header.length) {
    const kind = kindOf(tab.header[sort.col]);
    const val = (c: string) => (kind === "number" ? Number(c.replace(/[^0-9.-]/g, "")) || 0 : kind === "time" ? Date.parse(c) || 0 : c.toLowerCase());
    rows = rows
      .map((r, i) => ({ r, i }))
      .sort((a, b) => {
        const x = val(a.r[sort.col]);
        const y = val(b.r[sort.col]);
        // Blanks always last, whichever way.
        const ex = a.r[sort.col].trim() === "";
        const ey = b.r[sort.col].trim() === "";
        if (ex !== ey) return ex ? 1 : -1;
        const c = x < y ? -1 : x > y ? 1 : 0;
        return (sort.desc ? -c : c) || a.i - b.i;
      })
      .map((x) => x.r);
  }
  return rows;
}

/** The column whose values make good filter chips (status first, then kind), with counts. */
export function chipColumns(tab: SheetTab): { col: number; label: string; values: { value: string; count: number }[] }[] {
  const out: { col: number; label: string; values: { value: string; count: number }[] }[] = [];
  for (const name of ["status", "workflow_status", "kind"]) {
    const col = tab.header.findIndex((h) => keyOf(h) === name);
    if (col < 0) continue;
    const counts = new Map<string, number>();
    for (const r of tab.rows) if (r[col].trim()) counts.set(r[col], (counts.get(r[col]) ?? 0) + 1);
    if (counts.size < 2 || counts.size > 8) continue;
    out.push({ col, label: labelOf(tab.header[col]), values: [...counts].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count) });
  }
  return out;
}

export interface TabSummary {
  label: string;
  value: string;
  sub: string;
  tone?: Tone;
}

/** The summary strip for a tab: how many rows, how they split by status, and what needs a look. */
export function summarizeTab(tab: SheetTab, timeZone = getTimeZone()): TabSummary[] {
  const col = (name: string) => tab.header.findIndex((h) => keyOf(h) === name);
  const out: TabSummary[] = [{ label: "Rows", value: String(tab.rows.length), sub: tab.name }];
  const statusCol = [col("status"), col("workflow_status")].find((i) => i >= 0) ?? -1;
  if (statusCol >= 0) {
    const counts = new Map<Tone, number>();
    for (const r of tab.rows) counts.set(toneOf(r[statusCol]), (counts.get(toneOf(r[statusCol])) ?? 0) + 1);
    out.push({ label: "Live or active", value: String(counts.get("good") ?? 0), sub: "status says it runs", tone: "good" });
    out.push({ label: "Draft or configured", value: String(counts.get("warn") ?? 0), sub: "set up, not switched on" });
  }
  const health = col("health");
  if (health >= 0) {
    const bad = tab.rows.filter((r) => toneOf(r[health]) === "bad").length;
    const quiet = tab.rows.filter((r) => toneOf(r[health]) === "warn").length;
    out.push({ label: "Needs a look", value: String(bad), sub: `${quiet} with no recent runs`, tone: bad ? "bad" : undefined });
  }
  const last = col("last_run");
  if (last >= 0) {
    const newest = tab.rows.map((r) => Date.parse(r[last])).filter(Number.isFinite).sort((a, b) => b - a)[0];
    out.push({ label: "Latest run", value: newest ? timeText(new Date(newest).toISOString(), timeZone) : "None", sub: "newest last_run in the tab" });
  }
  const building = col("building");
  if (building >= 0 && out.length < 5) out.push({ label: "Buildings", value: String(new Set(tab.rows.map((r) => r[building]).filter(Boolean)).size), sub: "with a row here" });
  return out;
}

/** Columns whose values get a soft colour band per value (Excel-style grouping): district, area, kind. */
export const BAND_COLS = /^(district|area|kind)$/i;
export const BAND_COUNT = 6;

/** The same value always gets the same band, 0..BAND_COUNT-1. */
export function bandOf(value: string): number {
  let h = 0;
  for (const ch of value.trim().toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % BAND_COUNT;
}

/** Status and health first after the name, so the colour reads at a glance without scrolling sideways. */
export const FRONT_COLS = /^(status|health|workflow_status)$/i;
