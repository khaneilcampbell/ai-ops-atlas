import { useMemo, useState } from "react";
import "../../styles/command-center.css";
import "../../styles/life-strategy.css";
import { Icon } from "../../components/Icon";
import { useBusiness } from "../../business/store";
import { formatDay, formatTime, useTimeZone } from "../../lib/timezone";
import { useAtlas } from "../../state";
import { agentAlignment, briefing, domainSummaries, kpiCards, type DashboardInput, type KpiCard } from "../../strategy/dashboard";
import { LIFE_STRATEGY_SEEDS } from "../../strategy/seeds";
import { canEditStrategy, useStoredStrategy, type StoredStrategyState } from "../../strategy/client";
import { loadSettings, saveSettings, type StrategySettings } from "../../strategy/settings";
import { measurementsOf, withStoredGoals } from "../../strategy/stored";
import { useTasks } from "../../tasks/store";
import type { EditContext } from "./GoalEditor";
import { DecisionsTab } from "./DecisionsTab";
import { AgentOperationsTab, IntelligenceTab, LifeVisionTab, ObjectivesTab, ReportsTab, SettingsTab, TimelineTab } from "./StrategyTabs";

// The Life Strategy Center (Phase 2): an executive overview of Khaneil's life objectives, KPIs,
// domains, agent work and decisions. Read only. Every figure comes from src/strategy/dashboard.ts,
// which says "not recorded" instead of guessing. Confirming and editing goals arrives in Phase 3.

export const STRATEGY_TABS = ["Overview", "Life Vision", "Objectives", "Intelligence", "Decisions", "Agent Operations", "Reports", "Timeline", "Settings"] as const;
export type StrategyTab = (typeof STRATEGY_TABS)[number];

/** The drafts with Khaneil's stored decisions laid over them, and the records the dashboard reads. */
export function useStrategyInput(): { input: DashboardInput; stored: StoredStrategyState; refresh: () => void } {
  const business = useBusiness();
  const tasks = useTasks();
  const { catalog } = useAtlas();
  const { stored, refresh } = useStoredStrategy();
  const input = useMemo(() => {
    const ready = stored.state === "ready";
    return {
      seeds: ready ? withStoredGoals(LIFE_STRATEGY_SEEDS, stored.goals) : LIFE_STRATEGY_SEEDS,
      measurements: ready ? measurementsOf(stored.measurements) : [],
      approvals: ready ? stored.approvals : undefined,
      decisions: ready ? stored.decisions : null,
      business,
      tasks,
      agents: catalog.agents,
      now: new Date(),
    };
  }, [business, tasks, catalog.agents, stored]);
  return { input, stored, refresh };
}

/** Where the confirmed goals come from, said once at the top so nobody mistakes drafts for data. */
function SourceState({ stored }: { stored: StoredStrategyState }) {
  if (stored.state === "ready") return null;
  const text = stored.state === "loading" ? "Reading your confirmed objectives…" : `Showing the starting drafts only. ${stored.message}`;
  return <p className="cc-meta ls-source-state" role="status">{text}</p>;
}

function greeting(now: Date): string {
  const h = Number(formatTime(now, { hour: "numeric", hourCycle: "h23" }));
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function Sparkline({ points }: { points: KpiCard["trend"] }) {
  if (points.length < 2) return null;
  const max = Math.max(...points.map((p) => p.value), 1);
  const min = Math.min(...points.map((p) => p.value), 0);
  const span = max - min || 1;
  const d = points.map((p, i) => `${(i / (points.length - 1)) * 100},${28 - ((p.value - min) / span) * 26}`).join(" ");
  return (
    <svg className="ls-spark" viewBox="0 0 100 30" preserveAspectRatio="none" role="img" aria-label={`Last ${points.length} months: ${points.map((p) => `${p.label} ${p.value}`).join(", ")}`}>
      <polyline points={d} />
    </svg>
  );
}

export function KpiTile({ kpi, mask }: { kpi: KpiCard; mask: boolean }) {
  const [revealed, setRevealed] = useState(false);
  const hidden = mask && kpi.personal && kpi.value.kind === "value" && !revealed;
  // A personal target is as private as the figure itself.
  const target = mask && kpi.personal && !revealed && kpi.target && /\d/.test(kpi.target) ? "Set (hidden)" : kpi.target;
  return (
    <article className={`ls-kpi ${kpi.value.kind}`} aria-label={kpi.label}>
      <span className="cc-eyebrow">{kpi.label}</span>
      {kpi.value.kind === "value" ? (
        hidden ? (
          <button type="button" className="ls-kpi-value ls-reveal" onClick={() => setRevealed(true)}>Hidden · tap to show</button>
        ) : (
          <b className="ls-kpi-value">{kpi.value.text}</b>
        )
      ) : (
        <b className="ls-kpi-value missing">Not recorded</b>
      )}
      {kpi.value.kind === "missing" ? <p className="ls-kpi-note">{kpi.value.reason}</p> : null}
      <Sparkline points={kpi.trend} />
      <dl className="ls-kpi-meta">
        {target ? (
          <>
            <dt>Target</dt>
            <dd>{target}</dd>
          </>
        ) : null}
        <dt>Source</dt>
        <dd>{kpi.source}</dd>
        {kpi.goalCode ? (
          <>
            <dt>Goal</dt>
            <dd>{kpi.goalCode}</dd>
          </>
        ) : null}
      </dl>
    </article>
  );
}

function Overview({ input, settings, go }: { input: DashboardInput; settings: StrategySettings; go: (t: StrategyTab) => void }) {
  const { setView } = useAtlas();
  const brief = useMemo(() => briefing(input), [input]);
  const kpis = useMemo(() => kpiCards(input).filter((k) => !settings.hiddenKpis.includes(k.id)), [input, settings.hiddenKpis]);
  const domains = useMemo(() => domainSummaries(input), [input]);
  const align = useMemo(() => agentAlignment(input), [input]);
  const drafts = input.seeds.filter((s) => s.level === "annual" && s.status === "proposed").length;
  const dated = input.seeds.filter((s) => s.targetDate && s.status !== "dropped" && s.status !== "achieved");

  return (
    <>
      <section className="cc-card ls-brief" aria-label="Executive briefing">
        <div className="cc-card-title">
          <span className="cc-eyebrow"><Icon name="spark" size={14} /> Executive briefing · facts</span>
          <span className="cc-meta ls-stamp">Worked out {formatTime(brief.generatedAt, { hour: "numeric", minute: "2-digit" })} from Atlas records</span>
        </div>
        <ul className="ls-facts">
          {brief.facts.map((f, i) => (
            <li key={`${f.section}-${i}`}>
              <span className="ls-fact-tag">{f.section}</span>
              <span>{f.text}</span>
              <span className="ls-src">Source: {f.source}</span>
            </li>
          ))}
        </ul>
        <p className="ls-reco"><span className="cc-pill muted">Recommendations off</span> {brief.recommendations.reason}</p>
      </section>

      <section aria-label="Strategic indicators">
        <div className="ls-section-title">
          <h2>Strategic indicators</h2>
          <button type="button" className="cc-link" onClick={() => go("Settings")}>Choose cards</button>
        </div>
        <div className="ls-kpis">
          {kpis.map((k) => <KpiTile key={k.id} kpi={k} mask={settings.maskPersonal} />)}
        </div>
      </section>

      <section aria-label="Life domains">
        <div className="ls-section-title">
          <h2>Life domains</h2>
          <button type="button" className="cc-link" onClick={() => go("Objectives")}>{drafts} draft objectives to review</button>
        </div>
        <div className="ls-domains">
          {domains.map((d) => (
            <article key={d.domain.id} className="cc-card ls-domain">
              <span className="cc-eyebrow">{d.domain.label}</span>
              <p className="cc-meta">{d.domain.summary}</p>
              <ul className="ls-obj-mini">
                {d.objectives.map((o) => (
                  <li key={o.code}>
                    <span className="ls-code">{o.code}</span> {o.title}
                    <span className="cc-pill muted">{o.status === "proposed" ? "Draft" : o.status}</span>
                  </li>
                ))}
              </ul>
              <p className="ls-domain-foot">
                {d.confirmed ? `${d.achieved} of ${d.confirmed} confirmed achieved` : "Progress not measured: nothing confirmed yet"}
                {" · "}
                {d.agents.length ? `${d.agents.length} supporting agent${d.agents.length === 1 ? "" : "s"}, ${d.openTasks} open task${d.openTasks === 1 ? "" : "s"}` : "No agents (by design)"}
                {d.linked.length ? ` · ${d.linked.length} Benjaire objectives linked` : ""}
              </p>
            </article>
          ))}
        </div>
      </section>

      <div className="ls-lower">
        <section className="cc-card" aria-label="Agent execution">
          <div className="cc-card-title">
            <span className="cc-eyebrow"><Icon name="agents" size={14} /> Agent execution · 30 days</span>
            <button type="button" className="cc-link" onClick={() => go("Agent Operations")}>Details</button>
          </div>
          <ul className="ls-rows">
            {align.agents.slice(0, 6).map((a) => (
              <li key={a.id}>
                <b>{a.name}</b>
                <span className="cc-meta">{a.open} open · {a.completed30d} done{a.failed30d ? ` · ${a.failed30d} failed` : ""}</span>
              </li>
            ))}
          </ul>
          <p className="cc-meta">{align.unaligned} of {align.openTotal} open tasks name no objective.</p>
        </section>
        <section className="cc-card" aria-label="Upcoming milestones">
          <div className="cc-card-title">
            <span className="cc-eyebrow"><Icon name="clock" size={14} /> Upcoming milestones</span>
            <button type="button" className="cc-link" onClick={() => go("Timeline")}>Timeline</button>
          </div>
          {dated.length ? (
            <ul className="ls-rows">
              {dated.map((s) => <li key={s.code}><b>{s.title}</b><span className="cc-meta">{formatDay(`${s.targetDate}T12:00:00Z`)}</span></li>)}
            </ul>
          ) : (
            <p className="cc-meta">No dated milestones yet. Drafts get target dates when you confirm them.</p>
          )}
        </section>
        <section className="cc-card" aria-label="Decision queue">
          <div className="cc-card-title">
            <span className="cc-eyebrow"><Icon name="check" size={14} /> Decision queue</span>
            <button type="button" className="cc-link" onClick={() => setView("tasks")}>Task Center</button>
          </div>
          {align.awaitingApproval.length ? (
            <ul className="ls-rows">
              {align.awaitingApproval.slice(0, 5).map((t) => <li key={t.id}><b>{t.title}</b><span className="cc-meta">{t.agentName ?? "Unassigned"}</span></li>)}
            </ul>
          ) : (
            <p className="cc-meta">Nothing waiting for your approval.</p>
          )}
        </section>
      </div>
    </>
  );
}

export function LifeStrategyView() {
  useTimeZone();
  const { input, stored, refresh } = useStrategyInput();
  const edit: EditContext = { canEdit: canEditStrategy() && stored.state === "ready", onSaved: refresh };
  const drafts = input.seeds.filter((s) => s.level === "annual" && s.status === "proposed").length;
  const [tab, setTab] = useState<StrategyTab>("Overview");
  const [settings, setSettings] = useState<StrategySettings>(loadSettings);
  const update = (s: StrategySettings) => {
    setSettings(s);
    saveSettings(s);
  };

  return (
    <div className="cc ls">
      <header className="cc-head ls-head">
        <div>
          <h1>{greeting(input.now)}, Khaneil</h1>
          <p>Life Strategy Center · {formatDay(input.now, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</p>
        </div>
        {drafts ? <span className="cc-pill warn">{drafts} draft{drafts === 1 ? "" : "s"}: confirm your objectives to start measuring</span> : <span className="cc-pill good">All objectives confirmed</span>}
      </header>
      <nav className="ls-tabs" aria-label="Life Strategy pages">
        {STRATEGY_TABS.map((t) => (
          <button key={t} type="button" className={t === tab ? "on" : undefined} aria-current={t === tab ? "page" : undefined} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </nav>
      <SourceState stored={stored} />
      {tab === "Overview" && <Overview input={input} settings={settings} go={setTab} />}
      {tab === "Life Vision" && <LifeVisionTab input={input} edit={edit} />}
      {tab === "Objectives" && <ObjectivesTab input={input} edit={edit} />}
      {tab === "Intelligence" && <IntelligenceTab input={input} />}
      {tab === "Decisions" && <DecisionsTab input={input} settings={settings} edit={edit} />}
      {tab === "Agent Operations" && <AgentOperationsTab input={input} />}
      {tab === "Reports" && <ReportsTab input={input} />}
      {tab === "Timeline" && <TimelineTab input={input} />}
      {tab === "Settings" && <SettingsTab settings={settings} onChange={update} kpis={kpiCards(input).map((k) => ({ id: k.id, label: k.label }))} />}
    </div>
  );
}
