import { useMemo, useState } from "react";
import { useDataHealth, type DataHealthState } from "../../data/client";
import { coverageOf, healthFindings, hoursSince, SOURCE_LABELS, STALE_HOURS, windowLabel, type DataHealth } from "../../data/health";
import { relative } from "../../lib/time";
import { formatDateTime, formatDay } from "../../lib/timezone";
import { useAtlas } from "../../state";

// Data Operations, inside the Task Center's Atlas database card: the data health baseline from
// GET /api/data/health (docs/data-intelligence/plan.md). Closed until opened, so the Task Center
// costs no extra request. Counts only, read from the database; nothing here is simulated.

export function DataHealthSection() {
  const [open, setOpen] = useState(false);
  const { data, refresh } = useDataHealth(open);
  const { catalog } = useAtlas();
  const agents = useMemo(() => catalog.agents.map((a) => ({ id: a.id, name: a.name })), [catalog]);
  return <DataHealthView open={open} onToggle={setOpen} data={data} refresh={refresh} agents={agents} />;
}

/** Split out so the visual checks can show each state without a server. */
export function DataHealthView({ open, onToggle, data, refresh, agents }: { open: boolean; onToggle: (open: boolean) => void; data: DataHealthState; refresh: () => void; agents: { id: string; name: string }[] }) {
  return (
    <details className="db-health" open={open} onToggle={(e) => onToggle((e.currentTarget as HTMLDetailsElement).open)}>
      <summary>
        <span className="section-title">Data health</span>
        <span className="muted small">Database speed, migrations, freshness, which agents have recorded runs, and memory waiting for review</span>
      </summary>
      {open && <Body data={data} refresh={refresh} agents={agents} />}
    </details>
  );
}

function Body({ data, refresh, agents }: { data: DataHealthState; refresh: () => void; agents: { id: string; name: string }[] }) {
  if (data.state === "loading") return <p className="muted small db-pad">Checking the database…</p>;
  if (data.state === "off") return <p className="muted small db-pad">{data.message}</p>;
  if (data.state === "error")
    return (
      <p className="task-error small db-pad" role="alert">
        {data.message}
      </p>
    );
  return <Ready h={data.value} refresh={refresh} agents={agents} />;
}

function Ready({ h, refresh, agents }: { h: DataHealth; refresh: () => void; agents: { id: string; name: string }[] }) {
  const [showAll, setShowAll] = useState(false);
  const names = new Map(agents.map((a) => [a.id, a.name]));
  const coverage = coverageOf(
    agents.map((a) => a.id),
    h.runs.agents,
  );
  const findings = healthFindings(h, coverage);
  const now = new Date(h.checkedAt);
  const present = h.tables.filter((t) => t.present);
  const recorded = coverage.rows.filter((r) => r.state === "recorded");
  const m = h.memory;
  return (
    <div className="db-health-body">
      <div className="db-counts">
        <span>
          <b>{h.latencyMs} ms</b> query round trip
        </span>
        <span className={h.schema.missing.length ? "bad" : ""}>
          <b>
            v{Math.max(0, ...h.schema.applied)} of v{h.schema.expected}
          </b>{" "}
          schema
        </span>
        <span className={coverage.covered < coverage.total ? "warn" : ""}>
          <b>
            {coverage.covered} of {coverage.total}
          </b>{" "}
          agents with runs ({windowLabel(h.runs.windowHours)})
        </span>
        <span>
          <b>{h.runs.total}</b> runs, <b>{h.runs.failed}</b> failed
        </span>
        {m && (
          <span className={m.pendingReview + m.held ? "warn" : ""}>
            <b>{m.verified}</b> verified memories, <b>{m.pendingReview + m.held}</b> to review
          </span>
        )}
        <button className="text-btn small" onClick={refresh}>
          Check again
        </button>
      </div>
      {findings.length > 0 && (
        <ul className="db-findings">
          {findings.map((f) => (
            <li key={f.text} className={f.tone}>
              {f.text}
            </li>
          ))}
        </ul>
      )}
      <div className="db-grid">
        <div>
          <div className="section-title">Agents with recorded runs</div>
          {recorded.length ? (
            <ul className="list db-list">
              {recorded.map((r) => {
                const a = h.runs.agents.find((x) => x.catalogId === r.catalogId)!;
                return (
                  <li key={r.catalogId} className="list-row">
                    <span className="grow">
                      <span className="title">{names.get(r.catalogId) ?? r.catalogId}</span>
                      <div className="meta" title={a.lastRunAt ? formatDateTime(a.lastRunAt) : undefined}>
                        {a.runs} runs · {a.succeeded} succeeded · {a.failed} failed{a.lastRunAt ? ` · last ${relative(a.lastRunAt)}` : ""}
                      </div>
                      <div className="meta">
                        Cost {a.costUsd == null ? "not reported" : `$${a.costUsd.toFixed(4)} (${a.costReportedRuns} of ${a.runs} runs)`} · tokens on {a.tokensReportedRuns} of {a.runs} · {a.externalIdRuns} linked to a source run
                      </div>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="muted small">No agent has recorded a run in this window.</p>
          )}
          <button className="text-btn small db-more" onClick={() => setShowAll((v) => !v)}>
            {showAll ? "Hide" : "Show"} the {coverage.total - coverage.covered} agents with no recorded runs
          </button>
          {showAll && (
            <p className="muted small db-wrap">
              {coverage.rows
                .filter((r) => r.state === "no-recorded-runs")
                .map((r) => names.get(r.catalogId) ?? r.catalogId)
                .join(", ")}
            </p>
          )}
        </div>
        <div>
          <div className="section-title">Freshness</div>
          <ul className="list db-list">
            {present.map((t) => {
              const age = hoursSince(t.lastWriteAt, now);
              return (
                <li key={t.table} className="list-row">
                  <span className="grow">
                    <span className="title">{t.table.replace(/_/g, " ")}</span>
                    <div className={`meta${t.rows && age != null && age > STALE_HOURS ? " db-stale" : ""}`} title={t.lastWriteAt ? formatDateTime(t.lastWriteAt) : undefined}>
                      {t.rows} {t.rows === 1 ? "row" : "rows"} · {t.lastWriteAt ? `last write ${relative(t.lastWriteAt)}` : "never written"}
                    </div>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
        <div>
          <div className="section-title">Memory and infrastructure</div>
          <ul className="list db-list">
            {m ? (
              <li className="list-row">
                <span className="grow">
                  <span className="title">Memory lifecycle</span>
                  <div className="meta">
                    {m.pendingReview} pending review · {m.held} held · {m.verified} verified · {m.disputed} disputed · {m.superseded} superseded · {m.archived} archived
                  </div>
                  <div className="meta">
                    {m.trustedProcedures} trusted {m.trustedProcedures === 1 ? "procedure" : "procedures"} · {m.lessons} {m.lessons === 1 ? "lesson" : "lessons"}
                  </div>
                </span>
              </li>
            ) : (
              <li className="list-row">
                <span className="grow muted small">Memory needs database migration 0003.</span>
              </li>
            )}
            <li className="list-row">
              <span className="grow">
                <span className="title">PostgreSQL {h.postgresVersion}</span>
                <div className="meta">Through Cloudflare Hyperdrive. Each request runs in one transaction, so these numbers are read fresh, not cached.</div>
              </span>
            </li>
            <li className="list-row">
              <span className="grow">
                <span className="title">Semantic search (pgvector)</span>
                <div className="meta">{h.vector.installed ? `Installed, version ${h.vector.installed}` : h.vector.available ? `Available (${h.vector.available}), not installed` : "Not available on this database"}</div>
              </span>
            </li>
            <li className="list-row">
              <span className="grow">
                <span className="title">Earliest recorded run</span>
                <div className="meta">{h.runs.firstEverAt ? `${formatDateTime(h.runs.firstEverAt)}. Nothing before this is in Atlas.` : "None yet"}</div>
              </span>
            </li>
            <li className="list-row">
              <span className="grow">
                <span className="title">Mirrored run history</span>
                {h.sources == null ? (
                  <div className="meta">Needs database migration 0008.</div>
                ) : h.sources.length ? (
                  h.sources.map((src) => (
                    <div key={src.source} className="meta" title={`Last synced ${formatDateTime(src.lastSyncedAt)}`}>
                      {SOURCE_LABELS[src.source] ?? src.source}: from {formatDay(src.coveredFrom)} · {src.runsSeen} {src.runsSeen === 1 ? "run" : "runs"}
                      {src.workflows ? ` · ${src.workflows} ${src.workflows === 1 ? "workflow" : "workflows"}` : ""} · last {relative(src.lastRunAt)}
                    </div>
                  ))
                ) : (
                  <div className="meta">Nothing mirrored yet. n8n and GitHub runs are not in Atlas.</div>
                )}
              </span>
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
