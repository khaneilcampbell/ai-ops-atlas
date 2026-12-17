import { Fragment, useMemo, useState } from "react";
import { Icon } from "../../components/Icon";
import { objectiveCard, objectivesOverview, PRIORITY_LABEL, STATUS_LABEL, type Figure, type ObjectiveCard } from "../../business/objectivePortfolio";
import { MAX_ACTIVATION_BUDGET_USD, parseActivation, withGoalRows } from "../../business/objectiveActivation";
import { activate, canActivate, useObjectiveGoals, type ObjectiveGoalsState } from "../../business/objectiveClient";
import { canPlanFor, missionsFor, suggestedBrief, withMissions } from "../../business/objectiveMissions";
import { FINANCE_MEASURES, financeView, freshnessLine } from "../../business/objectiveFinance";
import { canRunMissions, createMission, useMissions, type MissionsState } from "../../missions/client";
import type { MissionView } from "../../missions/types";
import { approvalCategories, BENJAIRE_OBJECTIVES } from "../../business/objectives";
import { AUTONOMY_INFO } from "../../executive/types";
import type { BusinessData } from "../../business/types";
import { dayKey } from "../../lib/timezone";
import { useAgentReports } from "../../reports/client";
import { PRODUCT_LAB_AGENT } from "../../reports/productLab";
import { briefFor } from "../../business/discoveryFactory";
import { reviewMarkdown, weeklyReview } from "../../business/weeklyReview";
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
  const { data: missionsState, refresh: refreshMissions } = useMissions();
  const at = nowIso();
  const missions = useMemo(() => (missionsState.state === "ready" ? missionsState.value.missions : []), [missionsState]);
  const objectives = useMemo(() => withMissions(goals.state === "ready" ? withGoalRows(goals.rows) : BENJAIRE_OBJECTIVES, missions), [goals, missions]);
  const cards = useMemo(() => objectives.map((o) => objectiveCard(o, data, agentName, at, objectives)), [objectives, data, agentName, at]);
  const ov = useMemo(() => objectivesOverview(objectives, data), [objectives, data]);
  const selected = cards.find((c) => c.objective.id === open);
  const [reviewOpen, setReviewOpen] = useState(false);

  return (
    <>
      <div className="task-callout biz-obj-note" role="note">
        <b>{ov.active === 0 ? "All eight objectives are proposals." : `${ov.active} active · ${ov.proposed} proposed.`}</b>
        <span>Nothing runs until you activate an objective with a target date and an approved budget. Agents recommend; you decide. Figures come from verified records only, and anything not measured yet says Unknown.</span>
        <StatusSource goals={goals} />
        <button className="btn" onClick={() => setReviewOpen(true)}><Icon name="pulse" size={14} /> Weekly business review</button>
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

      {selected && (
        <ObjectiveDetail c={selected} goals={goals} onActivated={refresh} onClose={() => setOpen(null)}>
          <ObjectiveFinance c={selected} data={data} />
          <ObjectiveMissions c={selected} missionsState={missionsState} missions={missions} onPlanned={refreshMissions} />
        </ObjectiveDetail>
      )}
      {reviewOpen && <WeeklyReviewPanel cards={cards} data={data} missions={missionsState.state === "ready" ? missions : null} onClose={() => setReviewOpen(false)} />}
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

function ObjectiveDetail({ c, goals, onActivated, onClose, children }: { c: ObjectiveCard; goals: ObjectiveGoalsState; onActivated: () => void; onClose: () => void; children?: React.ReactNode }) {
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

      {children}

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

/**
 * Missions working towards this objective, and a box to plan a new one in plain words. The mission
 * engine plans it (the Executive Director, then department contracts), links it to the objective and
 * files it for Khaneil's approval. From here a mission is always a dry run at Level 1: nothing leaves
 * Atlas and nothing is spent. Live runs are started from Mission Control.
 */
function ObjectiveMissions({ c, missionsState, missions, onPlanned }: { c: ObjectiveCard; missionsState: MissionsState; missions: readonly MissionView[]; onPlanned: () => void }) {
  const o = c.objective;
  const linked = missionsFor(o, missions);
  return (
    <section className="biz-obj-missions">
      <div className="section-title">Missions</div>
      {linked.length > 0 ? (
        <ul className="biz-list">
          {linked.map((m) => (
            <li key={m.id}>
              <code>{m.code}</code> {m.title}{" "}
              <span className="muted small">
                {m.lifecycle ?? m.state} · {m.progress.done}/{m.progress.total} steps · {m.mode === "live" ? "live" : "dry run"}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">{missionsNote(o.status, missionsState)}</p>
      )}
      {canPlanFor(o) && <PlanMission c={c} missionsState={missionsState} onPlanned={onPlanned} />}
    </section>
  );
}

function missionsNote(status: string, s: MissionsState): string {
  if (status !== "active") return "Missions start once the objective is active. Activate it below with a target date and budget.";
  if (s.state === "loading") return "Reading missions…";
  if (s.state !== "ready") return `Missions can't be read here: ${s.message}`;
  return "No mission works towards this objective yet.";
}

function PlanMission({ c, missionsState, onPlanned }: { c: ObjectiveCard; missionsState: MissionsState; onPlanned: () => void }) {
  const o = c.objective;
  const [brief, setBrief] = useState(() => suggestedBrief(o));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  if (!canRunMissions()) return <p className="muted small">Plan missions on the hosted Atlas page, where you're signed in.</p>;
  if (missionsState.state !== "ready" && missionsState.state !== "loading") return null;

  const submit = async () => {
    setBusy(true);
    setError(null);
    const r = await createMission({ objective: brief.trim(), mode: "dry_run", goalCode: o.id });
    setBusy(false);
    if (!r.ok) return setError(r.message);
    setDone("Mission planned.");
    onPlanned();
  };

  return (
    <div className="biz-obj-plan">
      <Field label="Plan a mission" hint="Say what you want done, in your own words. Yusuf plans it with the departments, and it waits for your approval.">
        <textarea rows={3} value={brief} maxLength={600} onChange={(e) => { setBrief(e.target.value); setDone(null); }} aria-label="What the mission should do" />
      </Field>
      <p className="muted small">Dry run at {AUTONOMY_INFO[1].name}: nothing leaves Atlas and nothing is spent. Due by the objective's deadline ({c.deadline}).</p>
      <ErrorLine error={error} />
      {done && <p className="small"><Icon name="check" size={12} /> {done} Approve it in the Task Center, then follow it in Mission Control.</p>}
      <div className="task-actions">
        <button className="btn primary" disabled={busy || brief.trim().length < 12} onClick={() => void submit()}>{busy ? "Planning…" : "Plan mission"}</button>
      </div>
    </div>
  );
}

/** Objectives measured by money (BJR-001 First Revenue, BJR-006 Financial Intelligence). */
const FINANCE_METRICS = new Set(["verified_gross_revenue", "finance_measures_sourced"]);

/**
 * Revenue and finance for an objective measured by money: the ten BJR-006 measures from verified
 * sales and invoiced costs since the objective started (or all records while it's a proposal),
 * what was left out and why, and how fresh the Stripe import is.
 */
function ObjectiveFinance({ c, data }: { c: ObjectiveCard; data: BusinessData }) {
  const o = c.objective;
  if (!FINANCE_METRICS.has(o.kpi.metric)) return null;
  const since = o.status === "active" ? o.activatedOn ?? null : null;
  const f = financeView(data, since, Date.now());
  return (
    <section className="biz-obj-finance">
      <div className="section-title">Revenue and finance</div>
      <p className="muted small">
        {since ? `Since you activated it (${since}). ` : "All recorded history, since the objective isn't active. "}Verified Stripe sales and invoiced costs only, in USD.
      </p>
      <dl className="biz-dl">
        {FINANCE_MEASURES.map((k) => {
          const m = f.measures[k];
          return (
            <Fragment key={k}>
              <dt>{k}</dt>
              <dd>{m.kind === "known" ? <span title={m.source}>{m.text}</span> : <span className="na" title={m.reason}>Unknown</span>}</dd>
            </Fragment>
          );
        })}
      </dl>
      <p className="small">{f.sourced} of {FINANCE_MEASURES.length} measures have a verified source.</p>
      {(f.unverifiedSales > 0 || f.estimatedExpenses > 0) && (
        <p className="muted small">
          Left out: {[f.unverifiedSales > 0 && `${f.unverifiedSales} sale${f.unverifiedSales === 1 ? "" : "s"} not yet verified with Stripe`, f.estimatedExpenses > 0 && `${f.estimatedExpenses} estimated expense${f.estimatedExpenses === 1 ? "" : "s"}`].filter(Boolean).join(" and ")}.
        </p>
      )}
      <p className={`small${f.freshness.state === "stale" ? " biz-obj-risk" : " muted"}`}>
        {f.freshness.state === "stale" && <Icon name="alert" size={12} />} {freshnessLine(f.freshness)}
      </p>
    </section>
  );
}

/**
 * BJR-008's weekly executive business review, built on demand from the records this tab already
 * reads. Nothing is stored, sent or scheduled: copying the Markdown is the only way it leaves.
 */
function WeeklyReviewPanel({ cards, data, missions, onClose }: { cards: readonly ObjectiveCard[]; data: BusinessData; missions: readonly MissionView[] | null; onClose: () => void }) {
  const briefs = useAgentReports(PRODUCT_LAB_AGENT);
  const [copied, setCopied] = useState(false);
  const review = useMemo(() => {
    const now = Date.now();
    return weeklyReview({
      weekEnding: dayKey(now),
      cards,
      week: financeView(data, dayKey(now - 6 * 86_400_000), now),
      allTime: financeView(data, null, now),
      products: data.products.filter((p) => p.provenance === "real"),
      briefFor: (p) => briefFor(p, briefs.reports),
      missions,
    });
  }, [cards, data, missions, briefs.reports]);
  const copy = async () => {
    await navigator.clipboard.writeText(reviewMarkdown(review));
    setCopied(true);
  };
  return (
    <Panel title="Weekly business review" eyebrow={`Week ending ${review.weekEnding}`} onClose={onClose}>
      <p className="muted small">Built by Atlas from verified records only, the moment you open it. Unknown means not measured, never zero. Missions are judged by what changed in their objective, not by how busy they were.</p>
      {review.sections.map((sec) => (
        <section key={sec.heading} className="biz-review">
          <div className="section-title">{sec.heading}</div>
          <ul className="biz-list">
            {sec.lines.map((l) => <li key={l}>{l}</li>)}
          </ul>
        </section>
      ))}
      <div className="row">
        <button className="btn" onClick={() => void copy()}>{copied ? "Copied" : "Copy as Markdown"}</button>
      </div>
    </Panel>
  );
}
