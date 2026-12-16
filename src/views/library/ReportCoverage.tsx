import { useEffect, useMemo, useState } from "react";
import { useAtlas } from "../../state";
import { AgentAvatar } from "../../components/AgentIdentity";
import { identityFor } from "../../registry/identity";
import { relative } from "../../lib/time";
import { formatDateTime } from "../../lib/timezone";
import { fetchOutputs } from "../../library/client";
import type { OutputSummary } from "../../library/model";
import { latestWorkReports, reportCoverage, reporterStatuses, type Freshness } from "../../library/reportStandard";
import { SKILL_OF } from "../../catalog/essentialRoles";
import { SELF_REPORTS } from "../../selfReports/selfReports";

const FRESH_LABEL: Record<Freshness, string> = { current: "On time", late: "Late", none: "No report yet" };
const MAX_PAGES = 6;

/** Every agent's work report in one list (docs/agent-work-report-standard.md): who reports, when, and whose work it covers. */
export function ReportCoverage({ onAgent }: { onAgent: (agent: string) => void }) {
  const { catalog } = useAtlas();
  const [outputs, setOutputs] = useState<OutputSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctl = new AbortController();
    (async () => {
      const all: OutputSummary[] = [];
      for (let page = 1; page <= MAX_PAGES; page++) {
        const res = await fetchOutputs({ q: "work-report", page }, ctl.signal);
        all.push(...res.outputs);
        if (page * res.pageSize >= res.total) break;
      }
      setOutputs(all);
    })().catch((e: unknown) => {
      if (!ctl.signal.aborted) setError(e instanceof Error ? e.message : String(e));
    });
    return () => ctl.abort();
  }, []);

  const coverage = useMemo(() => reportCoverage(catalog.agents, SELF_REPORTS.slots, SKILL_OF), [catalog.agents]);
  const rows = useMemo(() => (outputs ? reporterStatuses(coverage, SELF_REPORTS.slots, latestWorkReports(outputs), Date.now()) : []), [coverage, outputs]);
  const missing = coverage.filter((c) => c.kind === "missing");
  const counts = rows.reduce((n, r) => ({ ...n, [r.freshness]: (n[r.freshness] ?? 0) + 1 }), {} as Partial<Record<Freshness, number>>);

  return (
    <section className="ilib-reports" aria-label="Agent Intelligence Reports">
      <h3>Agent Intelligence Reports</h3>
      <p className="lib-sub">
        Every agent is covered by a daily Agent Intelligence Report from the Atlas Data Intelligence Center, built from its recorded runs and work: {Object.keys(SELF_REPORTS.slots).length} agents file their own, and {coverage.length - Object.keys(SELF_REPORTS.slots).length} automations and skills are included in their owner's report.
        {outputs && ` ${counts.current ?? 0} on time, ${counts.late ?? 0} late, ${counts.none ?? 0} with no report yet.`}
      </p>
      {missing.length > 0 && <p className="lib-banner warn">Not covered by any report: {missing.map((m) => m.id).join(", ")}. Give each a report time or an owner.</p>}
      {error && <p className="lib-sub">Couldn't read the Intelligence Reports: {error}</p>}
      {!outputs && !error && <p className="lib-sub">Reading Intelligence Reports…</p>}
      {outputs && (
        <ul className="ilib-report-list">
          {rows.map((r) => {
            const who = identityFor(r.agent, catalog.agents);
            return (
              <li key={r.agent}>
                <button type="button" className="ilib-report-row" onClick={() => onAgent(r.agent)} title={r.covers.length ? `Also covers: ${r.covers.join(", ")}` : undefined}>
                  <AgentAvatar identity={who} size={22} />
                  <span className="ilib-report-name">
                    <b>{who.name}</b>
                    <span className="lib-sub">Reports at {r.slot}{r.covers.length ? ` · covers ${r.covers.length} more` : ""}</span>
                  </span>
                  <span className="ilib-report-when">{r.lastReport ? <time dateTime={r.lastReport} title={formatDateTime(r.lastReport)}>{relative(r.lastReport)}</time> : "Never"}</span>
                  <span className={`lib-pill f-${r.freshness}`}>{FRESH_LABEL[r.freshness]}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
