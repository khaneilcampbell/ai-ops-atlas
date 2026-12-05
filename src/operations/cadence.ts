import type { Agent } from "../catalog/types";
import { fireTimes, parseCron } from "../manage/cron";
import { n8nWorkflowIds } from "../n8n/links";
import type { N8nSnapshot } from "../n8n/types";

// How often an agent or automation is expected to run, worked out from what Atlas already records:
// the catalog's `alerts.report_within`, the Schedule Trigger crons n8n reports for its linked workflows,
// a five-field cron in its registry schedule, or plain words in its trigger. Nothing new is stored.
// A weekly agent is judged against a week, never against today.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export type CadenceKind = "schedule" | "event" | "on-demand" | "unknown";

export interface Cadence {
  kind: CadenceKind;
  /** The longest normal gap between two runs, in ms. Null when runs are not on a clock. */
  everyMs: number | null;
  /** Where the cadence came from, for the evidence line. */
  basis: "report_within" | "n8n schedule" | "registry schedule" | "trigger text" | "trigger type" | "none";
  label: string;
}

/** A run older than this is overdue: the normal gap plus half again and a 30-minute allowance. */
export function staleAfterMs(c: Cadence): number | null {
  return c.everyMs == null ? null : Math.round(c.everyMs * 1.5 + 30 * MINUTE);
}

export function cadenceLabel(ms: number): string {
  if (ms < HOUR) return `every ${Math.round(ms / MINUTE)} min`;
  if (ms < DAY) return `every ${+(ms / HOUR).toFixed(1)} h`;
  if (ms <= 1.5 * DAY) return "daily";
  if (ms <= 8 * DAY) return ms <= 3.5 * DAY ? `every ${Math.round(ms / DAY)} days` : "weekly";
  return ms <= 32 * DAY ? "monthly" : `every ${Math.round(ms / DAY)} days`;
}

/** The longest gap between fire times of a cron over five weeks (weekdays-only crons gap over the weekend). */
export function cronGapMs(cron: string): number | null {
  try {
    const c = parseCron(cron);
    const from = Date.UTC(2026, 0, 5); // a fixed Monday, so the answer never depends on today
    const times = fireTimes(c, from, from + 70 * DAY, 2000);
    if (times.length < 2) return times.length === 1 ? 31 * DAY : null;
    let gap = 0;
    for (let i = 1; i < times.length; i++) gap = Math.max(gap, times[i] - times[i - 1]);
    return gap;
  } catch {
    return null;
  }
}

const CRON_IN_TEXT = /(?:^|[\s:(])((?:[\d*/,-]+\s+){4}[\d*/,-]+)(?=\s|\(|$)/;

const WORDS: [RegExp, number][] = [
  [/every\s+(\d+)\s*(?:min|minutes?)\b/i, MINUTE],
  [/every\s+(\d+)\s*(?:h|hrs?|hours?)\b/i, HOUR],
  [/\bhourly\b|every hour\b/i, HOUR],
  [/\b(?:daily|every day|each day|nightly|every morning|every evening|weekdays?)\b/i, DAY],
  [/\b(?:weekly|every week|mondays|tuesdays|wednesdays|thursdays|fridays|saturdays|sundays|every (?:mon|tue|wed|thu|fri|sat|sun)[a-z]*)\b/i, 7 * DAY],
  [/\b(?:monthly|every month|1st of (?:the|each) month)\b/i, 31 * DAY],
];
const EVENT = /\b(?:when|on (?:push|merge|pull request|form|webhook|each)|each time|webhook|after each|triggered by|on new)\b/i;
const ON_DEMAND = /\b(?:on demand|on-demand|on request|manual(?:ly)?|by hand|when khaneil|planned)\b/i;

function fromWords(text: string): number | null {
  for (const [re, unit] of WORDS) {
    const m = re.exec(text);
    if (!m) continue;
    const n = m[1] ? Number(m[1]) : 1;
    if (Number.isFinite(n) && n > 0) return (unit === MINUTE || unit === HOUR ? n : 1) * unit;
  }
  return null;
}

export function cadenceOf(agent: Pick<Agent, "trigger" | "alerts" | "registry" | "links">, n8n: N8nSnapshot | null = null): Cadence {
  const within = agent.alerts?.reportWithinMs;
  if (within) return { kind: "schedule", everyMs: within, basis: "report_within", label: `reports ${cadenceLabel(within)}` };

  if (n8n?.state === "ok") {
    const ids = new Set(n8nWorkflowIds(agent));
    const gaps = n8n.workflows.filter((w) => ids.has(w.id) && w.active).flatMap((w) => (w.schedules ?? []).map((s) => {
      const g = cronGapMs(s.cron);
      return g == null ? null : g * Math.max(1, s.everyWeeks ?? 1);
    })).filter((g): g is number => g != null);
    // The most frequent schedule sets the expectation; an agent with an hourly and a weekly trigger runs hourly.
    if (gaps.length) {
      const every = Math.min(...gaps);
      return { kind: "schedule", everyMs: every, basis: "n8n schedule", label: cadenceLabel(every) };
    }
  }

  const sched = agent.registry?.execution?.schedule ?? "";
  const cron = CRON_IN_TEXT.exec(sched)?.[1];
  const cronGap = cron ? cronGapMs(cron.trim()) : null;
  if (cronGap) return { kind: "schedule", everyMs: cronGap, basis: "registry schedule", label: cadenceLabel(cronGap) };

  const text = `${agent.trigger ?? ""} ${sched}`;
  const words = fromWords(text);
  if (words) return { kind: "schedule", everyMs: words, basis: "trigger text", label: cadenceLabel(words) };

  const type = agent.registry?.execution?.triggerType;
  if (type === "event" || EVENT.test(text)) return { kind: "event", everyMs: null, basis: type === "event" ? "trigger type" : "trigger text", label: "runs when something happens" };
  if (type === "manual" || ON_DEMAND.test(text)) return { kind: "on-demand", everyMs: null, basis: type === "manual" ? "trigger type" : "trigger text", label: "runs on request" };
  if (type === "scheduled") return { kind: "schedule", everyMs: null, basis: "trigger type", label: "scheduled, interval not documented" };
  return { kind: "unknown", everyMs: null, basis: "none", label: "schedule not documented" };
}
