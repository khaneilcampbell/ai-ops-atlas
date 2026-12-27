import { useMemo } from "react";
import { workforceSummary } from "../catalog/essentialRoles";
import { workspaceMetrics, type DayBucket } from "../lib/metrics";
import { useAtlas } from "../state";
import "../styles/production.css";

const WINDOW = 14;

/**
 * The workspace numbers (projects, agents, runs, commits, failing workflows, runs per day, busiest
 * repositories), at the top of Intel → Activity. Moved from Mission Control's "Numbers" fold (2026-12-22);
 * the API card lives in Intel → API and the activity list is the timeline below.
 */
export function WorkspaceNumbers() {
  const { catalog, repos, uncataloged, select, setView, clearFilters } = useAtlas();
  const m = useMemo(() => workspaceMetrics(catalog, repos, uncataloged, Date.now(), WINDOW), [catalog, repos, uncataloged]);
  // The same agents and automations Agents → Team counts, not every catalog entry (ATLAS-UX-002).
  const workforce = useMemo(() => workforceSummary(catalog.agents), [catalog]);
  const toAgents = () => {
    clearFilters();
    setView("agents");
  };
  const maxBusy = Math.max(1, ...m.busiest.map((b) => b.commits + b.runs));
  return (
    <div className="workspace-numbers">
      <div className="grid kpis">
        <Tile label="Projects" value={m.projects} sub={`${m.repos} repositories · ${m.synced} synced`} source="Catalog manifests" onClick={() => setView("grid")} />
        <Tile
          label="Agents & automations"
          value={workforce.total}
          sub={workforce.label}
          source="Catalog manifests"
          onClick={() => toAgents()}
        />
        <Tile
          label={`Workflow runs · last ${WINDOW} days`}
          value={m.runs.total}
          sub={m.runs.successRate === null ? "No finished runs in the window" : `${Math.round(m.runs.successRate * 100)}% succeeded · ${m.runs.failure} failed ${m.runs.failure === 1 ? "run" : "runs"} in the window`}
          source="GitHub · latest 10 default-branch runs per repository"
        />
        <Tile label={`Commits · last ${WINDOW} days`} value={m.commits} sub={`Across ${m.busiest.filter((b) => b.commits).length} repositories`} source="GitHub · latest 10 default-branch commits per repository" />
        <Tile
          label="Workflows failing now"
          value={m.failing.length}
          sub={
            m.failing.length
              ? "Their most recent default-branch run failed, whenever it ran"
              : !m.synced
                ? "Not verified until GitHub is synced"
                : m.synced < m.repos
                  ? `None in the ${m.synced} synced repositories; the rest are not verified`
                  : "Every workflow's most recent default-branch run passed"
          }
          source={`GitHub · latest run of each workflow, any age · ${m.synced} of ${m.repos} repositories synced`}
          tone={m.failing.length ? "bad" : "accent"}
        />
      </div>
      <div className="grid mc-row">
        <section className="card">
          <div className="card-head">
            <h2 className="grow">Workflow runs per day</h2>
            <span className="legend-inline">
              <span><i style={{ background: "var(--good)" }} /> Succeeded</span>
              <span><i style={{ background: "var(--bad)" }} /> Failed</span>
              <span><i style={{ background: "var(--sage-400)" }} /> Other</span>
            </span>
          </div>
          <RunsChart days={m.days} />
          <div className="card-foot muted small">
            Last {WINDOW} days, from each repository's latest 10 runs on its default branch; older runs are not fetched. Red bars are failed runs, including ones a later run fixed, so they can differ from the workflows failing now.
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <h2 className="grow">Busiest repositories</h2>
            <span className="muted small">Commits and runs · {WINDOW} d</span>
          </div>
          {m.busiest.length === 0 ? (
            <div className="empty">No commits or runs in the last {WINDOW} days.</div>
          ) : (
            <ul className="list">
              {m.busiest.map((b) => (
                <li key={b.repo}>
                  <button className="list-row busy" onClick={() => select({ kind: "repo", id: b.repo })}>
                    <span className="grow">
                      <div className="title">{b.project ?? b.repo.split("/")[1]}</div>
                      <div className="busy-bar" aria-hidden>
                        <i className="c" style={{ width: `${(b.commits / maxBusy) * 100}%` }} />
                        <i className="r" style={{ width: `${(b.runs / maxBusy) * 100}%` }} />
                      </div>
                    </span>
                    <span className="muted small nowrap">
                      {b.commits} commits · {b.runs} runs
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function Tile({ label, value, sub, source, tone, onClick }: { label: string; value: number; sub: string; source: string; tone?: "accent" | "bad"; onClick?: () => void }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag className={`card tile ${tone ?? ""}`} onClick={onClick} style={{ textAlign: "left" }}>
      <div className="eyebrow">{label}</div>
      <div className="num">{value.toLocaleString()}</div>
      <div className="sub">{sub}</div>
      <div className="src">{source}</div>
    </Tag>
  );
}

function RunsChart({ days }: { days: DayBucket[] }) {
  const W = 640;
  const H = 150;
  const pad = { l: 26, r: 6, t: 8, b: 22 };
  const max = Math.max(4, ...days.map((d) => d.success + d.failure + d.other));
  const step = (W - pad.l - pad.r) / days.length;
  const bw = Math.min(26, step * 0.62);
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  const ticks = [0, Math.round(max / 2), max];
  const total = days.reduce((s, d) => s + d.success + d.failure + d.other, 0);
  const label = (d: DayBucket) => new Date(`${d.day}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return (
    <svg className="runs-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${total} workflow runs over ${days.length} days`}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className="gridline" />
          <text x={pad.l - 6} y={y(t) + 3} textAnchor="end" className="axis">
            {t}
          </text>
        </g>
      ))}
      {days.map((d, i) => {
        const x = pad.l + i * step + (step - bw) / 2;
        let acc = 0;
        const seg = (v: number, cls: string) => {
          if (!v) return null;
          const top = y(acc + v);
          const h = y(acc) - top;
          acc += v;
          return <rect key={cls} x={x} y={top} width={bw} height={Math.max(1, h - 1)} rx={2} className={cls} />;
        };
        return (
          <g key={d.day}>
            <title>{`${label(d)}: ${d.success} succeeded, ${d.failure} failed, ${d.other} other, ${d.commits} commits`}</title>
            <rect x={pad.l + i * step} y={pad.t} width={step} height={H - pad.t - pad.b} fill="transparent" />
            {seg(d.success, "ok")}
            {seg(d.failure, "fail")}
            {seg(d.other, "other")}
            {(i % 2 === days.length % 2 || days.length <= 7) && (
              <text x={x + bw / 2} y={H - 6} textAnchor="middle" className="axis">
                {label(d)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

