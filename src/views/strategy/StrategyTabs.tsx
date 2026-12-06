import { useMemo, useState } from "react";
import { Icon } from "../../components/Icon";
import { useAtlas } from "../../state";
import { formatDay } from "../../lib/timezone";
import { agentAlignment, briefing, type DashboardInput, type KpiId } from "../../strategy/dashboard";
import { CHIEF_OF_STAFF_AGENT_ID, LIFE_DOMAINS } from "../../strategy/domains";
import { goalProgress } from "../../strategy/goals";
import { VISION_CODE, type StrategySeed } from "../../strategy/seeds";
import { GOAL_LEVEL_LABEL, type ProgressMethod } from "../../strategy/types";
import type { StrategySettings } from "../../strategy/settings";
import { buildReport, periodOf, REPORT_KINDS, REPORT_LABEL, type ReportKind } from "../../strategy/reports";
import { verifiedCurrent } from "../../strategy/goals";
import { ConfirmForm, MeasurementForm, StatusActions, type EditContext } from "./GoalEditor";
import { changeGoalStatus, confirmGoal } from "../../strategy/client";

// The Life Strategy Center's secondary pages. Pages whose work arrives in a later phase say so plainly
// instead of showing controls that don't work yet. Objectives and the vision are editable (Phase 3).

const METHOD: Record<ProgressMethod, string> = {
  verified_measurement: "Measured: baseline to target, from verified numbers",
  milestones: "Milestones: share of confirmed milestones achieved",
  owner_confirmation: "Done when you confirm it",
};

const PRIORITY_TONE = { critical: "bad", high: "warn", medium: "muted", low: "muted" } as const;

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
      {input.objectives?.length ? <SavedObjectives list={input.objectives} edit={edit} /> : null}
    </>
  );
}

/** Atlas Intelligence 2.0 Phase 9: objectives saved from Mission Control (⌘⇧K), confirmed here. */
function SavedObjectives({ list, edit }: { list: NonNullable<DashboardInput["objectives"]>; edit: EditContext }) {
  const [note, setNote] = useState<string | null>(null);
  const act = async (p: Promise<{ ok: boolean; message: string }>) => {
    const r = await p;
    setNote(r.ok ? null : r.message);
    if (r.ok) edit.onSaved();
  };
  return (
    <section className="cc-card" aria-label="From Mission Control">
      <span className="cc-eyebrow">From Mission Control</span>
      <ul className="ls-objectives">
        {list.map((o) => (
          <li key={o.code} className="ls-objective">
            <div className="ls-objective-head">
              <span className="ls-code">{o.code}</span>
              <b>{o.title ?? o.code}</b>
              <span className={`cc-pill ${o.status === "proposed" ? "warn" : o.status === "active" || o.status === "achieved" ? "good" : "muted"}`}>{o.status === "proposed" ? "Saved · needs your confirmation" : o.status}</span>
              {o.target_date ? <span className="cc-meta">by {formatDay(`${o.target_date}T12:00:00Z`)}</span> : null}
            </div>
            {edit.canEdit ? (
              <div className="ls-objective-controls">
                {o.status === "proposed" ? <button type="button" className="cc-link" onClick={() => act(confirmGoal(o.code, {}))}>Confirm</button> : null}
                {o.status === "active" ? <button type="button" className="cc-link" onClick={() => act(changeGoalStatus(o.code, "paused"))}>Pause</button> : null}
                {o.status === "paused" ? <button type="button" className="cc-link" onClick={() => act(changeGoalStatus(o.code, "active"))}>Resume</button> : null}
                {o.status !== "dropped" && o.status !== "achieved" ? <button type="button" className="cc-link" onClick={() => act(changeGoalStatus(o.code, "dropped"))}>Drop</button> : null}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {note ? <p className="cc-meta" role="status">{note}</p> : null}
    </section>
  );
}

export function IntelligenceTab({ input }: { input: DashboardInput }) {
  const brief = useMemo(() => briefing(input), [input]);
  return (
    <section className="cc-card">
      <span className="cc-eyebrow">Daily executive brief · {brief.preparedBy}</span>
      <p className="cc-meta">Generated {formatDay(brief.generatedAt, { weekday: "long", hour: "numeric", minute: "2-digit" })}. Facts come from Atlas records and name their source; AI recommendations are always labelled and kept apart.</p>
      <h3 className="ls-h3">Facts</h3>
      <ul className="ls-facts">
        {brief.facts.map((f, i) => <li key={`${f.section}-${i}`}><span className="ls-fact-tag">{f.section}</span><span>{f.text}</span><span className="ls-src">Source: {f.source}</span></li>)}
      </ul>
      <h3 className="ls-h3">Recommendations</h3>
      <p className="cc-meta">{brief.recommendations.reason}</p>
      <p className="ls-later">Prepared by {brief.preparedBy}, your Chief of Staff, from records only. Weekly and monthly reviews follow the same rules (Phase 5 workflows, off until you publish them).</p>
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
      <p className="cc-meta">Tasks waiting for approval are ranked by strategic impact on the Decisions page, with the weights you set in Settings.</p>
    </section>
  );
}

const LATER_REPORTS = ["Quarterly strategic performance review", "Annual vision review", "Agent contribution report", "Business growth report", "Career advancement report"];

/** Agent work for a report period, from the Task Center on this device. */
function workSince(input: DashboardInput, since: number) {
  const open = input.tasks.filter((t) => ["queued", "running", "blocked", "awaiting_approval"].includes(t.status));
  return {
    open: open.length,
    completed: input.tasks.filter((t) => t.status === "completed" && Date.parse(t.updatedAt) >= since).length,
    failed: input.tasks.filter((t) => t.status === "failed" && Date.parse(t.updatedAt) >= since).length,
    unaligned: open.filter((t) => !t.objective?.trim()).length,
  };
}

export function ReportsTab({ input }: { input: DashboardInput }) {
  const [kind, setKind] = useState<ReportKind>("weekly");
  const report = useMemo(
    () => buildReport(kind, { seeds: input.seeds, measurements: input.measurements, approvals: input.approvals ?? [], decisions: input.decisions ?? null, work: workSince(input, periodOf(kind, input.now).start.getTime()), now: input.now, objectives: input.objectives, missions: input.missions }),
    [kind, input],
  );
  return (
    <section className="cc-card">
      <div className="cc-card-title">
        <span className="cc-eyebrow">Reports · worked out from records, no model, no money figures</span>
        <div className="cc-mission-tabs" role="tablist" aria-label="Report">
          {REPORT_KINDS.map((k) => (
            <button key={k} type="button" role="tab" aria-selected={k === kind} className={k === kind ? "on" : undefined} onClick={() => setKind(k)}>{REPORT_LABEL[k]}</button>
          ))}
        </div>
      </div>
      <h3 className="ls-h3">{report.title}</h3>
      <ul className="ls-facts">
        {report.facts.map((f, i) => <li key={`${f.section}-${i}`}><span className="ls-fact-tag">{f.section}</span><span>{f.text}</span><span className="ls-src">Source: {f.source}</span></li>)}
      </ul>
      <p className="ls-later">
        <span className="cc-pill muted">Scheduled delivery off</span> The n8n workflow "Atlas · Compass reports" (daily 6:30am, Mondays 7am, the 1st at 7:30am) is a draft until you publish it; then each report is kept as a private document in Atlas.
      </p>
      <p className="cc-meta">Not built yet: {LATER_REPORTS.join(", ")}.</p>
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
      <span className="cc-eyebrow">Strategic impact weights</span>
      <p className="cc-meta">How much each domain counts when the decision queue is ranked (0 ignores it, 3 counts it most).</p>
      <ul className="ls-checks">
        {LIFE_DOMAINS.map((d) => (
          <li key={d.id}>
            <label>
              {d.label}
              <input type="range" min={0} max={3} step={1} value={settings.domainWeights[d.id]} aria-valuetext={`${settings.domainWeights[d.id]} of 3`} onChange={(e) => onChange({ ...settings, domainWeights: { ...settings.domainWeights, [d.id]: Number(e.target.value) } })} />
              <span className="cc-meta ls-stamp">{settings.domainWeights[d.id]}</span>
            </label>
          </li>
        ))}
      </ul>
      <p className="cc-meta">These choices stay on this device. Health and personal goals are never shown to any agent, whatever you pick here.</p>
    </section>
  );
}
