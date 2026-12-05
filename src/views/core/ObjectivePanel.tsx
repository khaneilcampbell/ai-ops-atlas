import { OBJECTIVE_STATE_LABEL } from "../../objectives/lifecycle";
import type { ObjectiveRecord } from "../../objectives/goalEngine";

// Atlas Intelligence 2.0, Phase 1: the objective behind a Mission Control plan. Shown inside the
// plan card Khaneil already uses (no new tab or page): what the outcome is, how success is checked,
// what Atlas assumed or doesn't know, the milestones, why each agent is on the team, and what he
// approves. Read-only: the Send button below it is unchanged and the missions engine re-checks it.

export function ObjectivePanel({ o }: { o: ObjectiveRecord }) {
  const open = o.missingInfo.filter((m) => m.blocking || m.field === "target" || m.field === "baseline");
  return (
    <section className="mc-objective" aria-label="Objective">
      <header>
        <b>Objective</b>
        <span className={`mc-chip ${o.approval.ready ? "live" : "risk-medium"}`}>{OBJECTIVE_STATE_LABEL[o.state]}</span>
        <span className="mc-chip">Dry run</span>
        {o.domain && <span className="mc-chip">{o.domain[0].toUpperCase() + o.domain.slice(1)}</span>}
        <small className="mc-meta" title="Changes whenever the plan changes; an approval covers this exact plan.">
          Plan {o.approval.fingerprint}
        </small>
      </header>
      <p className="mc-meta selectable">
        <b>Outcome:</b> {o.targetOutcome}
      </p>
      {o.approval.blockers.map((b, i) => (
        <p key={i} className="mc-warn">
          {b}
        </p>
      ))}
      {open.map((m) => (
        <p key={m.field} className="mc-warn">
          {m.question}
        </p>
      ))}
      <details>
        <summary>Success criteria ({o.successCriteria.length})</summary>
        <ul>
          {o.successCriteria.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      </details>
      <details>
        <summary>Milestones ({o.executionPlan.milestones.length})</summary>
        <ol>
          {o.executionPlan.milestones.map((m) => (
            <li key={m.id}>
              <b>{m.title}</b>
              {m.parallel && <span className="mc-meta"> · in parallel</span>}
              <div className="mc-meta">Checked by: {m.verification.join("; ")}</div>
            </li>
          ))}
        </ol>
      </details>
      <details>
        <summary>Team ({o.team.length}) and why</summary>
        <ul>
          {o.team.map((t) => (
            <li key={t.agentId}>
              <b>{t.person}</b> <span className="mc-meta">· {t.department} · {t.readiness}</span>
              {t.why.map((w) => (
                <div key={w} className={w.startsWith("Can't") ? "mc-warn" : "mc-meta"}>
                  {w}
                </div>
              ))}
              <div className="mc-meta">{t.reliability}</div>
            </li>
          ))}
        </ul>
      </details>
      <details>
        <summary>Assumptions and open questions ({o.assumptions.length + o.missingInfo.length})</summary>
        <ul>
          {o.assumptions.map((a) => (
            <li key={a}>{a}</li>
          ))}
          {o.missingInfo.map((m) => (
            <li key={m.field}>{m.question}</li>
          ))}
        </ul>
      </details>
      <details>
        <summary>What you approve ({o.approval.approvals.length})</summary>
        <ul>
          {o.approval.approvals.map((a) => (
            <li key={a.what}>
              {a.what} <span className="mc-meta">· {a.when}</span>
            </li>
          ))}
        </ul>
      </details>
      {o.strategicAlignment.length > 0 && (
        <p className="mc-meta">
          May serve (suggested, not linked): {o.strategicAlignment.map((a) => `${a.code} ${a.title}`).join("; ")}.
        </p>
      )}
    </section>
  );
}
