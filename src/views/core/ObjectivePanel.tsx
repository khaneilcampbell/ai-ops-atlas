import { useMemo, useState } from "react";
import { proposalsFor } from "../../objectives/improvements";
import { useAtlas } from "../../state";
import { journeyOf } from "../../objectives/journey";
import { objectiveSaveOf } from "../../objectives/persist";
import { canEditStrategy, saveObjectiveGoal } from "../../strategy/client";
import type { ObjectiveRecord } from "../../objectives/goalEngine";
import type { MissionPlan } from "../../missions/types";

// Atlas Intelligence 2.0, Phase 1: the objective behind a Mission Control plan, in the "A · Journey"
// design Khaneil picked (2026-12-05). Three plain answers, the plan as numbered steps with who does
// each and what it costs, what done means and the open questions. Read-only: the Send button below
// is unchanged and the missions engine re-checks it. Every line comes from journeyOf().

export function ObjectivePanel({ o, plan }: { o: ObjectiveRecord; plan: MissionPlan }) {
  const j = journeyOf(o, plan);
  const { catalog } = useAtlas();
  // Phase 8: what got in this objective's way, as suggestions (the quick questions already cover input).
  const suggestions = useMemo(
    () => proposalsFor(o, catalog.agents.map((a) => ({ id: a.id, name: a.name, status: a.status, trigger: a.trigger, lastRun: a.lastRun }))).filter((p) => p.kind !== "input"),
    [o, catalog.agents],
  );
  return (
    <section className="mc-journey" aria-label="Objective">
      <div className="mc-j-answers">
        <div className="mc-j-tile">
          <small>Where it stands</small>
          <b>{j.standing.title}</b>
          <span>{j.standing.sub}</span>
        </div>
        <div className="mc-j-tile">
          <small>What it costs</small>
          <b>{j.cost.title}</b>
          <span>{j.cost.sub}</span>
        </div>
        <div className={`mc-j-tile ${j.todo.urgent ? "todo" : ""}`}>
          <small>What you need to do</small>
          <b>{j.todo.title}</b>
          <span>{j.todo.sub}</span>
        </div>
      </div>
      {j.blockers.map((b) => (
        <p key={b} className="mc-warn">
          {b}
        </p>
      ))}
      <div className="mc-j-plan">
        <b>The plan, step by step</b>
        <ol className="mc-j-steps">
          {j.steps.map((s) => (
            <li key={s.n}>
              <span className="mc-j-num" aria-hidden="true">
                {s.n}
              </span>
              <b>{s.title}</b>
              {s.parts.length > 0 && <span>{s.parts.join(" · ")}</span>}
              <span>{s.people.join(", ")}</span>
              <small className={`tone-${s.tone}`}>{s.note}</small>
            </li>
          ))}
        </ol>
      </div>
      <div className="mc-j-two">
        <div className="mc-j-box">
          <b>Done means</b>
          <ul>
            {j.doneMeans.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
          {j.moreChecks > 0 && <small>and {j.moreChecks} more checks</small>}
        </div>
        <div className="mc-j-box">
          <b>Quick questions</b>
          {j.questions.length ? (
            <ul>
              {j.questions.map((q) => (
                <li key={q}>{q}</li>
              ))}
            </ul>
          ) : (
            <span>None.</span>
          )}
          {j.questions.length > 0 && <small>Answer in the box below, or send as is.</small>}
        </div>
      </div>
      {suggestions.length > 0 && (
        <div className="mc-j-box">
          <b>Atlas suggests</b>
          <ul>
            {suggestions.map((p) => (
              <li key={p.id}>
                {p.title}. <small>{p.why}{p.needsApproval ? " Needs your OK." : ""}</small>
              </li>
            ))}
          </ul>
        </div>
      )}
      {o.strategicAlignment.length > 0 && (
        <p className="mc-meta">
          Supports {o.strategicAlignment.map((a) => `${a.code} ${a.title}`).join(" and ")} (suggested).
        </p>
      )}
      <SaveObjective o={o} />
    </section>
  );
}

/** Phase 1b: keep the objective as a proposed goal. Web page only (Khaneil's sign-in); runs nothing. */
function SaveObjective({ o }: { o: ObjectiveRecord }) {
  const [state, setState] = useState<{ busy: boolean; note: string | null }>({ busy: false, note: null });
  if (!canEditStrategy())
    return <p className="mc-meta">To keep this objective, open Atlas on the web page and save it there.</p>;
  const save = async () => {
    setState({ busy: true, note: null });
    const r = await saveObjectiveGoal(objectiveSaveOf(o));
    setState({ busy: false, note: r.ok ? "Saved as a proposed goal. It runs nothing until you confirm it." : r.message });
  };
  return (
    <div className="mc-j-save">
      <button type="button" className="mc-pick" disabled={state.busy} onClick={save}>
        {state.busy ? "Saving…" : "Save objective"}
      </button>
      {state.note && <small role="status">{state.note}</small>}
    </div>
  );
}
