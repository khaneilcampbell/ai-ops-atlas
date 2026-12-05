import { useMemo, useState } from "react";
import { Icon } from "../../components/Icon";
import { objectiveCard, objectivesOverview, PRIORITY_LABEL, STATUS_LABEL, type Figure, type ObjectiveCard } from "../../business/objectivePortfolio";
import { approvalCategories, BENJAIRE_OBJECTIVES } from "../../business/objectives";
import { AUTONOMY_INFO } from "../../executive/types";
import type { BusinessData } from "../../business/types";
import { CATEGORY_LABEL } from "../../tasks/types";
import { nowIso, pct, Panel, Tile } from "./parts";

// Strategic Objectives: Benjaire's eight business objectives, what each is measured by, who works on
// it and what Khaneil decides next. Proposals stay proposals until Khaneil activates them; the screen
// never shows a target as progress or a missing figure as zero.

function Fig({ f }: { f: Figure }) {
  return f.kind === "known" ? <span title={f.source}>{f.text}</span> : <span className="biz-obj-unknown"><span className="na">Unknown</span><small>{f.reason}</small></span>;
}

export function ObjectivesTab({ data, agentName }: { data: BusinessData; agentName: (id: string) => string }) {
  const [open, setOpen] = useState<string | null>(null);
  const at = nowIso();
  const cards = useMemo(() => BENJAIRE_OBJECTIVES.map((o) => objectiveCard(o, data, agentName, at)), [data, agentName, at]);
  const ov = useMemo(() => objectivesOverview(BENJAIRE_OBJECTIVES, data), [data]);
  const selected = cards.find((c) => c.objective.id === open);

  return (
    <>
      <div className="task-callout biz-obj-note" role="note">
        <b>All eight objectives are proposals.</b>
        <span>Nothing runs until you activate one, set its target date and approve its budget. Agents recommend; you decide. Figures come from verified records only, and anything not measured yet says Unknown.</span>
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

      {selected && <ObjectiveDetail c={selected} onClose={() => setOpen(null)} />}
    </>
  );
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

function ObjectiveDetail({ c, onClose }: { c: ObjectiveCard; onClose: () => void }) {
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

      <div className="task-actions">
        <button className="btn primary" disabled title="Activation comes in the next step">Activate</button>
        <span className="muted small">Activating with a target date and budget comes in the next step.</span>
      </div>
    </Panel>
  );
}
