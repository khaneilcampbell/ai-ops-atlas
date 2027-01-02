import { useEffect, useMemo, useState } from "react";
import "../../styles/command-center.css";
import "../../styles/life-strategy.css";
import { Icon } from "../../components/Icon";
import { formatDay, formatTime, useTimeZone } from "../../lib/timezone";
import { useAtlas } from "../../state";
import { agentAlignment, briefing, domainSummaries, kpiCards, type DashboardInput, type KpiCard } from "../../strategy/dashboard";
import { canEditStrategy, type StoredStrategyState } from "../../strategy/client";
import { STRATEGY_PAGES, type StrategyPage } from "../../strategy/commands";
import { decisionQueue } from "../../strategy/decisions";
import { overviewSummary } from "../../strategy/overview";
import { peekRequestedPage, takeNewObjective, takeRequestedPage, useStrategyRequests } from "./openPage";
import { NewObjectiveForm } from "./NewObjective";
import { requestGoalMission } from "../../missions/readyMadeRequest";
import { reveal } from "../missions/overviewFolds";
import type { LifeDomainId } from "../../strategy/types";
import { useStrategyInput } from "./useStrategyInput";
import { loadSettings, saveSettings, type StrategySettings } from "../../strategy/settings";
import type { EditContext } from "./GoalEditor";
import { DecisionsTab } from "./DecisionsTab";
import { AgentOperationsTab, IntelligenceTab, LifeVisionTab, ObjectivesTab, ReportsTab, SettingsTab, TimelineTab } from "./StrategyTabs";
import { HowItWorks } from "../../components/HowItWorks";

// The Life Strategy Center: an executive overview (standard layout from src/strategy/overview.ts:
// three answers, numbered steps, then details) of Khaneil's life objectives, KPIs,
// domains, agent work and decisions. Read only. Every figure comes from src/strategy/dashboard.ts,
// which says "not recorded" instead of guessing. Confirming and editing goals arrives in Phase 3.

export const STRATEGY_TABS = STRATEGY_PAGES;
export type StrategyTab = StrategyPage;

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
  const waiting = useMemo(() => decisionQueue(input.approvals ?? [], input.tasks, input.seeds, settings.domainWeights, input.now).length, [input, settings.domainWeights]);
  const sum = useMemo(() => overviewSummary(input, waiting), [input, waiting]);
  const recorded = kpis.filter((k) => k.value.kind === "value");
  const missing = kpis.filter((k) => k.value.kind !== "value");

  return (
    <>
      {/* The standard layout: three plain answers, then numbered next steps, then the details. */}
      <section className="ls-answers" aria-label="At a glance">
        {[sum.stands, sum.moving].map((a) => (
          <article key={a.question} className="ls-answer">
            <span className="cc-eyebrow">{a.question}</span>
            <b>{a.answer}</b>
            <p>{a.detail}</p>
          </article>
        ))}
        <article className="ls-answer next">
          <span className="cc-eyebrow">{sum.next.question}</span>
          <b>{sum.next.answer}</b>
          <p>{sum.next.detail}</p>
          {sum.next.page ? <button type="button" className="ls-btn" onClick={() => go(sum.next.page!)}>Open {sum.next.page}</button> : null}
        </article>
      </section>

      <section className="cc-card" aria-label="Next steps">
        <div className="cc-card-title"><span className="cc-eyebrow">Next steps</span></div>
        <ol className="ls-steps">
          {sum.steps.map((st) => (
            <li key={st.n} className={st.done ? "done" : ""}>
              <span className="ls-step-n" aria-hidden="true">{st.done ? "✓" : st.n}</span>
              <span className="ls-step-title">{st.title}</span>
              <span className="cc-meta">{st.status}</span>
              <button type="button" className="cc-link" onClick={() => go(st.page)} aria-label={`${st.title}: open ${st.page}`}>{st.page}</button>
            </li>
          ))}
        </ol>
      </section>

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
        <p className="ls-section-note">The numbers that show progress. Each says where it comes from; nothing is estimated.</p>
        {recorded.length ? (
          <div className="ls-kpis">
            {recorded.map((k) => <KpiTile key={k.id} kpi={k} mask={settings.maskPersonal} />)}
          </div>
        ) : null}
        {missing.length ? (
          <details className="cc-card ls-missing" open={!recorded.length && missing.length <= 3}>
            <summary><b>{missing.length} not recorded yet</b> <span className="cc-link">Show why</span> <span className="cc-meta">{missing.map((k) => k.label).join(" · ")}</span></summary>
            <ul className="ls-rows">
              {missing.map((k) => <li key={k.id}><b>{k.label}</b><span className="cc-meta">{k.value.kind === "missing" ? k.value.reason : ""}</span></li>)}
            </ul>
          </details>
        ) : null}
      </section>

      <section aria-label="Life domains">
        <div className="ls-section-title">
          <h2>Life domains</h2>
          <button type="button" className="cc-link" onClick={() => go("Objectives")}>{drafts} draft objectives to review</button>
        </div>
        <p className="ls-section-note">Your six areas of life, each with its objectives and the agents that help.</p>
        <div className="ls-domains">
          {domains.map((d) => (
            <article key={d.domain.id} className={`cc-card ls-domain d-${d.domain.id}`}>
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
  const [tab, setTab] = useState<StrategyTab>(() => peekRequestedPage() ?? "Overview");
  // Taken once the page has opened (a second run of the initializer still sees it), and again
  // whenever another screen asks for a page while Compass is already open.
  const requests = useStrategyRequests();
  const [creating, setCreating] = useState<LifeDomainId | null>(null);
  const [areaPicked, setAreaPicked] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  useEffect(() => {
    const page = takeRequestedPage();
    if (page) setTab(page);
    const area = takeNewObjective();
    if (area) {
      setCreating(area);
      setAreaPicked(true);
    }
  }, [requests]);
  const { setView } = useAtlas();
  const openNew = () => {
    setCreated(null);
    setCreating("career");
    setAreaPicked(false);
    setTab("Objectives");
  };
  const onCreated = (code: string, plan: boolean) => {
    setCreating(null);
    setCreated(code || null);
    if (plan && code) {
      requestGoalMission(code);
      setView("overview");
      reveal("mc-missions");
    }
  };
  const [settings, setSettings] = useState<StrategySettings>(loadSettings);
  const update = (s: StrategySettings) => {
    setSettings(s);
    saveSettings(s);
  };

  return (
    <div className="page ls">
      <div className="page-head">
        <div className="grow">
          <div className="eyebrow">{greeting(input.now)}, Khaneil · {formatDay(input.now, { weekday: "long", month: "long", day: "numeric" })}</div>
          <div className="tool-title"><h1>Atlas Compass</h1><HowItWorks tool="compass" /></div>
          <p className="lede">Intelligent direction. Deliberate action. Meaningful progress.</p>
        </div>
        <div className="ls-head-actions">
          {drafts ? <span className="status attention">{drafts} draft{drafts === 1 ? "" : "s"} to confirm</span> : <span className="status active">All objectives confirmed</span>}
          <button type="button" className="ls-btn" onClick={openNew}>+ New objective</button>
        </div>
      </div>
      <div className="seg ls-tabs" role="tablist" aria-label="Atlas Compass pages">
        {STRATEGY_TABS.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={t === tab} className={t === tab ? "on" : undefined} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      <SourceState stored={stored} />
      {tab === "Overview" && <Overview input={input} settings={settings} go={setTab} />}
      {tab === "Life Vision" && <LifeVisionTab input={input} edit={edit} />}
      {tab === "Objectives" && (
        <ObjectivesTab
          input={input}
          edit={edit}
          top={
            creating ? (
              <NewObjectiveForm key={creating} seeds={input.seeds} edit={edit} domain={creating} areaPicked={areaPicked} onClose={() => setCreating(null)} onCreated={onCreated} />
            ) : created ? (
              <p className="ls-note ok" role="status">Created {created}. It's active, listed under its area below, and ready for a mission.</p>
            ) : null
          }
        />
      )}
      {tab === "Intelligence" && <IntelligenceTab input={input} />}
      {tab === "Decisions" && <DecisionsTab input={input} settings={settings} edit={edit} />}
      {tab === "Agent Operations" && <AgentOperationsTab input={input} />}
      {tab === "Reports" && <ReportsTab input={input} />}
      {tab === "Timeline" && <TimelineTab input={input} />}
      {tab === "Settings" && <SettingsTab settings={settings} onChange={update} kpis={kpiCards(input).map((k) => ({ id: k.id, label: k.label }))} />}
    </div>
  );
}
