import { useMemo } from "react";
import { Icon } from "../../components/Icon";
import { useAtlas } from "../../state";
import { formatDay } from "../../lib/timezone";
import { agentAlignment, briefing, domainSummaries, type DashboardInput, type KpiId } from "../../strategy/dashboard";
import { CHIEF_OF_STAFF_AGENT_ID, LIFE_DOMAINS } from "../../strategy/domains";
import { goalProgress } from "../../strategy/goals";
import { VISION_CODE, type StrategySeed } from "../../strategy/seeds";
import { GOAL_LEVEL_LABEL, type ProgressMethod } from "../../strategy/types";
import type { StrategySettings } from "../../strategy/settings";
import { verifiedCurrent } from "../../strategy/goals";
import { ConfirmForm, MeasurementForm, StatusActions, type EditContext } from "./GoalEditor";

// The Life Strategy Center's secondary pages. Pages whose work arrives in a later phase say so plainly
// instead of showing controls that don't work yet. Objectives and the vision are editable (Phase 3).

const METHOD: Record<ProgressMethod, string> = {
  verified_measurement: "Measured: baseline to target, from verified numbers",
  milestones: "Milestones: share of confirmed milestones achieved",
  owner_confirmation: "Done when you confirm it",
};

const PRIORITY_TONE = { critical: "bad", high: "warn", medium: "muted", low: "muted" } as const;

function Later({ phase, children }: { phase: number; children: React.ReactNode }) {
  return (
    <p className="ls-later">
      <span className="cc-pill muted">Phase {phase}</span> {children}
    </p>
  );
}

export function LifeVisionTab({ input, edit }: { input: DashboardInput; edit: EditContext }) {
  const vision = input.seeds.find((s) => s.code === VISION_CODE)!;
  const wrote = vision.ownerConfirmedAt !== null && vision.title !== "Life vision";
  return (
    <>
      <section className="cc-card ls-vision">
        <span className="cc-eyebrow">{GOAL_LEVEL_LABEL.vision}</span>
        <h2>{wrote ? vision.title : "Not written yet"}</h2>
        <p className="cc-meta">{vision.description}</p>
        <ConfirmForm goal={vision} edit={edit} />
      </section>
      <div className="ls-domains">
        {LIFE_DOMAINS.map((d) => (
          <article key={d.id} className="cc-card ls-domain">
            <span className="cc-eyebrow">{d.label}</span>
            <p className="cc-meta">{d.summary}</p>
            <ul className="ls-focus">{d.focus.map((f) => <li key={f}>{f}</li>)}</ul>
            <ul className="ls-guard">{d.guardrails.map((g) => <li key={g}><Icon name="lock" size={12} /> {g}</li>)}</ul>
          </article>
        ))}
      </div>
    </>
  );
}

const money = (n: number) => `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const valueOf = (o: StrategySeed, n: number) => (o.metricUnit === "usd" ? money(n) : o.metricUnit === "percent" ? `${n}%` : o.metricUnit === "hours" ? `${n} h` : String(n));

function ObjectiveRow({ o, input, edit }: { o: StrategySeed; input: DashboardInput; edit: EditContext }) {
  const { catalog } = useAtlas();
  const owner = o.ownerAgentId ? catalog.agents.find((a) => a.id === o.ownerAgentId)?.name ?? o.ownerAgentId : "You (no agent)";
  const p = goalProgress(o, input.seeds, input.measurements);
  const latest = verifiedCurrent(o, input.measurements);
  const personal = o.sensitivity !== "standard";
  return (
    <li className="ls-objective">
      <div className="ls-objective-head">
        <span className="ls-code">{o.code}</span>
        <b>{o.title}</b>
        <span className={`cc-pill ${PRIORITY_TONE[o.priority]}`}>{o.priority}</span>
        <span className={`cc-pill ${o.status === "proposed" ? "warn" : o.status === "active" || o.status === "achieved" ? "good" : "muted"}`}>{o.status === "proposed" ? "Draft · needs your confirmation" : o.status}</span>
      </div>
      <p className="cc-meta">{o.description}</p>
      <dl className="ls-kpi-meta">
        <dt>Success</dt><dd>{o.successCriteria}</dd>
        <dt>Progress</dt><dd>{METHOD[o.progressMethod]} · {p.kind === "measured" ? `${Math.round(p.fraction * 100)}%` : p.reason}</dd>
        <dt>Target</dt><dd>{o.targetValue !== null ? (personal ? "Set (private)" : valueOf(o, o.targetValue)) : "Not set"}{o.targetDate ? ` by ${formatDay(`${o.targetDate}T12:00:00Z`)}` : ""}{o.status === "proposed" && o.note ? ` · ${o.note}` : ""}</dd>
        {latest ? <><dt>Latest</dt><dd>{personal ? "Recorded (private)" : valueOf(o, latest.value)} · {latest.source} · {formatDay(latest.measuredAt)}</dd></> : null}
        {o.budgetLimitUsd !== null ? <><dt>Budget</dt><dd>{money(o.budgetLimitUsd)} approved</dd></> : null}
        <dt>Owner</dt><dd>{owner}</dd>
        {o.dependsOn.length ? <><dt>Depends on</dt><dd>{o.dependsOn.join(", ")}</dd></> : null}
        {o.linkedObjectiveIds.length ? <><dt>Benjaire</dt><dd>{o.linkedObjectiveIds.join(", ")}</dd></> : null}
        <dt>Privacy</dt><dd>{o.sensitivity === "standard" ? "Visible to agents in its area" : "Private: no agent can read it"}</dd>
      </dl>
      <div className="ls-objective-controls">
        {o.status === "proposed" || o.status === "active" || o.status === "paused" ? <ConfirmForm goal={o} edit={edit} /> : null}
        <MeasurementForm goal={o} edit={edit} />
        <StatusActions goal={o} edit={edit} />
      </div>
    </li>
  );
}

export function ObjectivesTab({ input, edit }: { input: DashboardInput; edit: EditContext }) {
  return (
    <>
      <p className="cc-meta">Confirm each draft in your own words with its target and date, then record verified numbers as they come in. Progress only moves on numbers you verified or Atlas computed from its own records.</p>
      {LIFE_DOMAINS.map((d) => {
        const list = input.seeds.filter((s) => s.level === "annual" && s.domain === d.id);
        return (
          <section key={d.id} className="cc-card" aria-label={d.label}>
            <span className="cc-eyebrow">{d.label}</span>
            <ul className="ls-objectives">{list.map((o) => <ObjectiveRow key={o.code} o={o} input={input} edit={edit} />)}</ul>
          </section>
        );
      })}
    </>
  );
}

export function IntelligenceTab({ input }: { input: DashboardInput }) {
  const brief = useMemo(() => briefing(input), [input]);
  return (
    <section className="cc-card">
      <span className="cc-eyebrow">Daily executive brief</span>
      <p className="cc-meta">Generated {formatDay(brief.generatedAt, { weekday: "long", hour: "numeric", minute: "2-digit" })}. Facts come from Atlas records and name their source; AI recommendations are always labelled and kept apart.</p>
      <h3 className="ls-h3">Facts</h3>
      <ul className="ls-facts">
        {brief.facts.map((f) => <li key={f.section}><span className="ls-fact-tag">{f.section}</span><span>{f.text}</span><span className="ls-src">Source: {f.source}</span></li>)}
      </ul>
      <h3 className="ls-h3">Recommendations</h3>
      <p className="cc-meta">{brief.recommendations.reason}</p>
      <Later phase={4}>Your Chief of Staff (Yusuf) prepares the daily brief and the weekly and monthly reviews, and you can ask questions in plain words.</Later>
    </section>
  );
}

export function DecisionsTab({ input }: { input: DashboardInput }) {
  const { setView } = useAtlas();
  const waiting = useMemo(() => agentAlignment(input).awaitingApproval, [input]);
  return (
    <section className="cc-card">
      <div className="cc-card-title">
        <span className="cc-eyebrow">Waiting for your approval</span>
        <button type="button" className="cc-link" onClick={() => setView("tasks")}>Open the Task Center</button>
      </div>
      {waiting.length ? (
        <ul className="ls-rows">{waiting.map((t) => <li key={t.id}><b>{t.title}</b><span className="cc-meta">{t.agentName ?? "Unassigned"} · {t.categories.join(", ") || "approval"}</span></li>)}</ul>
      ) : (
        <p className="cc-meta">Nothing is waiting for your approval.</p>
      )}
      <Later phase={4}>Each decision gets its options, evidence, costs, risks, the agent's recommendation and the objectives it affects, and a journal records what you decided and how it turned out.</Later>
    </section>
  );
}

export function AgentOperationsTab({ input }: { input: DashboardInput }) {
  const a = useMemo(() => agentAlignment(input), [input]);
  const label = (id: string) => LIFE_DOMAINS.find((d) => d.id === id)?.label.split(" ")[0] ?? id;
  return (
    <section className="cc-card">
      <span className="cc-eyebrow">Agents supporting your goals</span>
      <p className="cc-meta">From the Task Center, last 30 days. Costs are recorded model usage. Time saved isn't measured yet, so none is shown.</p>
      <div className="ls-table-wrap">
        <table className="ls-table">
          <thead><tr><th>Agent</th><th>Domains</th><th>Open</th><th>Done</th><th>Failed</th><th>Cost</th></tr></thead>
          <tbody>
            {a.agents.map((x) => (
              <tr key={x.id}>
                <td>{x.name}{x.id === CHIEF_OF_STAFF_AGENT_ID ? " · Chief of Staff" : ""}</td>
                <td>{x.id === CHIEF_OF_STAFF_AGENT_ID ? "All" : x.domains.map(label).join(", ")}</td>
                <td>{x.open}</td><td>{x.completed30d}</td><td>{x.failed30d}</td><td>${x.costUsd30d.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="cc-meta">{a.unaligned} of {a.openTotal} open tasks name no strategic objective.</p>
      <Later phase={4}>A Strategic Impact Score helps rank tasks by goal alignment, impact, urgency, cost, confidence and risk, with weights you set.</Later>
    </section>
  );
}

const REPORTS = ["Daily Executive Brief", "Weekly Founder Report", "Monthly Life Strategy Review", "Quarterly Strategic Performance Review", "Annual Vision Review", "Agent Contribution Report", "Business Growth Report", "Career Advancement Report"];

export function ReportsTab({ input }: { input: DashboardInput }) {
  const domains = useMemo(() => domainSummaries(input), [input]);
  const gaps = domains.filter((d) => d.confirmed === 0).length;
  return (
    <section className="cc-card">
      <span className="cc-eyebrow">Reports</span>
      <ul className="ls-rows">{REPORTS.map((r) => <li key={r}><b>{r}</b><span className="cc-pill muted">Not available yet</span></li>)}</ul>
      <p className="cc-meta">Missing data today: {gaps} of 6 domains have no confirmed objective, and no personal figures are recorded.</p>
      <Later phase={5}>Reports are built from real records on a schedule (n8n, after you publish each workflow) and saved to the Output Library as PDF and spreadsheet.</Later>
    </section>
  );
}

export function TimelineTab({ input }: { input: DashboardInput }) {
  const dated = input.seeds.filter((s) => s.targetDate).sort((a, b) => a.targetDate!.localeCompare(b.targetDate!));
  const undated = input.seeds.filter((s) => s.level === "annual" && !s.targetDate);
  return (
    <section className="cc-card">
      <span className="cc-eyebrow">Timeline</span>
      {dated.length ? (
        <ol className="ls-rows">{dated.map((s) => <li key={s.code}><b>{s.title}</b><span className="cc-meta">{formatDay(`${s.targetDate}T12:00:00Z`)}</span></li>)}</ol>
      ) : (
        <p className="cc-meta">Nothing dated yet.</p>
      )}
      <p className="cc-meta">{undated.length} objectives have no target date. You set one when you confirm each.</p>
    </section>
  );
}

export function SettingsTab({ settings, onChange, kpis }: { settings: StrategySettings; onChange: (s: StrategySettings) => void; kpis: { id: KpiId; label: string }[] }) {
  const toggle = (id: KpiId) => onChange({ ...settings, hiddenKpis: settings.hiddenKpis.includes(id) ? settings.hiddenKpis.filter((k) => k !== id) : [...settings.hiddenKpis, id] });
  return (
    <section className="cc-card ls-settings">
      <span className="cc-eyebrow">Indicator cards on the Overview</span>
      <ul className="ls-checks">
        {kpis.map((k) => (
          <li key={k.id}>
            <label><input type="checkbox" checked={!settings.hiddenKpis.includes(k.id)} onChange={() => toggle(k.id)} /> {k.label}</label>
          </li>
        ))}
      </ul>
      <span className="cc-eyebrow">Privacy</span>
      <label className="ls-check-line">
        <input type="checkbox" checked={settings.maskPersonal} onChange={() => onChange({ ...settings, maskPersonal: !settings.maskPersonal })} /> Hide personal money figures (income, debt, savings) until tapped
      </label>
      <p className="cc-meta">These choices stay on this device. Health and personal goals are never shown to any agent, whatever you pick here.</p>
    </section>
  );
}
