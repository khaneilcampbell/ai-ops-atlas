import { useMemo, useState } from "react";
import { decide } from "../../data/client";
import { formatDay } from "../../lib/timezone";
import { useAtlas } from "../../state";
import { journalDecision, journalOutcome } from "../../strategy/client";
import { decisionQueue, dueForReview, type DecisionInput, type QueueItem, type StoredDecisionRow } from "../../strategy/decisions";
import type { DashboardInput } from "../../strategy/dashboard";
import type { StrategySettings } from "../../strategy/settings";
import type { EditContext } from "./GoalEditor";

// Phase 4: the decision queue (ranked by the strategic impact score, which shows its reasons) and the
// decision journal kept by the Chief of Staff. Approving or rejecting a database approval uses the
// existing approvals route; Task Center approvals open in the Task Center. Web page only for writes.

function QueueRow({ item, edit }: { item: QueueItem; edit: EditContext }) {
  const { setView } = useAtlas();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const act = async (d: "approve" | "reject") => {
    setBusy(true);
    const r = await decide(item.id, d);
    setBusy(false);
    setNote(r.message);
    if (r.ok) edit.onSaved();
  };
  return (
    <li className="ls-queue-item">
      <div className="ls-queue-score" aria-label={`Impact score ${item.impact.score} of 100`}>{item.impact.score}</div>
      <div className="ls-queue-body">
        <b>{item.title}</b>
        <span className="cc-meta">{item.source === "approval" ? "Database approval" : "Task Center"} · {item.requestedBy} · since {formatDay(item.since)}</span>
        {item.detail ? <span className="cc-meta">{item.detail}</span> : null}
        <span className="ls-queue-why">Why this score: {item.impact.reasons.join(", ")}.</span>
        <div className="ls-actions">
          {item.source === "approval" && edit.canEdit ? (
            <>
              <button type="button" className="ls-btn" disabled={busy} onClick={() => void act("approve")}>Approve</button>
              <button type="button" className="ls-btn ghost" disabled={busy} onClick={() => void act("reject")}>Reject</button>
            </>
          ) : item.source === "task" ? (
            <button type="button" className="cc-link" onClick={() => setView("tasks")}>Decide in the Task Center</button>
          ) : (
            <span className="cc-meta">Decide on the signed-in Atlas web page.</span>
          )}
          {note ? <span className="ls-note" role="status">{note}</span> : null}
        </div>
      </div>
    </li>
  );
}

const emptyOption = () => ({ label: "", cost: "", risk: "", evidence: "" });

function JournalForm({ input, edit }: { input: DashboardInput; edit: EditContext }) {
  const [open, setOpen] = useState(false);
  const [decision, setDecision] = useState("");
  const [goalCode, setGoalCode] = useState("");
  const [options, setOptions] = useState([emptyOption(), emptyOption()]);
  const [chosen, setChosen] = useState("");
  const [rationale, setRationale] = useState("");
  const [recommendation, setRecommendation] = useState("");
  const [expected, setExpected] = useState("");
  const [reviewOn, setReviewOn] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  if (!edit.canEdit) return null;
  if (!open) return <button type="button" className="ls-btn ghost" onClick={() => setOpen(true)}>Record a decision</button>;
  const setOpt = (i: number, k: keyof ReturnType<typeof emptyOption>, v: string) => setOptions((o) => o.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const submit = async () => {
    const body: DecisionInput = {
      goalCode: goalCode || null,
      decision,
      rationale: rationale || null,
      options: options.filter((o) => o.label.trim()).map((o) => ({ label: o.label.trim(), costUsd: o.cost.trim() ? Number(o.cost.replace(/[$,]/g, "")) : null, risk: o.risk || null, evidence: o.evidence || null })),
      chosenOption: chosen,
      recommendation: recommendation ? `Recommendation: ${recommendation}` : null,
      expectedOutcome: expected || null,
      reviewOn: reviewOn || null,
    };
    setBusy(true);
    const r = await journalDecision(body);
    setBusy(false);
    setNote({ ok: r.ok, text: r.ok ? "Recorded in your journal." : r.message });
    if (r.ok) {
      setOpen(false);
      edit.onSaved();
    }
  };
  const objectives = input.seeds.filter((s) => s.level === "annual");
  return (
    <form className="ls-form" onSubmit={(e) => (e.preventDefault(), void submit())} aria-label="Record a decision">
      <label>Decision<input value={decision} maxLength={500} onChange={(e) => setDecision(e.target.value)} placeholder="What you decided" /></label>
      <label>Objective it affects
        <select value={goalCode} onChange={(e) => setGoalCode(e.target.value)}>
          <option value="">None (kept private, under Life)</option>
          {objectives.map((o) => <option key={o.code} value={o.code}>{o.code} · {o.title}</option>)}
        </select>
      </label>
      <fieldset className="ls-options">
        <legend>Options you weighed (two to six)</legend>
        {options.map((o, i) => (
          <div key={i} className="ls-form-row">
            <label>Option {i + 1}<input value={o.label} maxLength={200} onChange={(e) => setOpt(i, "label", e.target.value)} /></label>
            <label>Cost (USD)<input inputMode="decimal" value={o.cost} onChange={(e) => setOpt(i, "cost", e.target.value)} placeholder="Optional" /></label>
            <label>Risk<input value={o.risk} maxLength={500} onChange={(e) => setOpt(i, "risk", e.target.value)} placeholder="Optional" /></label>
            <label>Evidence<input value={o.evidence} maxLength={500} onChange={(e) => setOpt(i, "evidence", e.target.value)} placeholder="Optional" /></label>
          </div>
        ))}
        {options.length < 6 ? <button type="button" className="cc-link" onClick={() => setOptions((o) => [...o, emptyOption()])}>Add an option</button> : null}
      </fieldset>
      <label>You chose
        <select value={chosen} onChange={(e) => setChosen(e.target.value)}>
          <option value="">Pick one</option>
          {options.filter((o) => o.label.trim()).map((o) => <option key={o.label} value={o.label.trim()}>{o.label.trim()}</option>)}
        </select>
      </label>
      <label>Why<textarea rows={2} maxLength={4000} value={rationale} onChange={(e) => setRationale(e.target.value)} /></label>
      <label>Recommendation you were given (kept labelled as a recommendation)<textarea rows={2} maxLength={1900} value={recommendation} onChange={(e) => setRecommendation(e.target.value)} placeholder="Optional" /></label>
      <div className="ls-form-row">
        <label>What you expect to happen<input value={expected} maxLength={2000} onChange={(e) => setExpected(e.target.value)} placeholder="Optional" /></label>
        <label>Look back on<input type="date" value={reviewOn} onChange={(e) => setReviewOn(e.target.value)} /></label>
      </div>
      <div className="ls-form-actions">
        <button type="submit" className="ls-btn" disabled={busy}>{busy ? "Saving…" : "Record"}</button>
        <button type="button" className="cc-link" onClick={() => setOpen(false)}>Cancel</button>
      </div>
      {note ? <p className={`ls-note ${note.ok ? "ok" : "bad"}`} role="status">{note.text}</p> : null}
    </form>
  );
}

function OutcomeForm({ d, edit }: { d: StoredDecisionRow; edit: EditContext }) {
  const [outcome, setOutcome] = useState("");
  const [lessons, setLessons] = useState("");
  const [note, setNote] = useState<string | null>(null);
  if (!edit.canEdit) return null;
  return (
    <form className="ls-form" onSubmit={(e) => {
      e.preventDefault();
      void journalOutcome(d.id, { outcome, lessons: lessons || null }).then((r) => {
        setNote(r.ok ? "Saved." : r.message);
        if (r.ok) edit.onSaved();
      });
    }} aria-label="Record what happened">
      <label>What happened<textarea rows={2} maxLength={4000} value={outcome} onChange={(e) => setOutcome(e.target.value)} /></label>
      <label>What you learned<textarea rows={2} maxLength={4000} value={lessons} onChange={(e) => setLessons(e.target.value)} placeholder="Optional" /></label>
      <div className="ls-form-actions"><button type="submit" className="ls-btn">Save</button>{note ? <span className="ls-note" role="status">{note}</span> : null}</div>
    </form>
  );
}

export function DecisionsTab({ input, settings, edit }: { input: DashboardInput; settings: StrategySettings; edit: EditContext }) {
  const queue = useMemo(() => decisionQueue(input.approvals ?? [], input.tasks, input.seeds, settings.domainWeights, input.now), [input, settings.domainWeights]);
  const today = input.now.toISOString().slice(0, 10);
  const due = new Set(input.decisions ? dueForReview(input.decisions, today).map((d) => d.id) : []);
  return (
    <>
      <section className="cc-card" aria-label="Decision queue">
        <div className="cc-card-title">
          <span className="cc-eyebrow">Decision queue · ranked by strategic impact</span>
          <span className="cc-meta ls-stamp">Weights in Settings</span>
        </div>
        {queue.length ? <ul className="ls-queue">{queue.map((q) => <QueueRow key={q.key} item={q} edit={edit} />)}</ul> : <p className="cc-meta">Nothing is waiting for your approval.</p>}
        {!input.approvals ? <p className="cc-meta">Database approvals show here on the signed-in web page and in the Mac app with website sync on.</p> : null}
      </section>
      <section className="cc-card" aria-label="Decision journal">
        <div className="cc-card-title">
          <span className="cc-eyebrow">Decision journal</span>
          <JournalForm input={input} edit={edit} />
        </div>
        {input.decisions === null || input.decisions === undefined ? (
          <p className="cc-meta">The journal needs database update 0010 before it can store decisions.</p>
        ) : input.decisions.length ? (
          <ul className="ls-objectives">
            {input.decisions.map((d) => (
              <li key={d.id} className="ls-objective">
                <div className="ls-objective-head">
                  {d.goal_code ? <span className="ls-code">{d.goal_code}</span> : null}
                  <b>{d.decision}</b>
                  {due.has(d.id) ? <span className="cc-pill warn">Due for review</span> : d.outcome ? <span className="cc-pill good">Reviewed</span> : null}
                </div>
                <dl className="ls-kpi-meta">
                  <dt>Decided</dt><dd>{formatDay(`${d.decided_on}T12:00:00Z`)}</dd>
                  <dt>Options</dt><dd>{(d.options ?? []).map((o) => `${o.label}${o.cost_usd != null ? ` ($${o.cost_usd})` : ""}${o.label === d.chosen_option ? " ✓" : ""}`).join(" · ")}</dd>
                  {d.rationale ? <><dt>Why</dt><dd>{d.rationale}</dd></> : null}
                  {d.recommendation ? <><dt>Advice</dt><dd>{d.recommendation}</dd></> : null}
                  {d.expected_outcome ? <><dt>Expected</dt><dd>{d.expected_outcome}</dd></> : null}
                  {d.review_on ? <><dt>Review</dt><dd>{formatDay(`${d.review_on}T12:00:00Z`)}</dd></> : null}
                  {d.outcome ? <><dt>Outcome</dt><dd>{d.outcome}</dd></> : null}
                  {d.lessons ? <><dt>Lessons</dt><dd>{d.lessons}</dd></> : null}
                </dl>
                {!d.outcome && due.has(d.id) ? <OutcomeForm d={d} edit={edit} /> : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="cc-meta">No decisions recorded yet.</p>
        )}
      </section>
    </>
  );
}
