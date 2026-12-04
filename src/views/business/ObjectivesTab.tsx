import { useMemo, useState } from "react";
import { Icon } from "../../components/Icon";
import { objectiveCard, objectivesOverview, PRIORITY_LABEL, STATUS_LABEL, type Figure, type ObjectiveCard } from "../../business/objectivePortfolio";
import { MAX_ACTIVATION_BUDGET_USD, parseActivation, withGoalRows } from "../../business/objectiveActivation";
import { activate, canActivate, useObjectiveGoals, type ObjectiveGoalsState } from "../../business/objectiveClient";
import { approvalCategories, BENJAIRE_OBJECTIVES } from "../../business/objectives";
import { AUTONOMY_INFO } from "../../executive/types";
import type { BusinessData } from "../../business/types";
import { dayKey } from "../../lib/timezone";
import { CATEGORY_LABEL } from "../../tasks/types";
import { ErrorLine, Field, nowIso, pct, Panel, Tile } from "./parts";

// Strategic Objectives: Benjaire's eight business objectives, what each is measured by, who works on
// it and what Khaneil decides next. Proposals stay proposals until Khaneil activates them; the screen
// never shows a target as progress or a missing figure as zero.

function Fig({ f }: { f: Figure }) {
  return f.kind === "known" ? <span title={f.source}>{f.text}</span> : <span className="biz-obj-unknown"><span className="na">Unknown</span><small>{f.reason}</small></span>;
}

export function ObjectivesTab({ data, agentName }: { data: BusinessData; agentName: (id: string) => string }) {
  const [open, setOpen] = useState<string | null>(null);
  const { goals, refresh } = useObjectiveGoals();
  const at = nowIso();
  const objectives = useMemo(() => (goals.state === "ready" ? withGoalRows(goals.rows) : BENJAIRE_OBJECTIVES), [goals]);
  const cards = useMemo(() => objectives.map((o) => objectiveCard(o, data, agentName, at, objectives)), [objectives, data, agentName, at]);
  const ov = useMemo(() => objectivesOverview(objectives, data), [objectives, data]);
  const selected = cards.find((c) => c.objective.id === open);

  return (
    <>
      <div className="task-callout biz-obj-note" role="note">
        <b>{ov.active === 0 ? "All eight objectives are proposals." : `${ov.active} active · ${ov.proposed} proposed.`}</b>
        <span>Nothing runs until you activate an objective with a target date and an approved budget. Agents recommend; you decide. Figures come from verified records only, and anything not measured yet says Unknown.</span>
        <StatusSource goals={goals} />
      </div>

      <div className="tiles biz-kpis">
        <Tile label="Gross revenue" sub="Verified Stripe sales, USD"><Fig f={ov.grossRevenue} /></Tile>
        <Tile label="Net sales" sub="After refunds and fees"><Fig f={ov.netSales} /></Tile>
        <Tile label="Commercial target" sub="First Revenue objective"><Fig f={ov.revenueTarget} /></Tile>
        <Tile label="Objectives" sub="Active · proposed">{ov.active} · {ov.proposed}</Tile>
        <Tile label="Your decisions" sub="Proposals waiting for review">{ov.pendingDecisions}</Tile>
        <Tile label="Business missions" sub="Linked to an objective"><Fig f={ov.missions} /></Tile>
        <Tile label="Product pipeline" sub="Real products recorded"><Fig f={ov.productPipeline} /></Tile>
        <Tile label="Execution spending" sub="Recorded against objectives"><Fig f={ov.spending} /></Tile>
      </div>

      <div className="biz-cards biz-obj-cards">
        {cards.map((c) => <ObjectiveTile key={c.objective.id} c={c} onOpen={() => setOpen(c.objective.id)} />)}
      </div>

      {selected && <ObjectiveDetail c={selected} goals={goals} onActivated={refresh} onClose={() => setOpen(null)} />}
    </>
  );
}

/** Where the active / proposed status comes from, when it isn't the database. */
function StatusSource({ goals }: { goals: ObjectiveGoalsState }) {
  if (goals.state === "ready" || goals.state === "loading") return null;
  return <span className="muted small">Status not read from the database: {goals.message}</span>;
}

function Measure({ c }: { c: ObjectiveCard }) {
  return (
    <div className="biz-obj-measure">
      <div><small>Target</small><b>{c.target}</b></div>
      <div><small>Observed</small>{c.observedText ? <b>{c.observedText}</b> : <span className="na" title={c.observed.kind === "unknown" ? c.observed.reason : ""}>Unknown</span>}</div>
      <div className="grow">
        <small>Real progress</small>
        {c.progress === null ? <span className="na">Not measured</span> : <><div className="biz-meter outcome"><span style={{ width: pct(c.progress) }} /></div><b>{pct(c.progress)}</b></>}
      </div>
    </div>
  );
}

function ObjectiveTile({ c, onOpen }: { c: ObjectiveCard; onOpen: () => void }) {
  const o = c.objective;
  return (
    <button className="card card-pad biz-product biz-obj" onClick={onOpen} aria-label={`${o.id} ${o.title}`}>
      <div className="biz-obj-head">
        <code>{o.id}</code>
        <span className={`chip biz-obj-status ${o.status}`}>{STATUS_LABEL[o.status]}</span>
        <span className={`chip biz-obj-pri ${o.priority}`}>{PRIORITY_LABEL[o.priority]}</span>
      </div>
      <h3>{o.title}</h3>
      <p className="muted small">{o.purpose}</p>
      <Measure c={c} />
      <dl className="biz-dl biz-obj-dl">
        <dt>Department</dt><dd>{c.department}</dd>
        <dt>Coordinator</dt><dd>{c.coordinator}</dd>
        <dt>Agents</dt><dd>{c.agents.join(", ")}</dd>
        <dt>Deadline</dt><dd>{c.deadline}</dd>
        <dt>Budget · spent</dt><dd>{c.budget} · {c.cost}</dd>
        <dt>Evidence</dt><dd>{o.evidence.length ? `${o.evidence.length} items` : "None yet"}</dd>
      </dl>
      {o.risks[0] && <p className="small biz-obj-risk"><Icon name="alert" size={12} /> {o.risks[0]}</p>}
      <p className="small biz-obj-next"><b>Next:</b> {c.nextAction}</p>
    </button>
  );
}

function ObjectiveDetail({ c, goals, onActivated, onClose }: { c: ObjectiveCard; goals: ObjectiveGoalsState; onActivated: () => void; onClose: () => void }) {
  const o = c.objective;
  return (
    <Panel title={o.title} eyebrow={`Strategic objective · ${o.id}`} onClose={onClose}>
      <p>{o.purpose}</p>
      <Measure c={c} />
      <dl className="biz-dl">
        <dt>Status</dt><dd>{STATUS_LABEL[o.status]}</dd>
        <dt>Autonomy</dt><dd>{AUTONOMY_INFO[o.autonomyLevel].name}</dd>
        <dt>Accountable</dt><dd>{o.accountableOwner}</dd>
        <dt>Department</dt><dd>{c.department}</dd>
        <dt>Buildings</dt><dd>{c.buildings.join(", ")}</dd>
        <dt>Measured by</dt><dd>{o.kpi.label}: {o.kpi.measurementSource}</dd>
        <dt>Deadline</dt><dd>{c.deadline}</dd>
        <dt>Budget · spent</dt><dd>{c.budget} · {c.cost}</dd>
        <dt>Depends on</dt><dd>{o.dependsOn.length ? o.dependsOn.join(", ") : "Nothing"}{c.waitingOn.length ? ` (not active yet)` : ""}</dd>
      </dl>

      <section>
        <div className="section-title">Execution plan</div>
        <ol className="biz-list">{o.tasks.map((t) => <li key={t}>{t}</li>)}</ol>
      </section>

      <section>
        <div className="section-title">Agent assignments</div>
        <ul className="biz-list">
          <li><b>{c.coordinator}</b> <span className="muted small">coordinator (proposed)</span></li>
          {c.agents.map((a) => <li key={a}>{a} <span className="muted small">agent</span></li>)}
          {c.automations.map((a) => <li key={a}>{a} <span className="muted small">automation, run by its owning agent</span></li>)}
        </ul>
      </section>

      <section>
        <div className="section-title">Your approval checkpoints</div>
        {c.approvals.length ? (
          <ul className="biz-list">{c.approvals.map((a) => <li key={a}>{a}</li>)}</ul>
        ) : <p className="muted small">No consequential actions; reports only.</p>}
        {approvalCategories(o).length > 0 && <p className="muted small">Enforced by the Task Center's approval gates: {approvalCategories(o).map((k) => CATEGORY_LABEL[k]).join(", ")}.</p>}
      </section>

      <section>
        <div className="section-title">Deliverables and acceptance</div>
        <ul className="biz-list">{o.deliverables.map((d) => <li key={d}>{d}</li>)}</ul>
        <ul className="biz-list biz-obj-accept">{o.acceptance.map((a) => <li key={a}><Icon name="check" size={12} /> {a}</li>)}</ul>
      </section>

      <section>
        <div className="section-title">Risks and blockers</div>
        <ul className="biz-list">{o.risks.map((r) => <li key={r}>{r}</li>)}</ul>
      </section>

      <section>
        <div className="section-title">Missions, workflow runs and reports</div>
        <p className="muted small">None yet. Missions, runs, reports and metric history appear here once the objective is active and work has started.</p>
      </section>

      <ActivateForm c={c} goals={goals} onActivated={onActivated} />
    </Panel>
  );
}

/**
 * Khaneil's go-ahead: a target date and an approved budget, stored as an atlas.goals row. Only
 * proposed or paused objectives can be activated, only on the signed-in web page, and only once
 * their status has been read from the database, so an active objective can't be activated twice.
 */
function ActivateForm({ c, goals, onActivated }: { c: ObjectiveCard; goals: ObjectiveGoalsState; onActivated: () => void }) {
  const o = c.objective;
  const [targetDate, setTargetDate] = useState("");
  const [budget, setBudget] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  if (done) return <p className="small biz-obj-activate"><Icon name="check" size={12} /> {done}</p>;
  if (o.status !== "proposed" && o.status !== "paused") return null;
  if (!canActivate()) return <p className="muted small biz-obj-activate">Activate objectives on the hosted Atlas page, where you're signed in. The Mac app shows their status read-only.</p>;
  if (goals.state !== "ready") return <p className="muted small biz-obj-activate">{goals.state === "loading" ? "Reading objective status…" : `Activation is off: ${goals.message}`}</p>;

  const today = dayKey(Date.now());
  const resume = o.status === "paused";
  const submit = async () => {
    const input = parseActivation({ targetDate, budgetUsd: budget.trim() === "" ? NaN : Number(budget) }, today);
    if (!input.ok) return setError(input.error);
    setBusy(true);
    setError(null);
    const r = await activate(o.id, input.value);
    setBusy(false);
    if (!r.ok) return setError(r.message);
    setDone(r.message);
    onActivated();
  };

  return (
    <section className="biz-obj-activate">
      <div className="section-title">{resume ? "Resume" : "Activate"}</div>
      <p className="muted small">
        Activating stores {o.id} as an active Business goal at {AUTONOMY_INFO[1].name}: agents prepare and recommend, and every checkpoint above still waits for you.
        {c.waitingOn.length > 0 && ` It's best started after ${c.waitingOn.join(", ")}.`}
      </p>
      <div className="biz-obj-activate-fields">
        <Field label="Target date"><input type="date" value={targetDate} min={today} onChange={(e) => setTargetDate(e.target.value)} aria-label="Target date" /></Field>
        <Field label="Approved budget (USD)" hint={`$0 means no spending. Up to $${MAX_ACTIVATION_BUDGET_USD.toLocaleString("en-US")}.`}>
          <input inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="0" aria-label="Approved budget in US dollars" />
        </Field>
      </div>
      <ErrorLine error={error} />
      <div className="task-actions">
        <button className="btn primary" disabled={busy} onClick={() => void submit()}>{busy ? "Saving…" : resume ? "Resume" : "Activate"}</button>
      </div>
    </section>
  );
}
