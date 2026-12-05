import { useEffect, useRef, type ReactNode } from "react";
import "../../styles/intelligence-core.css";
import { relative } from "../../lib/time";
import { STATE_LABEL } from "../../observability/health";
import { IDENTITY_STATUS_LABEL } from "../../registry/agentStatus";
import { DispatchConsole } from "./DispatchConsole";
import { MissionConversation } from "./MissionControl";
import { KnowledgeConsole } from "./KnowledgeConsole";
import { MeetingsConsole } from "./MeetingsConsole";
import { ScenarioConsole } from "./ScenarioConsole";
import { LearningConsole } from "./LearningConsole";
import { CityConsole } from "./CityConsole";
import { LifeStrategyConsole } from "./LifeStrategyConsole";
import { closeCore, useCoreEvents, useCoreSnapshot } from "../../intelligenceCore/runtime";
import { FRESHNESS_LABEL, type Freshness, type SourceId, type SourceStatus } from "../../intelligenceCore/types";

// The Intelligence Core dashboard: what Atlas knows right now, and how fresh each part is. Opened by
// tapping the Command Center atrium, its header chip, or the Command Center tab. Read only.

const money = (v: number | null) => (v === null ? "Unknown" : `$${v.toFixed(2)}`);
const when = (at: string | null) => (at ? relative(at) : "time not reported");

function Fresh({ s }: { s: SourceStatus | undefined }) {
  if (!s) return null;
  return (
    <span className={`icore-fresh f-${s.freshness}`} title={`${s.detail}${s.asOf ? ` · as of ${relative(s.asOf)}` : ""}`}>
      {FRESHNESS_LABEL[s.freshness]}
    </span>
  );
}

function Section({ title, source, children, wide }: { title: string; source?: SourceStatus; children: ReactNode; wide?: boolean }) {
  return (
    <section className={`icore-card${wide ? " wide" : ""}`} aria-label={title}>
      <header>
        <h3>{title}</h3>
        <Fresh s={source} />
      </header>
      {children}
    </section>
  );
}

function Empty({ freshness, children }: { freshness?: Freshness; children: ReactNode }) {
  return <p className="icore-empty">{freshness === "unavailable" ? "Unavailable here." : freshness === "loading" ? "Loading…" : children}</p>;
}

function Kpi({ label, value, note, tone }: { label: string; value: ReactNode; note?: string; tone?: "good" | "warn" | "bad" }) {
  return (
    <div className={`icore-kpi${tone ? ` t-${tone}` : ""}`}>
      <b>{value}</b>
      <span>{label}</span>
      {note && <small>{note}</small>}
    </div>
  );
}

export function IntelligenceCorePanel({ phone }: { phone: boolean }) {
  const snap = useCoreSnapshot();
  const events = useCoreEvents();
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && closeCore();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);
  const src = (id: SourceId) => snap?.state.sources.find((s) => s.id === id);

  return (
    <aside ref={ref} tabIndex={-1} className={`icore${phone ? " sheet" : ""}`} role="dialog" aria-modal="false" aria-label="Atlas Intelligence Core">
      <header className="icore-head">
        <div>
          <span className="icore-eyebrow">Atlas Command Center · Atrium</span>
          <h2>Intelligence Core</h2>
        </div>
        <button type="button" className="icore-close" onClick={closeCore} aria-label="Close Intelligence Core">
          ×
        </button>
      </header>

      {!snap ? (
        <p className="icore-empty">Reading Atlas…</p>
      ) : (
        <div className="icore-body">
          <div className="icore-status">
            <i className="icore-dot" style={{ background: snap.atrium.color }} aria-hidden />
            <div>
              <b>{snap.atrium.label}</b>
              <span>{snap.atrium.reason}</span>
              <small>{snap.state.organization.line}</small>
            </div>
          </div>

          <div className="icore-kpis">
            <Kpi label="Active missions" value={snap.state.missions?.open ?? "–"} note={snap.state.missions ? `${snap.state.missions.running} running` : FRESHNESS_LABEL[src("missions")?.freshness ?? "loading"]} />
            <Kpi label="Working agents" value={snap.state.agents.working} note={`of ${snap.state.agents.total}`} />
            <Kpi label="Available agents" value={snap.state.agents.available} note={snap.state.agents.unknown ? `${snap.state.agents.unknown} unknown` : undefined} />
            <Kpi label="Pending approvals" value={snap.state.approvals.length} tone={snap.state.approvals.length ? "warn" : undefined} />
            <Kpi label="Workflow runs now" value={snap.state.workflows?.running ?? "–"} note={snap.state.workflows ? `${snap.state.workflows.failures24h} failed in 24 h` : FRESHNESS_LABEL[src("workflows")?.freshness ?? "loading"]} tone={snap.state.workflows?.failures24h ? "bad" : undefined} />
            <Kpi label="Open incidents" value={snap.state.incidents.length} tone={snap.state.incidents.some((i) => i.severity === "critical") ? "bad" : snap.state.incidents.length ? "warn" : "good"} />
            <Kpi label="AI spend today" value={money(snap.state.usage?.todayUsd ?? null)} note={snap.state.usage ? `${money(snap.state.usage.monthUsd)} this month${snap.state.usage.estimated ? " · estimated" : ""}` : FRESHNESS_LABEL[src("usage")?.freshness ?? "loading"]} />
          </div>

          <div className="icore-grid">
            <section className="icore-card wide icore-exec" aria-label="Mission Control">
              <header>
                <h3>Mission Control</h3>
                <span className="icore-fresh f-cached">⌘⇧K anywhere</span>
              </header>
              <MissionConversation compact />
            </section>
            <LifeStrategyConsole />
            <DispatchConsole state={snap.state} />
            <KnowledgeConsole />
            <MeetingsConsole missions={snap.missions} />
            <ScenarioConsole missions={snap.missions} />
            <LearningConsole missions={snap.missions} state={snap.state} />
            <CityConsole missions={snap.missions} state={snap.state} />
            <Section title="Active missions" source={src("missions")}>
              {snap.state.missions?.active.length ? (
                <ul className="icore-list">
                  {snap.state.missions.active.map((m) => (
                    <li key={m.id}>
                      <b className="selectable">{m.code} · {m.title}</b>
                      <span>
                        {m.state} · {m.done}/{m.total} tasks · ${m.spentUsd.toFixed(2)} of ${m.budgetUsd.toFixed(2)}
                        {m.dryRun ? " · Dry run" : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty freshness={src("missions")?.freshness}>No open missions.</Empty>
              )}
            </Section>

            <Section title="Pending approvals" source={src("approvals")}>
              {snap.state.approvals.length ? (
                <ul className="icore-list">
                  {snap.state.approvals.slice(0, 8).map((a) => (
                    <li key={a.id}>
                      <b className="selectable">{a.label}</b>
                      <span>
                        {a.source === "task" ? "Task Center" : a.source === "mission" ? "Mission" : "Proposed action"} · {when(a.at)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty freshness={src("approvals")?.freshness}>Nothing is waiting for Khaneil.</Empty>
              )}
            </Section>

            <Section title="Recent incidents">
              {snap.state.incidents.length ? (
                <ul className="icore-list">
                  {snap.state.incidents.slice(0, 8).map((i) => (
                    <li key={i.id} className={`sev-${i.severity}`}>
                      <b className="selectable">{i.title}</b>
                      <span className="selectable">
                        {i.severity} · {i.detail}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>No open incidents in the sources that could be read.</Empty>
              )}
            </Section>

            <Section title="Workflow activity" source={src("workflows")}>
              {snap.state.workflows?.recent.length ? (
                <ul className="icore-list">
                  {snap.state.workflows.recent.map((r) => (
                    <li key={r.runId}>
                      <b className="selectable">{r.workflowName}</b>
                      <span>
                        {r.status} · {when(r.stoppedAt ?? r.startedAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty freshness={src("workflows")?.freshness}>No recent n8n runs.</Empty>
              )}
            </Section>

            <Section title="Working agents" source={src("agents")}>
              {snap.state.agents.lines.some((a) => a.working) ? (
                <ul className="icore-list">
                  {snap.state.agents.lines
                    .filter((a) => a.working)
                    .slice(0, 8)
                    .map((a) => (
                      <li key={a.id}>
                        <b className="selectable">{a.name}</b>
                        <span>
                          {a.buildingName}
                          {a.assignment ? ` · ${a.assignment}` : ` · ${IDENTITY_STATUS_LABEL[a.status]}`}
                        </span>
                      </li>
                    ))}
                </ul>
              ) : (
                <Empty>No agent is running real work right now.</Empty>
              )}
            </Section>

            <Section title="Connected services" source={src("health")}>
              {snap.state.services.length ? (
                <ul className="icore-list">
                  {snap.state.services.map((s) => (
                    <li key={s.id} className={`svc-${s.state}`}>
                      <b>{s.label}</b>
                      <span className="selectable">
                        {STATE_LABEL[s.state]} · {s.detail}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty freshness={src("health")?.freshness}>No health checks reported.</Empty>
              )}
            </Section>

            <Section title="Recent outputs" source={src("outputs")}>
              {snap.state.outputs?.length ? (
                <ul className="icore-list">
                  {snap.state.outputs.map((o) => (
                    <li key={o.id}>
                      <b className="selectable">
                        {o.title}
                        {o.sample ? " · Development example" : ""}
                      </b>
                      <span>
                        v{o.version} · {o.agent} · {o.storage} · {o.approval.replace("_", " ")} · {relative(o.at)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty freshness={src("outputs")?.freshness}>No outputs yet.</Empty>
              )}
            </Section>

            <Section title="Operational events" wide>
              {events.length ? (
                <ol className="icore-events">
                  {events.slice(0, 30).map((e) => (
                    <li key={e.id}>
                      <time dateTime={e.at}>{relative(e.at)}</time>
                      <code>{e.type}</code>
                      <span className="selectable">{e.text}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <Empty>No changes seen yet. Events appear when a task, mission, n8n run, approval, service or output changes while Atlas is open.</Empty>
              )}
            </Section>

            <Section title="Sources" wide>
              <ul className="icore-sources">
                {snap.state.sources.map((s) => (
                  <li key={s.id}>
                    <b>{s.label}</b>
                    <Fresh s={s} />
                    <span className="selectable">
                      {s.detail}
                      {s.asOf ? ` · ${relative(s.asOf)}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          </div>
        </div>
      )}
    </aside>
  );
}
