import { useState } from "react";
import { relative } from "../../lib/time";
import { FRESHNESS_LABEL } from "../../intelligenceCore/types";
import { INTENTS, type ExecutiveRequest } from "../../intelligenceCore/executive";
import { ask, cancel, sendToMissions, useExecutiveRequests } from "../../intelligenceCore/executiveStore";
import type { OperationalState } from "../../intelligenceCore/types";
import { canRunMissions } from "../../missions/client";

// Executive Intelligence in the Intelligence Core: write an objective, see the plan or the answer,
// and send a mission only when you choose to. No model runs here.

const STATE_LABEL: Record<ExecutiveRequest["state"], string> = {
  RECEIVED: "Received",
  PLANNED: "Plan ready, not sent",
  AWAITING_APPROVAL: "Sending",
  DISPATCHED: "Waiting for your approval in the Task Center",
  MONITORING: "Mission running",
  CONSOLIDATED: "Results consolidated",
  PRESENTED: "Done",
  REFUSED: "Stopped",
  CANCELLED: "Cancelled",
};

function RequestCard({ r }: { r: ExecutiveRequest }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const p = r.plan;
  return (
    <article className="icore-exec-card" aria-label={`Request: ${r.text}`}>
      <header>
        <b className="selectable">{r.text}</b>
        <span className={`icore-exec-state s-${r.state.toLowerCase()}`}>{STATE_LABEL[r.state]}</span>
      </header>
      <p className="icore-exec-meta">
        {p.intentLabel} · {p.kind === "answer" ? "Answered from Atlas data, no model" : "Mission plan by Yusuf Demir's planner, no model"} · {relative(r.createdAt)}
      </p>
      <p className="icore-exec-ctx">
        Context:{" "}
        {p.context.map((c) => (
          <span key={c.source} className={`icore-fresh f-${c.freshness}`} title={FRESHNESS_LABEL[c.freshness]}>
            {c.label}
          </span>
        ))}
      </p>
      {p.findings.length > 0 && (
        <ul className="icore-list">
          {p.findings.map((f, i) => (
            <li key={i}>
              <b className="selectable">{f.text}</b>
              <span>
                {f.source} · {FRESHNESS_LABEL[f.freshness]}
              </span>
            </li>
          ))}
        </ul>
      )}
      {p.mission && (
        <>
          <p className="icore-exec-sum selectable">{p.mission.plan.summary}</p>
          <ol className="icore-exec-steps">
            {p.steps.map((s) => (
              <li key={s.key} className={`k-${s.kind}`}>
                <b>{s.title}</b>
                <span>
                  {s.ownerLabel}
                  {s.dependsOn.length ? ` · after ${s.dependsOn.join(", ")}` : ""}
                </span>
              </li>
            ))}
          </ol>
          <p className="icore-exec-meta">
            Estimated cost ${p.mission.plan.estimatedCostUsd.toFixed(2)} · budget ${p.mission.budgetUsd.toFixed(2)} · risk {p.mission.plan.risk.level}
          </p>
        </>
      )}
      {p.risks.length > 0 && (
        <ul className="icore-exec-risks">
          {p.risks.map((x, i) => (
            <li key={i} className="selectable">
              {x}
            </li>
          ))}
        </ul>
      )}
      {p.held.length > 0 && <p className="icore-exec-held">Not planned, left for you to do yourself: {p.held.map((h) => h.label).join(", ")}.</p>}
      {p.problems.map((x, i) => (
        <p key={i} className="icore-exec-held">
          {x}
        </p>
      ))}
      <p className="icore-exec-meta">{p.approval.reason}</p>
      {r.state === "PLANNED" && p.mission && (
        <div className="icore-exec-actions">
          <button
            type="button"
            disabled={busy || !canRunMissions()}
            onClick={async () => {
              setBusy(true);
              const res = await sendToMissions(r);
              setNote(res.message);
              setBusy(false);
            }}
          >
            Send to missions (dry run)
          </button>
          <button type="button" className="ghost" onClick={() => cancel(r)}>
            Cancel
          </button>
          {!canRunMissions() && <small>Missions are sent from the hosted web page.</small>}
        </div>
      )}
      {note && <p className="icore-exec-meta" role="status">{note}</p>}
      <details className="icore-exec-audit">
        <summary>History ({r.audit.length})</summary>
        <ol>
          {r.audit.map((a, i) => (
            <li key={i}>
              {relative(a.at)} · {a.actor} · {a.from ?? "start"} → {a.to} · {a.note}
            </li>
          ))}
        </ol>
      </details>
    </article>
  );
}

export function ExecutiveConsole({ state }: { state: OperationalState }) {
  const [text, setText] = useState("");
  const requests = useExecutiveRequests();
  const submit = (t: string) => {
    const v = t.replace(/\s+/g, " ").trim();
    if (v.length < 4) return;
    ask(v, state);
    setText("");
  };
  return (
    <section className="icore-card wide icore-exec" aria-label="Executive Intelligence">
      <header>
        <h3>Executive Intelligence</h3>
        <span className="icore-fresh f-cached">No model</span>
      </header>
      <form
        className="icore-exec-form"
        onSubmit={(e) => {
          e.preventDefault();
          submit(text);
        }}
      >
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="What do you need? For example: Brief me on Atlas today." aria-label="Objective for Atlas" maxLength={600} />
        <button type="submit" disabled={text.trim().length < 4}>
          Plan
        </button>
      </form>
      <div className="icore-exec-starters">
        {INTENTS.map((i) => (
          <button key={i.id} type="button" onClick={() => submit(i.example)}>
            {i.example}
          </button>
        ))}
      </div>
      {requests.slice(0, 5).map((r) => (
        <RequestCard key={r.id} r={r} />
      ))}
    </section>
  );
}
