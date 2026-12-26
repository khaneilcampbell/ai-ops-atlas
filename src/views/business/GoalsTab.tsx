import { useState } from "react";
import { Icon } from "../../components/Icon";
import { useAtlas } from "../../state";
import { useTasks } from "../../tasks/store";
import { useRuns } from "../../workflows/runs";
import { focusWorkflowRun } from "../../workflows/selection";
import { addEvidence, confirmGoal, goalProgress, linkRun, METRIC_INFO, type GoalProgress } from "../../business/goals";
import { businessStore } from "../../business/store";
import { requestNewObjective } from "../strategy/openPage";
import { money } from "../../business/revenue";
import type { BusinessData, BusinessGoal, EvidenceRef } from "../../business/types";
import type { BusinessFilter, Overview } from "../../business/dashboard";
import { DOMAIN_LABEL, Empty, ErrorLine, ME, nowIso, Panel, pct, ProvChip } from "./parts";

const VERDICT: Record<GoalProgress["verdict"], { label: string; cls: string }> = {
  achieved: { label: "Achieved", cls: "done" },
  met_unconfirmed: { label: "Target met, confirm it", cls: "attention" },
  on_track: { label: "On track", cls: "active" },
  at_risk: { label: "At risk", cls: "paused" },
  missed: { label: "Missed", cls: "failed" },
  unmeasured: { label: "Not measurable yet", cls: "idle" },
  draft: { label: "Draft", cls: "idle" },
  cancelled: { label: "Cancelled", cls: "retired" },
};

export function fmtMetric(goal: Pick<BusinessGoal, "metric" | "currency">, v: number | null): string {
  if (v === null) return "Not measured";
  const u = METRIC_INFO[goal.metric].unit;
  if (u === "money") return money(v, goal.currency ?? "USD");
  if (u === "usd") return `$${v.toFixed(4).replace(/0+$/, "").replace(/\.$/, "")}`;
  if (u === "hours") return `${v} h`;
  return String(v);
}

/** Two separate lines: the work done in linked workflows, and the business result. */
export function GoalBars({ goal, p, compact = false, onOpen }: { goal: BusinessGoal; p: GoalProgress; compact?: boolean; onOpen?: () => void }) {
  const v = VERDICT[p.verdict];
  return (
    <div className={`biz-goal${compact ? " compact" : ""}`}>
      <div className="biz-goal-head">
        {onOpen ? <button className="text-btn inline name" onClick={onOpen}>{goal.title}</button> : <b>{goal.title}</b>}
        <ProvChip p={goal.provenance} />
        <span className={`status task-status ${v.cls}`}>{v.label}</span>
        <span className="muted small">due {goal.targetDate}</span>
      </div>
      <div className="biz-goal-lines">
        <div><span className="muted small">Business result · {METRIC_INFO[goal.metric].label}</span><div className="biz-meter outcome"><span style={{ width: `${(p.outcome ?? 0) * 100}%` }} /></div><small>{fmtMetric(goal, p.current)} of {fmtMetric(goal, goal.target)} (from {fmtMetric(goal, goal.baseline)})</small></div>
        <div><span className="muted small">Workflow work done</span><div className="biz-meter work"><span style={{ width: `${(p.work ?? 0) * 100}%` }} /></div><small>{p.work === null ? "No workflow runs linked" : `${p.workDone} of ${p.workTotal} steps · ${pct(p.work)}`}</small></div>
      </div>
      {!compact && <p className="muted small biz-goal-note">{p.note}</p>}
    </div>
  );
}

export function GoalsTab({ o, data, agentName }: { o: Overview; data: BusinessData; filter: BusinessFilter; agentName: (id: string) => string }) {
  const [open, setOpen] = useState<string | null>(null);
  const { setView } = useAtlas();
  const goal = data.goals.find((g) => g.id === open);
  // One goal list (2026-12-26): new business goals are Compass objectives in the Business area, stored
  // in the database with an LS code, so Today, Missions and Compass all see the same one. Goals
  // already saved on this device still show and update here.
  const newGoal = () => {
    requestNewObjective("business");
    setView("life-strategy");
  };
  return (
    <>
      <div className="biz-actions-row">
        <p className="muted small">A goal is achieved only when its business metric reaches the target in real records and you confirm it with evidence. Finished workflows show as work done, never as the result. New goals are created as Compass objectives in the Business area.</p>
        <button className="btn primary" onClick={newGoal}><Icon name="plus" size={14} /> New goal</button>
      </div>
      {o.goals.length ? (
        <div className="card card-pad biz-goal-list">{o.goals.map(({ goal: g, progress }) => <GoalBars key={g.id} goal={g} p={progress} onOpen={() => setOpen(g.id)} />)}</div>
      ) : (
        <Empty title="No goals saved on this device">
          <p className="muted">Your business goals live in Compass with your other objectives.</p>
          <button className="text-btn" onClick={newGoal}>Create one in Compass</button>
        </Empty>
      )}
      {goal && <GoalDetail goal={goal} data={data} agentName={agentName} onClose={() => setOpen(null)} />}
    </>
  );
}

function GoalDetail({ goal, data, agentName, onClose }: { goal: BusinessGoal; data: BusinessData; agentName: (id: string) => string; onClose: () => void }) {
  const tasks = useTasks();
  const runs = useRuns();
  const { setView } = useAtlas();
  const [error, setError] = useState<string | null>(null);
  const [evLabel, setEvLabel] = useState("");
  const [evRef, setEvRef] = useState("");
  const [evKind, setEvKind] = useState<EvidenceRef["kind"]>("link");
  const [manual, setManual] = useState("");
  const ctx = { data, tasks, runs };
  const p = goalProgress(goal, ctx);
  const save = (next: BusinessGoal) => { const r = businessStore().put("goals", next, goal.rev); setError(r.ok ? null : r.error); };
  const linked = runs.filter((r) => goal.workflowRunIds.includes(r.id));
  const linkable = runs.filter((r) => !goal.workflowRunIds.includes(r.id));
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const runCost = (runId: string) => {
    const r = runs.find((x) => x.id === runId);
    return r ? Object.values(r.nodeTasks).reduce((n, id) => n + (taskById.get(id)?.usage.reduce((m, u) => m + (u.cost?.usd ?? 0), 0) ?? 0), 0) : 0;
  };
  return (
    <Panel title={goal.title} eyebrow={`Goal · ${DOMAIN_LABEL[goal.domain]}`} onClose={onClose}>
      <GoalBars goal={goal} p={p} />
      <dl className="biz-dl">
        <dt>Goal id</dt><dd><code>{goal.id}</code></dd>
        <dt>Target outcome</dt><dd>{goal.targetOutcome}</dd>
        <dt>Dates</dt><dd>{goal.startDate} to {goal.targetDate}</dd>
        <dt>Agents</dt><dd>{goal.agentIds.length ? goal.agentIds.map(agentName).join(", ") : "None assigned"}</dd>
        <dt>Approval</dt><dd>{goal.requiresApproval ? "Evidence and your confirmation needed" : "Your confirmation needed"}</dd>
        <dt>Source</dt><dd>{goal.source}</dd>
      </dl>

      <section>
        <div className="section-title">Contributing workflow runs</div>
        {linked.length ? (
          <ul className="biz-list">{linked.map((r) => <li key={r.id}><button className="text-btn inline" onClick={() => { focusWorkflowRun(r.goalId, r.id); setView("workflows"); }}>{r.snapshot.name}</button> <span className="muted small">started {r.createdAt.slice(0, 10)} · AI cost ${runCost(r.id).toFixed(2)}</span></li>)}</ul>
        ) : <p className="muted small">No workflow runs linked.</p>}
        {linkable.length > 0 && goal.state === "active" && (
          <select defaultValue="" onChange={(e) => e.target.value && save(linkRun(goal, e.target.value, nowIso()))} aria-label="Link a workflow run">
            <option value="">Link a workflow run…</option>
            {linkable.map((r) => <option key={r.id} value={r.id}>{r.snapshot.name} · {r.createdAt.slice(0, 10)}</option>)}
          </select>
        )}
      </section>

      {goal.metric === "manual" && goal.state === "active" && (
        <section>
          <div className="section-title">Measured value</div>
          <div className="task-artifact-form"><input inputMode="decimal" value={manual} onChange={(e) => setManual(e.target.value)} placeholder="Latest value" /><button className="btn" onClick={() => Number.isFinite(Number(manual)) && manual !== "" && save({ ...goal, manualValue: Number(manual), updatedAt: nowIso() })}>Record</button></div>
        </section>
      )}

      <section>
        <div className="section-title">Evidence</div>
        {goal.evidence.length ? <ul className="biz-list">{goal.evidence.map((e) => <li key={e.id}>{e.kind === "link" && /^https:/.test(e.ref) ? <a href={e.ref} target="_blank" rel="noreferrer">{e.label}</a> : e.label} <span className="muted small">{e.kind} · {e.ref} · {e.at.slice(0, 10)}</span></li>)}</ul> : <p className="muted small">No evidence yet.</p>}
        <div className="task-artifact-form">
          <select value={evKind} onChange={(e) => setEvKind(e.target.value as EvidenceRef["kind"])}>{["link", "sale", "customer", "lead", "product", "task", "workflow_run", "note"].map((k) => <option key={k} value={k}>{k.replace("_", " ")}</option>)}</select>
          <input value={evLabel} onChange={(e) => setEvLabel(e.target.value)} placeholder="What it shows" />
          <input value={evRef} onChange={(e) => setEvRef(e.target.value)} placeholder="Link or id" />
          <button className="btn" onClick={() => { const r = addEvidence(goal, { label: evLabel, ref: evRef, kind: evKind }, ME, nowIso()); if (!r.ok) return setError(r.error); save(r.value); setEvLabel(""); setEvRef(""); }}>Add</button>
        </div>
      </section>

      <ErrorLine error={error} />
      {goal.state === "active" && (
        <div className="task-actions">
          <button className="btn primary" disabled={!p.met} title={p.met ? "" : "The metric hasn't reached the target in real records"} onClick={() => { const r = confirmGoal(goal, ctx, ME, nowIso()); if (!r.ok) return setError(r.error); save(r.value); }}>Confirm achieved</button>
          <button className="btn" onClick={() => save({ ...goal, state: "cancelled", updatedAt: nowIso() })}>Cancel goal</button>
        </div>
      )}
    </Panel>
  );
}
