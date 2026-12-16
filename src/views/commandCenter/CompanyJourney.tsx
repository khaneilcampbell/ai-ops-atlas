import { useMemo } from "react";
import { useObjectiveGoals } from "../../business/objectiveClient";
import { useGradeEvidence } from "../../organization/academyClient";
import { companyView, OBJECTIVE_STATE_LABEL, type ObjectiveStep } from "../../organization/companyView";

// Company view in the Command Center (Enterprise Intelligence section 15). Layout A "Journey",
// picked by Khaneil 2026-12-16: three answers, numbered objectives, the rest folded.

const TONE = { active: "good", proposed: "warn", gap: "bad", unknown: "muted" } as const;

function Step({ o, n }: { o: ObjectiveStep; n: number }) {
  return (
    <li className="cc-co-step">
      <span className="cc-co-n" aria-hidden>{n}</span>
      <div>
        <b>{o.id} {o.title}</b>
        <small>{o.detail} · {o.functions.join(", ") || "No function"}</small>
      </div>
      <span className={`cc-co-st ${TONE[o.state]}`} title={`Evidence it would take: ${o.evidence}`}>{o.state === "active" ? o.measured : OBJECTIVE_STATE_LABEL[o.state]}</span>
    </li>
  );
}

export function CompanyJourney() {
  const { goals } = useObjectiveGoals();
  const rows = goals.state === "ready" ? goals.rows : null;
  const ev = useGradeEvidence();
  const assessments = ev.state === "ready" ? ev.assessments : undefined;
  const v = useMemo(() => companyView(rows, assessments), [rows, assessments]);
  const a = v.answers;
  return (
    <section className="cc-card cc-company" aria-label="Company">
      <div className="cc-card-title"><span className="cc-eyebrow">Company · Benjaire</span>{goals.state !== "ready" && goals.state !== "loading" && <small className="cc-co-off">{goals.message}</small>}</div>
      <div className="cc-co-answers">
        <div><b>{a.objectives}</b><small>{a.objectivesNote}</small></div>
        <div><b>{a.functions}</b><small>{a.functionsNote}</small></div>
        <div><b>{a.graded}</b><small>{a.gradedNote}{(ev.state === "off" || ev.state === "error") && <> · {ev.message}</>}</small></div>
      </div>
      <ol className="cc-co-steps">{v.objectives.slice(0, 4).map((o, i) => <Step key={o.id} o={o} n={i + 1} />)}</ol>
      <details className="cc-co-more">
        <summary>Objectives 5 to 8, functions and grades</summary>
        <ol className="cc-co-steps">{v.objectives.slice(4).map((o, i) => <Step key={o.id} o={o} n={i + 5} />)}</ol>
        <ul className="cc-co-fns">
          {v.functions.map((f) => (
            <li key={f.id}><b>{f.name}</b><small>Lead: {f.lead}{f.acting ? " (acting)" : ""} · {f.objectives.join(", ")}</small></li>
          ))}
        </ul>
        <p className="cc-co-note">Grades come only from independent, evidenced assessments (Academy). Until those exist every agent reads Not assessed. Objectives read Not measured until a measurement is on record.</p>
      </details>
    </section>
  );
}
