import { useEffect, useMemo, useState } from "react";
import { Icon } from "../../components/Icon";
import { isTauri } from "../../lib/env";
import { formatDateTime } from "../../lib/timezone";
import { fetchOutput, fetchOutputs, fetchTextPreview, fileUrl, libraryAvailability, openLibrary, openOnMac } from "../../library/client";
import { safeFilename, type OutputDetail, type OutputVersion } from "../../library/model";
import { useAtlas } from "../../state";
import {
  barMax, countOf, firstName, parseWorkReport, readable, sameRun, WORK_REPORT_TASK, workReportFiles,
  REPORT_PRODUCER, REPORT_REPOSITORY,
  type Basis, type WorkReport as Report, type WorkReportAutonomy, type WorkReportIntelligence, type WorkReportDatabase, type WorkReportDay, type WorkReportDetail, type WorkReportMetric, type WorkReportOrg, type MetricStatus,
} from "../../selfReports/workReport";
import { AgentMemoryPanel, DbSource } from "../tasks/MemoryPanels";
import "../../styles/workReport.css";

// The agent's daily work report inside Atlas (Khaneil, 2026-12-04): the same report the Data Intelligence
// Center files in the Library as a PDF and an Excel workbook, drawn from its data file. Read-only; every
// number comes from the report, and anything it could not read says so.

type Loaded = { state: "loading" } | { state: "error"; message: string } | { state: "none"; message: string } | { state: "ready"; data: OutputDetail; pdf: OutputDetail | null; workbook: OutputDetail | null };

const PRIORITY_CLASS: Record<string, string> = { High: "high", Medium: "medium", Low: "low" };

export function WorkReport({ agentId, agentName }: { agentId: string; agentName: string }) {
  const [files, setFiles] = useState<Loaded>({ state: "loading" });
  const [version, setVersion] = useState<number | null>(null);
  const [report, setReport] = useState<{ version: number; report: Report } | { version: number; error: string } | null>(null);

  useEffect(() => {
    const available = libraryAvailability();
    if (!available.ok) return setFiles({ state: "none", message: `Intelligence Reports are kept in the ${REPORT_REPOSITORY}. ${available.message}` });
    const ac = new AbortController();
    setFiles({ state: "loading" });
    (async () => {
      const page = await fetchOutputs({ agent: agentId, q: WORK_REPORT_TASK }, ac.signal);
      const f = workReportFiles(page.outputs, agentId);
      if (!f.data) {
        const pdfOnly = f.pdf ? " Its PDF is in the Library; the next daily report adds the data this tab draws." : "";
        return setFiles({ state: "none", message: (page.storageConnected ? `No Intelligence Report for ${agentName} yet.` : "File storage isn't connected on the site, so no Intelligence Report can be read.") + pdfOnly });
      }
      const get = (o: typeof f.pdf) => (o ? fetchOutput(o.id, ac.signal).catch(() => null) : Promise.resolve(null));
      const [data, pdf, workbook] = await Promise.all([fetchOutput(f.data.id, ac.signal), get(f.pdf), get(f.workbook)]);
      setFiles({ state: "ready", data, pdf, workbook });
      setVersion(data.history.find(readable)?.version ?? null);
    })().catch((e) => {
      if (!ac.signal.aborted) setFiles({ state: "error", message: e instanceof Error ? e.message : String(e) });
    });
    return () => ac.abort();
  }, [agentId, agentName]);

  const dataId = files.state === "ready" ? files.data.id : null;
  useEffect(() => {
    if (!dataId || version == null) return;
    const ac = new AbortController();
    fetchTextPreview(dataId, version, ac.signal)
      .then(({ text, truncatedFrom }) => {
        if (truncatedFrom != null) throw new Error("This Intelligence Report is larger than Atlas previews. Open the PDF instead.");
        setReport({ version, report: parseWorkReport(text) });
      })
      .catch((e) => !ac.signal.aborted && setReport({ version, error: e instanceof Error ? e.message : String(e) }));
    return () => ac.abort();
  }, [dataId, version]);

  if (files.state === "loading") return <div className="wr muted small" aria-busy="true">Loading the Intelligence Report…</div>;
  if (files.state === "error") return <div className="wr"><p className="wr-note bad" role="alert">Couldn't load the Intelligence Report: {files.message}</p></div>;
  if (files.state === "none") return <div className="wr"><p className="muted small">{files.message}</p><LibraryButton agentId={agentId} /></div>;

  const versions = files.data.history.filter(readable);
  const current = versions.find((v) => v.version === version);
  const shown = report && report.version === version ? report : null;
  return (
    <div className="wr">
      <div className="wr-head">
        <div className="wr-grow">
          <strong>Intelligence Report</strong>{" "}
          {versions.length > 0 ? (
            <select className="wr-sel" value={version ?? ""} onChange={(e) => setVersion(Number(e.target.value))} aria-label="Report date">
              {versions.map((v, i) => <option key={v.version} value={v.version}>{formatDateTime(v.producedAt, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}{i === 0 ? " (latest)" : ""}</option>)}
            </select>
          ) : (
            <span className="muted small">The report's file wasn't stored</span>
          )}
          <div className="wr-small">From the {REPORT_PRODUCER} · filed in the {REPORT_REPOSITORY} · counts only, no AI · suggestions are never applied</div>
        </div>
        {current && <FileButton label="Open PDF" icon="external" detail={files.pdf} data={current} />}
        {current && <FileButton label="Excel" icon="download" detail={files.workbook} data={current} />}
        <LibraryButton agentId={agentId} />
      </div>
      {!current && <p className="wr-note bad">The report's data file wasn't stored, so there is nothing to draw. The Library shows why.</p>}
      {current && !shown && <div className="muted small" aria-busy="true">Loading…</div>}
      {shown && "error" in shown && <p className="wr-note bad" role="alert">{shown.error}</p>}
      {shown && "report" in shown && <ReportBody r={shown.report} />}
    </div>
  );
}

function LibraryButton({ agentId }: { agentId: string }) {
  const { view, setView } = useAtlas();
  return (
    <button type="button" className="wr-btn" onClick={() => { if (view !== "map") setView("map"); openLibrary({ agent: agentId }); }}>
      <Icon name="layers" size={13} /> All reports in Library
    </button>
  );
}

/** Opens the PDF or workbook written in the same run as the data shown; disabled when that run has none. */
function FileButton({ label, icon, detail, data }: { label: string; icon: "external" | "download"; detail: OutputDetail | null; data: OutputVersion }) {
  const v = sameRun(detail?.history, data);
  const [note, setNote] = useState<string | null>(null);
  if (!detail || !v) return <button type="button" className="wr-btn" disabled title="This run's file isn't in the Library">{label}</button>;
  if (isTauri()) {
    const open = () => { setNote(null); openOnMac(detail.id, v.version, safeFilename(v.title, v.mime)).catch((e) => setNote(e instanceof Error ? e.message : String(e))); };
    return <button type="button" className="wr-btn" onClick={open} title={note ?? `Open ${v.title}`}><Icon name={icon} size={13} /> {note ? "Couldn't open" : label}</button>;
  }
  const pdf = v.mime === "application/pdf";
  return (
    <a className="wr-btn" href={fileUrl(detail.id, v.version, pdf ? "inline" : "download")} {...(pdf ? { target: "_blank", rel: "noopener noreferrer" } : { download: "" })}>
      <Icon name={icon} size={13} /> {label}
    </a>
  );
}

function ReportBody({ r }: { r: Report }) {
  const d = r.detail;
  const name = firstName(r.agent);
  const runs = countOf(r.row, "runs_total");
  const failed = countOf(r.row, "failed");
  const memoryOk = r.memory === "Connected";
  const workflowsRead = d ? d.workflows.filter((w) => w.read).length : null;
  return (
    <>
      {r.note && <p className="wr-note">{r.note}</p>}
      {!memoryOk && r.memory && <p className="wr-note">Atlas records (memory service): {r.memory}</p>}
      {d && d.metrics.length > 0 && <ExecutiveCard d={d} name={name} />}
      {r.intelligence && <IntelligenceCard i={r.intelligence} />}
      {!(d && d.metrics.length > 0) && <div className="wr-tiles">
        <Tile value={runs} label={`Runs seen${r.row.window ? ` (${String(r.row.window).split(";")[0]})` : ""}`} missing={String(r.row.success_rate ?? "Not counted")} />
        <Tile value={failed} label="Failed" missing="Not counted" bad={!!failed} />
        <Tile value={/^\d+%$/.test(String(r.row.success_rate)) ? String(r.row.success_rate) : null} label="Succeeded" missing={String(r.row.success_rate || "Not counted")} />
        <Tile value={d ? `${workflowsRead} of ${d.workflows.length}` : null} label="Workflows read" missing="Not in this report" />
        <Tile value={r.recs.length} label="Suggestions" missing="" />
      </div>}
      {d && (
        <>
          {d.purpose && <p className="wr-purpose"><strong>{d.title}.</strong> {d.purpose}</p>}
          <div className="wr-grid">
            <div className="wr-card">
              <div className="wr-t">Runs per day · last {d.days.length} days</div>
              <DayChart days={d.days} readable={d.readable} state={d.state} last={String(r.row.last_run ?? "")} />
            </div>
            <div className="wr-card">
              <div className="wr-t">When it runs · by hour ({r.tz.split("/").pop()?.replace(/_/g, " ") || "local"})</div>
              <HourChart hours={d.hours} readable={d.readable} />
              {d.readable && <div className="wr-small">Started by: schedule {d.mix.scheduled} · events {d.mix.event} · by hand {d.mix.manual}{d.mix.other ? ` · other ${d.mix.other}` : ""} · median {r.row.median_duration || "Not documented"}, longest {r.row.longest_duration || "Not documented"}</div>}
            </div>
          </div>
          {d.org && <OrgCard org={d.org} agent={r.agent} name={name} />}
          <FlowCard d={d} agent={r.agent} name={name} />
          {d.workflows.length > 0 && (
            <div className="wr-card">
              <div className="wr-t">Each workflow</div>
              <div className="wr-scroll">
                <table>
                  <thead><tr><th>Workflow</th><th>Source</th><th>State</th><th>Runs</th><th>Failed</th><th>Last run</th></tr></thead>
                  <tbody>
                    {d.workflows.map((w, i) => (
                      <tr key={`${w.name}-${i}`}>
                        <td>{w.name}{w.owner && w.owner !== r.agent && <div className="wr-small">Owned by {w.owner}</div>}</td>
                        <td>{w.source}</td>
                        <td className={`wr-state ${stateClass(w.state)}`}>{w.state}</td>
                        <td>{w.read ? w.runs : "–"}</td>
                        <td>{w.read ? w.bad : "–"}</td>
                        <td>{w.read ? w.last || "None in the window" : "Not read"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {d.autonomy && <AutonomyCard a={d.autonomy} name={name} />}
          {d.database && <DatabaseCard db={d.database} />}
        </>
      )}
      <details className="wr-card wr-live">
        <summary className="wr-t">{name}'s memory and runs now · live from the Atlas database</summary>
        <AgentMemoryPanel agentId={r.agentId} />
      </details>
      <div className="wr-card">
        <div className="wr-t">To improve {name}'s workflow · suggestions, nothing applied</div>
        {r.recs.length === 0 && <p className="muted small">No suggestions in this report.</p>}
        {r.recs.map((x, i) => (
          <div className="wr-sug" key={`${x.rule}-${i}`}>
            <span className={`wr-pri ${PRIORITY_CLASS[x.priority] ?? "low"}`}>{x.priority}</span>
            <span>{x.text}{x.evidence && <span className="wr-small wr-block">{x.evidence}</span>}</span>
          </div>
        ))}
      </div>
      {r.sources.length > 0 && (
        <details className="wr-card wr-sources">
          <summary className="wr-t">Where the numbers come from</summary>
          <ul>
            {r.sources.map((s) => <li key={s.source}><strong>{s.source}</strong>: {s.availability}{s.coverage && s.coverage !== "None" ? ` · ${s.coverage}` : ""}</li>)}
          </ul>
          <p className="wr-small">Written {r.stamp} · {r.mode} · {r.scheduleState}</p>
        </details>
      )}
    </>
  );
}

const BASIS_CLASS: Record<Basis, string> = { verified: "good", reported: "warn", estimate: "warn", recommendation: "info", unavailable: "unknown" };
const BasisChip = ({ basis, label }: { basis: Basis; label: string }) => <span className={`wr-badge ${BASIS_CLASS[basis]}`}>{label}</span>;
const VERDICT_CLASS: Record<string, string> = { "Needs attention": "bad", "Delivering verified work": "good", "Operating; outcomes not yet proven": "warn" };

/**
 * The top of the Agent Intelligence Report (schema 3): the verdict, what is verified and what is not, the
 * goal it serves, open risks and the next actions. Every line carries its basis; nothing here is recomputed.
 */
function IntelligenceCard({ i }: { i: WorkReportIntelligence }) {
  const p = i.profile;
  const actions = i.actions.slice(0, 3);
  const kind = (k: string) => (k === "blocker" ? ["Blocker", "bad"] : k === "risk" ? ["Risk", "warn"] : ["Opportunity", "good"]);
  return (
    <div className="wr-card wr-exec wr-intel">
      <div className="wr-exec-top">
        <div>
          <div className="wr-t">Intelligence summary</div>
          <div className="wr-small">{[p.position, p.department, p.manager && `reports to ${p.manager}`, p.authorization].filter(Boolean).join(" · ")}</div>
        </div>
        {i.summary.verdict && <span className={`wr-verdict ${VERDICT_CLASS[i.summary.verdict] ?? "unknown"}`}>{i.summary.verdict}</span>}
      </div>
      <div className="wr-kpis wr-blocks">
        {i.summary.points.map((x, n) => (
          <div key={n} className={`wr-kpi${x.basis === "unavailable" ? " missing" : ""}`}>
            <BasisChip basis={x.basis} label={x.basisLabel} />
            <span className="wr-kpi-text">{x.text}</span>
            {x.evidence && <span className="wr-small">{x.evidence}</span>}
          </div>
        ))}
      </div>
      {(p.objectiveLabel || i.alignment.progress) && (
        <p className="wr-small"><strong>Serves:</strong> {p.objectiveLabel}{p.focus ? `. Focus: ${p.focus}.` : ""}{i.alignment.progress ? ` ${i.alignment.progress.text}` : ""}</p>
      )}
      {i.risks.length > 0 && (
        <>
          <div className="wr-t">Risks, blockers and opportunities</div>
          <div className="wr-kpis wr-blocks">
            {i.risks.map((x, n) => {
              const [label, tone] = kind(x.kind);
              return (
                <div key={n} className="wr-kpi">
                  <span className={`wr-badge ${tone}`}>{label} · {x.priority}</span>
                  <span className="wr-kpi-text">{x.text}</span>
                  {x.evidence && <span className="wr-small">{x.evidence}</span>}
                </div>
              );
            })}
          </div>
        </>
      )}
      {actions.length > 0 && (
        <>
          <div className="wr-t">Next actions · recommendations, nothing applied</div>
          <div className="wr-kpis wr-blocks">
            {actions.map((x) => (
              <div key={x.rank} className="wr-kpi">
                <span className="wr-kpi-label">Action {x.rank}</span>
                <span className={`wr-badge ${x.priority === "High" ? "bad" : x.priority === "Medium" ? "warn" : "unknown"}`}>{x.priority} priority</span>
                <span className="wr-kpi-text">{x.action}</span>
                <span className="wr-small">{x.status}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

const STATUS_CLASS: Record<MetricStatus, string> = {
  available: "good", partial: "warn", stale: "warn", unauthorized: "bad", unavailable: "bad", "not-recorded": "unknown", "not-documented": "unknown", "not-applicable": "unknown",
};
const KPI_CLASS: Record<string, string> = { Met: "good", "Not met": "bad" };

/** A figure in its unit; null when it could not be counted (the card then shows why). */
function figure(m: WorkReportMetric): string | null {
  if (m.value == null) return null;
  if (m.unit === "%") return `${m.value}%`;
  if (m.unit === "USD") return `$${m.value.toFixed(2)}`;
  return String(m.value);
}

/** Page one of the report: how complete it is, the executive figures, the briefing and where each comes from. */
function ExecutiveCard({ d, name }: { d: WorkReportDetail; name: string }) {
  const c = d.completeness;
  return (
    <div className="wr-card wr-exec">
      <div className="wr-exec-top">
        <div className="wr-t">Executive overview</div>
        {c && (
          <div className="wr-complete" title={c.method}>
            <span className="wr-small">Data completeness</span>
            <span className="wr-meter" role="img" aria-label={c.pct == null ? c.label : `${c.pct}% complete`}><span style={{ width: `${c.pct ?? 0}%` }} /></span>
            <strong>{c.pct == null ? "–" : `${c.pct}%`}</strong>
            <span className="wr-small">{c.label}</span>
          </div>
        )}
      </div>
      <div className="wr-kpis">
        {d.metrics.map((m) => {
          const v = figure(m);
          return (
            <div key={m.id} className={`wr-kpi${v == null ? " missing" : ""}`} title={`${m.method}${m.note ? `. ${m.note}` : ""}`}>
              <span className="wr-kpi-label">{m.label}</span>
              <b>{v ?? "–"}</b>
              <span className={`wr-badge ${STATUS_CLASS[m.status]}`}>{m.statusLabel}</span>
              <span className="wr-small">{m.window && m.window !== "None" ? `${m.window} · ` : ""}{m.source}</span>
            </div>
          );
        })}
      </div>
      {d.briefing.length > 0 && (
        <div className="wr-brief">
          <div className="wr-t">Briefing · built from the figures above, no AI</div>
          <ul>{d.briefing.map((b, i) => <li key={i}>{b}</li>)}</ul>
        </div>
      )}
      {d.health.length > 0 && (
        <div className="wr-scroll">
          <table className="wr-health">
            <thead><tr><th>Source</th><th>Status</th><th>Window</th><th>What was read</th><th>Evidence</th></tr></thead>
            <tbody>
              {d.health.map((h) => (
                <tr key={h.source}>
                  <td>{h.source}</td>
                  <td className={`wr-state ${STATUS_CLASS[h.status]}`}>{h.label}</td>
                  <td className="wr-small">{h.window}</td>
                  <td className="wr-small">{h.diagnostic}</td>
                  <td className="wr-small">{h.evidence.slice(0, 4).map((e, i) => <span key={e.url}>{i > 0 && " · "}<a href={e.url} target="_blank" rel="noreferrer">{e.label}</a></span>)}{h.evidence.length > 4 && ` +${h.evidence.length - 4}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {d.evaluation && (
        <div className="wr-eval">
          <div className="wr-t">{name}'s KPIs · from the catalog, judged only on evidence</div>
          {d.evaluation.kpis.length > 0 && (
            <div className="wr-scroll">
              <table>
                <thead><tr><th>KPI</th><th>Target</th><th>Status</th><th>Evidence</th></tr></thead>
                <tbody>
                  {d.evaluation.kpis.map((k) => (
                    <tr key={k.name}>
                      <td>{k.name}<div className="wr-small">{k.kind}</div></td>
                      <td className="wr-small">{k.target}</td>
                      <td className={`wr-state ${KPI_CLASS[k.state] ?? "unknown"}`}>{k.state}</td>
                      <td className="wr-small">{k.evidence}{k.why && <span className="wr-block">{k.why}</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="wr-verdict">{d.evaluation.score != null ? `Score ${d.evaluation.score}%` : "No overall score"} · {d.evaluation.verdict}</p>
          <p className="wr-small">{d.evaluation.method}</p>
        </div>
      )}
      {d.reportId && <p className="wr-small wr-rid">Report {d.reportId}</p>}
    </div>
  );
}

const CHECK_CLASS: Record<string, string> = { Met: "good", "Not met": "bad", Unknown: "unknown" };

function AutonomyCard({ a, name }: { a: WorkReportAutonomy; name: string }) {
  return (
    <div className="wr-card">
      <div className="wr-t">Autonomy · how much {name} may do alone</div>
      <div className="wr-levels" role="img" aria-label={a.level == null ? "Autonomy level not documented" : `Level ${a.level} of 4: ${a.label}`}>
        {[0, 1, 2, 3, 4].map((l) => (
          <span key={l} className={`wr-level${l === a.level ? " me" : a.level != null && l < a.level ? " past" : l === a.next ? " next" : ""}`}>{l}</span>
        ))}
        <span className="wr-level-label">
          <strong>{a.level == null ? "Not documented" : `Level ${a.level} · ${a.label}`}</strong>
          {a.next != null && <span className="wr-small"> · next: {a.next} · {a.nextLabel}</span>}
        </span>
      </div>
      {a.note && <p className="wr-small wr-block">{a.note}</p>}
      <dl className="wr-links">
        <dt>Risk</dt><dd>{a.risk || "Not documented"}</dd>
        <dt>Stop it</dt><dd>{a.killSwitch || "Not documented"}</dd>
        <dt>Limits</dt><dd>{a.caps || "Not documented"}</dd>
      </dl>
      {a.next != null && a.checks.length > 0 && (
        <div className="wr-scroll">
          <table>
            <thead><tr><th>Before level {a.next}</th><th>Status</th><th>Evidence</th></tr></thead>
            <tbody>
              {a.checks.map((c) => (
                <tr key={c.id || c.label}><td>{c.label}</td><td className={`wr-state ${CHECK_CLASS[c.state]}`}>{c.state}</td><td className="wr-small">{c.evidence}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="wr-verdict">{a.verdict}</p>
      <p className="wr-small">Atlas never raises a level by itself. These checks are evidence for Khaneil's decision.</p>
    </div>
  );
}

const money = (n: number) => `$${n.toFixed(2)}`;
const tokens = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

function DatabaseCard({ db }: { db: WorkReportDatabase }) {
  if (!db.connected)
    return (
      <div className="wr-card">
        <div className="wr-t">Atlas database and agent memory · in this report</div>
        <p className="muted small">{db.note}. Runs, cost and memory recorded in Atlas are unknown in this report, not zero. The live view below reads the database directly.</p>
        <DbSource />
      </div>
    );
  return (
    <div className="wr-card">
      <div className="wr-t">Atlas database and agent memory · last {db.windowDays} days, in this report</div>
      <div className="wr-tiles">
        <Tile value={db.runs} label="Runs recorded" missing="" bad={!!db.failed} />
        <Tile value={db.memoryItems} label="Memories" missing="" />
        <Tile value={db.memoryVerified} label="Verified" missing="" />
        <Tile value={db.memoryToCheck} label="To check" missing="" />
        <Tile value={db.memoryProcedures} label="Trusted procedures" missing="" />
      </div>
      <div className="wr-small wr-block">
        {db.failed} failed · {tokens(db.inputTokens + db.outputTokens)} tokens · {money(db.costUsd)} · {db.memoryLessons} lessons · reviews {db.feedback ? `${db.feedbackPassed} of ${db.feedback} passed` : "none recorded"}
        {db.memoryUpdatedAt && ` · memory updated ${formatDateTime(db.memoryUpdatedAt)}`}
      </div>
      {db.entries.length > 1 && (
        <div className="wr-scroll">
          <table>
            <thead><tr><th>Recorded for</th><th>Runs</th><th>Failed</th><th>Cost</th><th>Memories</th><th>To check</th></tr></thead>
            <tbody>
              {db.entries.map((e) => (
                <tr key={e.id}><td>{e.name}</td><td>{e.runs}</td><td>{e.failed}</td><td>{money(e.costUsd)}</td><td>{e.memoryItems}</td><td>{e.memoryToCheck}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!db.entries.length && <p className="muted small">The database holds no runs, memory or reviews for this agent or the automations it owns.</p>}
      <DbSource />
    </div>
  );
}

const stateClass = (s: string) => (/^(Published|Active)$/.test(s) ? "good" : /^Not connected|failed/i.test(s) ? "bad" : /^Draft/.test(s) ? "warn" : "unknown");

function Tile({ value, label, missing, bad }: { value: number | string | null; label: string; missing: string; bad?: boolean }) {
  return (
    <div className={`wr-tile${bad ? " bad" : ""}`}>
      {value == null ? <b className="wr-missing" title={missing}>–</b> : <b>{value}</b>}
      <span>{label}</span>
      {value == null && missing && <span className="wr-small">{missing}</span>}
    </div>
  );
}

const W = 300, H = 96, BASE = 78;

function ChartEmpty({ lines }: { lines: string[] }) {
  return <>{lines.map((t, i) => <text key={i} x={W / 2} y={42 + i * 14} textAnchor="middle" className="wr-svg-note">{t}</text>)}</>;
}

function DayChart({ days, readable: ok, state, last }: { days: WorkReportDay[]; readable: boolean; state: string; last: string }) {
  const max = barMax(days.map((d) => d.ok + d.bad + d.other));
  const bw = W / Math.max(days.length, 1);
  const ticks = days.length ? [0, Math.floor((days.length - 1) / 2), days.length - 1] : [];
  const label = ok ? `${days.reduce((s, d) => s + d.ok + d.bad + d.other, 0)} runs in the last ${days.length} days` : "No run data";
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label={label} className="wr-svg">
      <line x1={0} y1={BASE} x2={W} y2={BASE} className="wr-axis" />
      {!ok && <ChartEmpty lines={[state === "no-workflow" ? "No data: no workflow linked" : "Not connected: runs unknown"]} />}
      {ok && max === 0 && <ChartEmpty lines={[`No runs in the last ${days.length} days`, last ? `Last run ${last}` : ""].filter(Boolean)} />}
      {ok && max > 0 && days.map((d, i) => {
        const x = i * bw + bw * 0.18, w = bw * 0.64, scale = (BASE - 12) / max;
        let y = BASE;
        return (
          <g key={i}>
            {(["ok", "bad", "other"] as const).map((k) => {
              const h = d[k] * scale;
              if (!h) return null;
              y -= h;
              return <rect key={k} x={x} y={y} width={w} height={h} rx={1.5} className={`wr-bar ${k}`}><title>{`${d.label}: ${d[k]} ${k === "ok" ? "succeeded" : k === "bad" ? "failed" : "other"}`}</title></rect>;
            })}
          </g>
        );
      })}
      {ticks.map((i) => <text key={i} x={Math.min(Math.max(i * bw + bw / 2, 14), W - 14)} y={92} textAnchor="middle" className="wr-svg-tick">{days[i].label}</text>)}
    </svg>
  );
}

function HourChart({ hours, readable: ok }: { hours: number[]; readable: boolean }) {
  const max = barMax(hours);
  const bw = W / 24;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label={ok ? "Runs by hour of day" : "No run data"} className="wr-svg">
      <line x1={0} y1={BASE} x2={W} y2={BASE} className="wr-axis" />
      {!ok && <ChartEmpty lines={["Runs unknown"]} />}
      {ok && max === 0 && <ChartEmpty lines={["No runs in the window"]} />}
      {ok && max > 0 && hours.map((n, h) => n > 0 && (
        <g key={h}>
          <rect x={h * bw + 2} y={BASE - (n / max) * (BASE - 16)} width={bw - 4} height={(n / max) * (BASE - 16)} rx={1.5} className="wr-bar ok"><title>{`${h % 12 || 12} ${h < 12 ? "AM" : "PM"}: ${n}`}</title></rect>
          <text x={h * bw + bw / 2} y={BASE - (n / max) * (BASE - 16) - 3} textAnchor="middle" className="wr-svg-tick">{n}</text>
        </g>
      ))}
      {[0, 6, 12, 18].map((h) => <text key={h} x={h * bw + 1} y={92} className="wr-svg-tick">{`${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`}</text>)}
    </svg>
  );
}

/** "Entry · owner", without repeating an agent that owns itself. */
const who = (x: { name: string; owner: string; crossTeam: boolean }) => [x.name, x.owner && x.owner !== x.name ? x.owner : "", x.crossTeam ? "other team" : ""].filter(Boolean).join(" · ");

function OrgCard({ org, agent, name }: { org: WorkReportOrg; agent: string; name: string }) {
  const chain = [
    "Khaneil",
    ...(org.commandTeam && org.commandTeam !== org.team ? [`${org.commandTeam}${org.commandLead ? ` · ${org.commandLead}` : ""}`] : []),
    `${org.team}${org.lead && !org.isLead ? ` · lead ${org.lead}` : org.isLead ? " · team lead" : ""}`,
  ];
  return (
    <div className="wr-card">
      <div className="wr-t">Where {name} sits in Atlas</div>
      <div className="wr-org">
        {chain.map((c, i) => <span key={i} className="wr-chain"><span className="wr-node">{c}</span><span className="wr-arrow" aria-hidden="true">→</span></span>)}
        <span className="wr-node me">{agent}</span>
      </div>
      {org.teamPurpose && <p className="wr-small">{org.teamPurpose}</p>}
      <dl className="wr-links">
        <dt>Teammates</dt><dd>{org.members.length ? org.members.map((m) => <span key={m} className="wr-chip">{m}</span>) : <span className="muted">None listed</span>}</dd>
        {org.skills.length > 0 && <><dt>Its skills</dt><dd>{org.skills.map((m) => <span key={m} className="wr-chip">{m}</span>)}<span className="wr-small wr-block">Run inside its own runs</span></dd></>}
        <dt>Depends on</dt>
        <dd>
          {org.dependsOn.length === 0 && <span className="muted">No other catalog entry</span>}
          {org.dependsOn.map((x) => <span key={x.id} className={`wr-chip${x.failing ? " bad" : ""}`} title={x.health}>{who(x)}</span>)}
          {org.needs.length > 0 && <span className="wr-small wr-block">Also needs: {org.needs.join(", ")}</span>}
        </dd>
        <dt>Relied on by</dt>
        <dd>{org.dependents.length ? org.dependents.map((x) => <span key={x.id} className="wr-chip">{who(x)}</span>) : <span className="muted">No other catalog entry</span>}</dd>
      </dl>
    </div>
  );
}

function FlowCard({ d, agent, name }: { d: WorkReportDetail; agent: string; name: string }) {
  const shown = useMemo(() => d.workflows.slice(0, 7), [d.workflows]);
  return (
    <div className="wr-card">
      <div className="wr-t">How {name}'s work flows</div>
      <div className="wr-flow">
        <div className="wr-box"><b>Inputs</b><div className="wr-small">{d.inputs.length ? d.inputs.join(" · ") : "Not documented"}</div></div>
        <div className="wr-arrow" aria-hidden="true">→</div>
        <div className="wr-box me"><b>{agent}</b><div className="wr-small">Trigger: {d.trigger || "Not documented"}</div></div>
        <div className="wr-arrow" aria-hidden="true">→</div>
        <div>
          {shown.length === 0 && <div className="wr-wf off"><b>No workflow linked</b></div>}
          {shown.map((w, i) => <div key={i} className={`wr-wf ${stateClass(w.state)}`}><b>{w.name}</b> <span className="wr-small">{w.source} · {w.state}</span></div>)}
          {d.workflows.length > shown.length && <div className="wr-small">and {d.workflows.length - shown.length} more</div>}
        </div>
        <div className="wr-arrow" aria-hidden="true">→</div>
        <div className="wr-box"><b>Outputs</b><div className="wr-small">{d.outputs.length ? d.outputs.join(" · ") : "Not documented"}</div></div>
      </div>
    </div>
  );
}
