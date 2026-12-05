// The agent work report standard (docs/agent-work-report-standard.md, Khaneil 2026-12-05: "all agents
// have reports in the library based on their work").
//
// 1. Coverage: every catalog agent that is not retired is covered by a work report in the Library.
//    A named agent with a report time (catalog/workspace/self-reports.yaml) files its own; an automation
//    is reported inside its owner's report (`owned_by`); a skill inside its anchor agent's report
//    (src/catalog/essentialRoles.ts). An agent that is none of these breaks the standard, and the
//    catalog test fails until it gets a report time or an owner.
// 2. Content: the report is built from the agent's recorded work only (n8n executions, GitHub runs,
//    the catalog, Atlas records): the Agent Self-Reports workflow writes a PDF and an Excel workbook
//    per agent, keys `<agent>:work-report-pdf` and `<agent>:work-report-xlsx`. No AI, no estimates.
// 3. Freshness: one report a day. A report is late once the last one is more than a day and a grace
//    hour old; an agent that never filed one shows "No report yet". Nothing here is inferred from
//    animation or routines.

export type CoverageKind = "own" | "owner" | "skill" | "missing";

export interface CoverageAgent {
  id: string;
  name?: string;
  status: string;
  ownedBy?: string;
}

export interface Coverage {
  id: string;
  kind: CoverageKind;
  /** The agent whose work report covers this one (itself when it files its own). */
  reporter: string | null;
}

export const WORK_REPORT_KEY = /^([a-z0-9][a-z0-9-]*):work-report-(pdf|xlsx|json)$/;
/** One report a day, plus an hour's grace for a slow run. */
export const REPORT_GRACE_MS = 25 * 60 * 60 * 1000;

/** The agent a work report belongs to, from its output key; null for any other output. */
export function workReportAgent(outputKey: string | null | undefined): string | null {
  const m = outputKey ? WORK_REPORT_KEY.exec(outputKey) : null;
  return m ? m[1] : null;
}

/**
 * Which report covers each live agent. Ownership is followed up the chain (an automation owned by an
 * automation owned by a reporting agent is covered), with a guard against loops.
 */
export function reportCoverage(agents: readonly CoverageAgent[], slots: Readonly<Record<string, string>>, skillOf: ReadonlyMap<string, string>): Coverage[] {
  const byId = new Map(agents.map((a) => [a.id, a]));
  const reporterOf = (id: string, seen = new Set<string>()): string | null => {
    if (seen.has(id)) return null;
    seen.add(id);
    if (slots[id]) return id;
    const skill = skillOf.get(id);
    if (skill && skill !== id) return reporterOf(skill, seen);
    const owner = byId.get(id)?.ownedBy;
    return owner ? reporterOf(owner, seen) : null;
  };
  return agents
    .filter((a) => a.status !== "retired")
    .map((a) => {
      const reporter = reporterOf(a.id);
      const kind: CoverageKind = !reporter ? "missing" : reporter === a.id ? "own" : skillOf.get(a.id) ? "skill" : "owner";
      return { id: a.id, kind, reporter };
    });
}

export type Freshness = "current" | "late" | "none";

export interface ReporterStatus {
  agent: string;
  /** Daily report time from the schedule, "HH:MM" New York time. */
  slot: string;
  /** When the newest work report was produced, if any. */
  lastReport: string | null;
  freshness: Freshness;
  /** Live agents whose work this report also covers. */
  covers: string[];
}

export function freshnessOf(lastReport: string | null, now: number): Freshness {
  if (!lastReport) return "none";
  const t = Date.parse(lastReport);
  return Number.isFinite(t) && now - t <= REPORT_GRACE_MS ? "current" : "late";
}

/** One row per reporting agent: its last report from the Library and how fresh it is. Late ones first. */
export function reporterStatuses(coverage: readonly Coverage[], slots: Readonly<Record<string, string>>, latest: ReadonlyMap<string, string>, now: number): ReporterStatus[] {
  const order: Record<Freshness, number> = { none: 0, late: 1, current: 2 };
  return Object.entries(slots)
    .map(([agent, slot]) => {
      const lastReport = latest.get(agent) ?? null;
      return { agent, slot, lastReport, freshness: freshnessOf(lastReport, now), covers: coverage.filter((c) => c.reporter === agent && c.id !== agent).map((c) => c.id) };
    })
    .sort((a, b) => order[a.freshness] - order[b.freshness] || a.slot.localeCompare(b.slot));
}

/** Newest produced time per agent across work report outputs. */
export function latestWorkReports(outputs: readonly { outputKey: string; latest: { producedAt: string } }[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const o of outputs) {
    const agent = workReportAgent(o.outputKey);
    if (!agent) continue;
    const prev = out.get(agent);
    if (!prev || Date.parse(o.latest.producedAt) > Date.parse(prev)) out.set(agent, o.latest.producedAt);
  }
  return out;
}
