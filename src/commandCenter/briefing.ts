// ATLAS-UX-005A: one executive briefing, built from the records Today already reads plus the
// site's daily brief (server/missions/brief.ts, ATLAS-CONT-001). It answers six questions in order:
// what changed since your last review, what was accomplished, what failed or is blocked, what needs
// a decision, what is being worked on, and what should happen next.
//
// Nothing new is stored or scheduled and no model is called. Every line says how sure Atlas is
// ("Verified", "Recorded", "Suggested", "Not finished") and where it came from, so a generated
// suggestion never reads like a verified result. A source that couldn't be read is listed as
// unavailable instead of counting as zero. "What needs a decision" is the Needs you list itself
// (UX-002), so the briefing can never show a different count from the header.
//
// This module only builds the briefing; the screen that shows it is chosen from mockups first.

import { MISSION_STATE_LABEL, missionStateLabel, type MissionView } from "../missions/types";
import { blockedWork, buildToday, type Source, type TodayInputs, type TodayTarget } from "./today";
import { needsYouList, type NeedsItem } from "./needsYouList";

/** How sure Atlas is about one line. */
export type Truth =
  /** An owner-accepted mission, a reviewed deliverable, a measurement Khaneil verified, a verified payment. */
  | "verified"
  /** Written down by the system (a state change, a run, a failure), but nobody has checked the result. */
  | "recorded"
  /** Atlas's own next-step suggestion: Khaneil decides. */
  | "suggested"
  /** Started or finished without proof of a result yet. */
  | "incomplete";

export const TRUTH_LABEL: Record<Truth, string> = {
  verified: "Verified",
  recorded: "Recorded",
  suggested: "Suggested",
  incomplete: "Not finished",
};

export interface BriefLine {
  id: string;
  title: string;
  detail: string;
  truth: Truth;
  /** The record the line came from, in plain words. */
  source: string;
  /** When it happened, if the record says. */
  at: string | null;
  open: TodayTarget | null;
  /** For a "Needs your decision" line: what Khaneil does (Approve, Decide, Review, Fix) and whether it's urgent. */
  verb?: string;
  urgent?: boolean;
}

/**
 * The parts of the site's daily brief (GET /api/missions/brief) the briefing reads. A part that
 * couldn't be read on the site is null there, and stays null here.
 */
export interface SiteBrief {
  window: { from: string; to: string; hours: number };
  missionsCompleted: { code: string; title: string }[] | null;
  deliverables: { verified: number; unverified: number } | null;
  reviews: { passed: number; failed: number } | null;
  revenue: { payments: number; netUsd: number } | null;
  runs: { total: number; failed: number } | null;
  failed: { code: string; state: string; state_reason: string | null }[] | null;
  workersOnline: boolean | null;
  risks: string[];
}

export interface SourceNote {
  name: string;
  /** Why it couldn't be read; for the daily brief when read, the window it covers. */
  ok: boolean;
  note: string;
}

export interface BriefSection {
  id: "since" | "done" | "failed" | "decide" | "working" | "next";
  title: string;
  lines: BriefLine[];
  /** Said when there are no lines: "nothing" when every source was read, "unknown" otherwise. */
  empty: string;
}

export interface Briefing {
  /** The review window: since the last review, or the last 24 hours on a first visit. */
  since: string;
  firstReview: boolean;
  sections: BriefSection[];
  /** Same number as the header's Needs you button. */
  needsCount: number;
  needsComplete: boolean;
  sources: SourceNote[];
  /** One sentence for the top of the screen. */
  headline: string;
}

const DAY = 86_400_000;
const after = (at: string | null | undefined, since: number) => at != null && Date.parse(at) > since;
const rows = <T>(s: Source<T>): readonly T[] => (s.ok ? s.rows : []);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const toMissions: TodayTarget = { to: "missions" };

/** Reads the site's answer defensively: a missing or odd part becomes null, never zero. */
export function parseSiteBrief(body: unknown): SiteBrief | null {
  if (!body || typeof body !== "object") return null;
  type Part = { value?: unknown } | undefined;
  const b = body as { window?: { from?: unknown; to?: unknown; hours?: unknown }; results?: Record<string, Part>; activity?: Record<string, Part>; attention?: { failed?: Part; risks?: unknown } };
  const w = b.window;
  if (!w || typeof w.from !== "string" || typeof w.to !== "string") return null;
  const from = w.from;
  const to = w.to;
  const val = (x: unknown) => (x && typeof x === "object" && "value" in (x as object) ? (x as { value: unknown }).value : null);
  const obj = <T>(x: unknown, keys: (keyof T)[]): T | null => {
    const v = val(x) as Record<string, unknown> | null;
    return v && typeof v === "object" && keys.every((k) => typeof v[k as string] === "number") ? (v as T) : null;
  };
  const list = <T>(x: unknown): T[] | null => {
    const v = val(x);
    return Array.isArray(v) ? (v as T[]) : null;
  };
  const cloud = val(b.results?.cloud) as { workers?: { online?: boolean }[] } | null;
  return {
    window: { from, to, hours: Number(w.hours) || 24 },
    missionsCompleted: list(b.results?.missionsCompleted),
    deliverables: obj(b.results?.deliverables, ["verified", "unverified"]),
    reviews: obj(b.results?.reviews, ["passed", "failed"]),
    revenue: obj(b.results?.revenue, ["payments", "netUsd"]),
    runs: obj(b.activity?.runs, ["total", "failed"]),
    failed: list(b.attention?.failed),
    workersOnline: cloud && Array.isArray(cloud.workers) ? cloud.workers.some((x) => x.online === true) : null,
    risks: Array.isArray(b.attention?.risks) ? (b.attention.risks as unknown[]).filter((r: unknown): r is string => typeof r === "string") : [],
  };
}

function missionChange(m: MissionView): { title: string; truth: Truth; at: string } | null {
  if (m.state === "COMPLETED") return { title: missionStateLabel(m.state, m.mode), truth: "incomplete", at: m.completedAt ?? m.updatedAt };
  if (m.state === "FAILED" || m.state === "BLOCKED" || m.state === "PAUSED" || m.state === "CANCELLED") return { title: MISSION_STATE_LABEL[m.state], truth: "recorded", at: m.updatedAt };
  return { title: `Now ${MISSION_STATE_LABEL[m.state].toLowerCase()}`, truth: "recorded", at: m.updatedAt };
}

/**
 * The briefing. `lastReview` is when Khaneil last marked the briefing read (null on a first visit:
 * the last 24 hours). `site` is the daily brief, or null when it couldn't be read on this device.
 */
export function buildBriefing(i: TodayInputs, opts: { lastReview: string | null; site: SiteBrief | null; siteWhy?: string }): Briefing {
  const now = i.now.getTime();
  const sinceMs = opts.lastReview && Number.isFinite(Date.parse(opts.lastReview)) ? Math.min(Date.parse(opts.lastReview), now) : now - DAY;
  const since = new Date(sinceMs).toISOString();
  const today = buildToday(i);
  const needs = needsYouList(i);
  const site = opts.site;
  const accepted = new Set((site?.missionsCompleted ?? []).map((m) => m.code));

  // 1. What changed since the last review: mission state changes, decisions decided, measurements.
  const changed: BriefLine[] = [];
  for (const m of rows(i.missions)) {
    if (!after(m.updatedAt, sinceMs)) continue;
    const c = missionChange(m);
    if (!c) continue;
    const truth: Truth = m.state === "COMPLETED" && accepted.has(m.code) ? "verified" : c.truth;
    changed.push({ id: `since:mission:${m.id}`, title: `${m.code} · ${m.title}`, detail: `Mission · ${c.title}`, truth, source: "Missions", at: c.at, open: toMissions });
  }
  for (const d of rows(i.decisions)) {
    if (!after(d.updatedAt ?? d.createdAt, sinceMs)) continue;
    changed.push({ id: `since:decision:${d.id}`, title: `${d.code} · ${d.title}`, detail: `Decision · ${d.stateLabel}`, truth: "recorded", source: "Decisions", at: d.updatedAt ?? d.createdAt, open: { to: "decisions" } });
  }
  for (const m of rows(i.measurements)) {
    if (!after(m.measured_at, sinceMs)) continue;
    changed.push({ id: `since:measure:${m.goal_code}:${m.measured_at}`, title: `${m.goal_code} measured ${`${m.value} ${m.unit}`.trim()}`, detail: `Result · ${m.source}`, truth: m.owner_verified_at ? "verified" : "recorded", source: "Compass results", at: m.measured_at, open: { to: "compass" } });
  }
  changed.sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));

  // 2. What was accomplished: only proof counts as verified (accepted missions, reviewed deliverables,
  // measurements Khaneil verified, verified payments). A completed mission nobody accepted is "Not finished".
  const done: BriefLine[] = [];
  for (const m of site?.missionsCompleted ?? []) done.push({ id: `done:accepted:${m.code}`, title: `${m.code} · ${m.title}`, detail: "Mission accepted by you · live", truth: "verified", source: "Daily brief · mission records", at: null, open: toMissions });
  for (const m of rows(i.missions)) {
    if (m.state !== "COMPLETED" || accepted.has(m.code) || !after(m.completedAt, sinceMs)) continue;
    done.push({ id: `done:completed:${m.id}`, title: `${m.code} · ${m.title}`, detail: "Mission completed · result not yet accepted", truth: "incomplete", source: "Missions", at: m.completedAt, open: toMissions });
  }
  if (site?.deliverables && site.deliverables.verified + site.deliverables.unverified > 0)
    done.push({ id: "done:deliverables", title: `${plural(site.deliverables.verified, "deliverable")} verified`, detail: `${site.deliverables.unverified} not yet checked · not dry runs`, truth: site.deliverables.verified ? "verified" : "incomplete", source: "Daily brief · deliverables", at: null, open: toMissions });
  if (site?.reviews && site.reviews.passed + site.reviews.failed > 0)
    done.push({ id: "done:reviews", title: `${plural(site.reviews.passed, "review")} passed`, detail: `${site.reviews.failed} failed its checks`, truth: "verified", source: "Daily brief · deliverable reviews", at: null, open: toMissions });
  if (site?.revenue && site.revenue.payments > 0)
    done.push({ id: "done:revenue", title: `${plural(site.revenue.payments, "payment")} · $${site.revenue.netUsd.toFixed(2)} net`, detail: "Live Stripe payments you verified", truth: "verified", source: "Daily brief · payments", at: null, open: null });
  for (const m of rows(i.measurements))
    if (m.owner_verified_at && after(m.measured_at, sinceMs))
      done.push({ id: `done:measure:${m.goal_code}:${m.measured_at}`, title: `${m.goal_code} · ${`${m.value} ${m.unit}`.trim()}`, detail: `Result you verified · ${m.source}`, truth: "verified", source: "Compass results", at: m.measured_at, open: { to: "compass" } });

  // 3. What failed or is blocked: Today's blocked missions, then the brief's failures and risks not
  // already listed. Agent failures and alerts are Fix lines in the Needs you list, so they're not repeated.
  const failedLines: BriefLine[] = blockedWork(i).map((l) => ({ id: `failed:${l.id}`, title: l.title, detail: l.detail, truth: "recorded" as Truth, source: l.source, at: l.since, open: l.open }));
  const listedCodes = new Set(rows(i.missions).filter((m) => failedLines.some((f) => f.id === `failed:blocked:${m.id}`)).map((m) => m.code));
  for (const f of site?.failed ?? [])
    if (!listedCodes.has(f.code)) failedLines.push({ id: `failed:site:${f.code}`, title: f.code, detail: `${f.state.charAt(0)}${f.state.slice(1).toLowerCase()}${f.state_reason ? ` · ${f.state_reason}` : ""}`, truth: "recorded", source: "Daily brief · missions", at: null, open: toMissions });
  if (site?.runs && site.runs.failed > 0)
    failedLines.push({ id: "failed:runs", title: `${plural(site.runs.failed, "agent run")} failed`, detail: `Of ${site.runs.total} in the last ${site.window.hours} hours`, truth: "recorded", source: "Daily brief · agent runs", at: null, open: null });
  if (site?.workersOnline === false)
    failedLines.push({ id: "failed:worker", title: "No cloud worker online", detail: "Cloud missions wait until a worker sends a heartbeat", truth: "recorded", source: "Daily brief · cloud runtime", at: null, open: null });

  // 4. What needs a decision: the Needs you list, item for item (UX-002).
  const decide: BriefLine[] = needs.items.map((n: NeedsItem) => ({ id: `decide:${n.id}`, title: n.title, detail: n.detail, truth: "recorded" as Truth, source: n.source, at: n.since, open: n.open, verb: n.verb, urgent: n.urgent }));

  // 5. What is being worked on: running missions with their progress. Progress is steps the engine
  // recorded, not proof of a result, so it's "Not finished".
  const working: BriefLine[] = rows(i.missions)
    .filter((m) => m.state === "RUNNING" || m.state === "APPROVED" || m.state === "PLANNING")
    .map((m) => ({ id: `working:${m.id}`, title: `${m.code} · ${m.title}`, detail: `${MISSION_STATE_LABEL[m.state]} · ${m.progress.done} of ${m.progress.total} steps done${m.progress.awaitingApproval ? ` · ${m.progress.awaitingApproval} waiting on you` : ""}`, truth: "incomplete" as Truth, source: "Missions", at: m.updatedAt, open: toMissions }));

  // 6. What should happen next: Today's next action, always marked as Atlas's suggestion.
  const next: BriefLine[] = today.next ? [{ id: `next:${today.next.id}`, title: `${today.next.verb}: ${today.next.title}`, detail: today.next.detail, truth: "suggested", source: today.next.source, at: null, open: today.next.open }] : [];

  const sources: SourceNote[] = [
    ...(["goals", "measurements", "approvals", "missions", "decisions"] as const).map((k) => {
      const s = i[k];
      const name = { goals: "Goals", measurements: "Results", approvals: "Approvals", missions: "Missions", decisions: "Decisions" }[k];
      return { name, ok: s.ok, note: s.ok ? "" : s.why };
    }),
    site ? { name: "Daily brief", ok: true, note: `last ${site.window.hours} hours` } : { name: "Daily brief", ok: false, note: opts.siteWhy ?? "Not reached on this device" },
  ];
  const allRead = sources.every((s) => s.ok);
  const missionsRead = i.missions.ok;
  const empty = (word: string) => (allRead ? word : "Unknown: not every source was reached");

  const sections: BriefSection[] = [
    { id: "since", title: opts.lastReview ? "Since your last review" : "In the last 24 hours", lines: changed, empty: missionsRead ? empty("Nothing changed") : "Unknown: missions not reached" },
    { id: "done", title: "Accomplished", lines: done, empty: empty("Nothing verified yet in this window") },
    { id: "failed", title: "Failed or blocked", lines: failedLines, empty: empty("Nothing failed or blocked") },
    { id: "decide", title: "Needs your decision", lines: decide, empty: needs.complete ? "Nothing waits for you" : "Unknown: not every source was reached" },
    { id: "working", title: "Being worked on", lines: working, empty: missionsRead ? "No mission is running" : "Unknown: missions not reached" },
    { id: "next", title: "Suggested next", lines: next, empty: "Nothing to suggest from the sources Atlas can read" },
  ];
  const verified = done.filter((d) => d.truth === "verified").length;
  const headline = [
    needs.items.length ? `${needs.complete ? "" : "At least "}${plural(needs.items.length, "thing")} need${needs.items.length === 1 ? "s" : ""} you` : needs.complete ? "Nothing needs you" : "Can't tell yet what needs you",
    `${verified} verified result${verified === 1 ? "" : "s"}`,
    failedLines.length ? `${failedLines.length} failed or blocked` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return { since, firstReview: !opts.lastReview, sections, needsCount: needs.items.length, needsComplete: needs.complete, sources, headline };
}
