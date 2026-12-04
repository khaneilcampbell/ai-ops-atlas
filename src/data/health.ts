// Data health baseline: what the Atlas database holds, how fresh it is, and how much of the agent
// roster has recorded runs. Shapes shared by the server (server/data/health.ts) and the page, plus
// the coverage rule, which needs the catalog and so runs on the page. Counts only: no run summaries,
// errors, inputs or memory content travel in this answer.
//
// Never fills a gap with a guess: a run without a recorded cost or token count is counted as
// "unknown", not as zero, and an agent with no recorded run is "no recorded runs", not "idle".

import { formatDay } from "../lib/timezone";

/** One table's size and last write. `rows` and `lastWriteAt` are null when the table isn't there yet. */
export interface TableHealth {
  table: string;
  present: boolean;
  rows: number | null;
  lastWriteAt: string | null;
}

/** Runs one agent id recorded in the window. Cost and tokens count only runs that reported them. */
export interface AgentRunCoverage {
  /** Catalog id the run belongs to (an agent key's runs count for the catalog entry its policy names). */
  catalogId: string;
  runs: number;
  succeeded: number;
  failed: number;
  /** queued or running now */
  live: number;
  timedOut: number;
  firstRunAt: string | null;
  lastRunAt: string | null;
  /** Runs that reported a cost; the rest are unknown, never zero. */
  costReportedRuns: number;
  costUsd: number | null;
  /** Runs that reported input or output tokens. */
  tokensReportedRuns: number;
  /** Runs with an external execution id (n8n execution, GitHub run), so they can be reconciled. */
  externalIdRuns: number;
}

/** Memory by lifecycle stage. Stages follow the memory rules in docs/agent-memory.md. */
export interface MemoryLifecycle {
  /** Captured, waiting for Khaneil's review (unverified, live). */
  pendingReview: number;
  /** Held: instruction-like text, never handed to an agent until verified. */
  held: number;
  verified: number;
  disputed: number;
  superseded: number;
  /** Retired or expired. */
  archived: number;
  /** Verified procedures: the only memory handed to agents as a trusted method. */
  trustedProcedures: number;
  /** Lessons (any state). */
  lessons: number;
}

/** From when one source's runs have been mirrored into Atlas (migration 0008). Earlier runs are not recorded. */
export interface SourceCoverage {
  source: string;
  coveredFrom: string;
  lastRunAt: string;
  lastSyncedAt: string;
  runsSeen: number;
  /** Workflows from this source with mirrored runs. */
  workflows: number;
}

export interface DataHealth {
  checkedAt: string;
  /** Round trip of one trivial query through the same connection, in milliseconds. */
  latencyMs: number;
  postgresVersion: string;
  schema: { applied: number[]; expected: number; missing: number[]; ahead: number[] };
  tables: TableHealth[];
  runs: {
    windowHours: number;
    total: number;
    succeeded: number;
    failed: number;
    live: number;
    timedOut: number;
    agents: AgentRunCoverage[];
    /** All-time first and last recorded run, so coverage gaps before the window show. */
    firstEverAt: string | null;
    lastEverAt: string | null;
  };
  /** null until migration 0003 (agent memory) is applied. */
  memory: MemoryLifecycle | null;
  /** pgvector: available on the server, and installed in the database or not. */
  vector: { available: string | null; installed: string | null };
  /** Mirrored run history per source; null until migration 0008 (run provenance) is applied. */
  sources: SourceCoverage[] | null;
}

/** The sources the run recorder mirrors (server/data/runRecorder.ts RUN_SOURCES), in plain words. */
export const SOURCE_LABELS: Record<string, string> = { n8n: "n8n", github: "GitHub Actions", "on-demand": "Run button" };

export type CoverageState = "recorded" | "no-recorded-runs";

export interface CoverageRow {
  catalogId: string;
  state: CoverageState;
  runs: number;
  lastRunAt: string | null;
}

export interface Coverage {
  /** Catalog agents with at least one recorded run in the window. */
  covered: number;
  total: number;
  /** 0..1, or null when the catalog is empty. */
  ratio: number | null;
  rows: CoverageRow[];
  /** Agent ids with runs that match no catalog agent: identity mapping to fix, not to hide. */
  unmapped: string[];
}

/**
 * Which catalog agents have recorded runs. Agents with none are listed as "no recorded runs":
 * that means Atlas has no evidence, not that the agent did nothing.
 */
export function coverageOf(catalogIds: readonly string[], agents: readonly AgentRunCoverage[]): Coverage {
  const byId = new Map(agents.map((a) => [a.catalogId, a]));
  const known = new Set(catalogIds);
  const rows: CoverageRow[] = [...known]
    .map((id): CoverageRow => {
      const a = byId.get(id);
      return a && a.runs > 0 ? { catalogId: id, state: "recorded", runs: a.runs, lastRunAt: a.lastRunAt } : { catalogId: id, state: "no-recorded-runs", runs: 0, lastRunAt: null };
    })
    .sort((x, y) => (x.state === y.state ? x.catalogId.localeCompare(y.catalogId) : x.state === "recorded" ? -1 : 1));
  const covered = rows.filter((r) => r.state === "recorded").length;
  return {
    covered,
    total: rows.length,
    ratio: rows.length ? covered / rows.length : null,
    rows,
    unmapped: agents.filter((a) => a.runs > 0 && !known.has(a.catalogId)).map((a) => a.catalogId).sort(),
  };
}

/** How old a last write is, in whole hours, or null when there's none. */
export function hoursSince(iso: string | null, now: Date): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : Math.max(0, Math.floor((now.getTime() - t) / 3_600_000));
}

export interface HealthFinding {
  tone: "good" | "warn" | "bad";
  text: string;
}

/** Tables older than this with rows count as stale in the freshness list. */
export const STALE_HOURS = 72;

/**
 * Plain-words findings, worst first. Each one is read straight off the health answer and the
 * coverage, so nothing here is a guess.
 */
export function healthFindings(h: DataHealth, c: Coverage): HealthFinding[] {
  const out: HealthFinding[] = [];
  if (h.schema.missing.length) out.push({ tone: "bad", text: `Migration${h.schema.missing.length === 1 ? "" : "s"} ${h.schema.missing.join(", ")} not applied yet.` });
  if (h.schema.ahead.length) out.push({ tone: "warn", text: `The database has migration${h.schema.ahead.length === 1 ? "" : "s"} ${h.schema.ahead.join(", ")}, newer than this build knows.` });
  if (c.total) out.push({ tone: c.covered === c.total ? "good" : c.covered ? "warn" : "bad", text: `${c.covered} of ${c.total} catalog agents have recorded runs in the last ${windowLabel(h.runs.windowHours)}. The rest have no evidence in Atlas yet.` });
  if (c.unmapped.length) out.push({ tone: "warn", text: `Runs recorded under ${c.unmapped.length === 1 ? "an id" : "ids"} no catalog agent has: ${c.unmapped.join(", ")}.` });
  const runs = h.runs.total;
  if (runs) {
    const cost = h.runs.agents.reduce((n, a) => n + a.costReportedRuns, 0);
    const tokens = h.runs.agents.reduce((n, a) => n + a.tokensReportedRuns, 0);
    if (cost < runs) out.push({ tone: "warn", text: `${cost} of ${runs} runs reported a cost; the rest are unknown, not free.` });
    if (tokens < runs) out.push({ tone: "warn", text: `${tokens} of ${runs} runs reported token use.` });
    if (h.runs.failed) out.push({ tone: "bad", text: `${h.runs.failed} of ${runs} runs failed.` });
    if (h.runs.timedOut) out.push({ tone: "bad", text: `${h.runs.timedOut} run${h.runs.timedOut === 1 ? "" : "s"} stopped reporting.` });
  }
  if (h.sources) {
    const mirrored = h.sources.filter((s) => s.source !== "on-demand");
    if (!mirrored.length) out.push({ tone: "warn", text: "No n8n or GitHub run history has been mirrored yet, so those runs are not in Atlas." });
    for (const s of mirrored) out.push({ tone: "warn", text: `${SOURCE_LABELS[s.source] ?? s.source} runs are in Atlas from ${formatDay(s.coveredFrom)}; anything earlier is not recorded.` });
  }
  if (h.memory && h.memory.pendingReview + h.memory.held > 0) out.push({ tone: "warn", text: `${h.memory.pendingReview + h.memory.held} memory item${h.memory.pendingReview + h.memory.held === 1 ? "" : "s"} waiting for your review; agents can't treat ${h.memory.pendingReview + h.memory.held === 1 ? "it" : "them"} as verified.` });
  const rank = { bad: 0, warn: 1, good: 2 } as const;
  return out.sort((a, b) => rank[a.tone] - rank[b.tone]);
}

export function windowLabel(hours: number): string {
  return hours % 24 === 0 ? `${hours / 24} day${hours === 24 ? "" : "s"}` : `${hours} hour${hours === 1 ? "" : "s"}`;
}
