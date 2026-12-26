import { useMemo, useState } from "react";
import { canActOnDecisions, checkNow, decideOn, pageHash, sendOnce, useDecisions, type VerdictBody } from "../../decisions/client";
import { actionSummary, decisionAnswers, decisionSteps, liveActions, type Answer } from "../../decisions/journey";
import type { DecisionDetail, DecisionView } from "../../decisions/types";
import { formatDateTime } from "../../lib/timezone";
import { useAtlas } from "../../state";
import { useStoredStrategy } from "../../strategy/client";
import { useMissions } from "../../missions/client";
import { decisionRelated } from "../../commandCenter/related";
import { RelatedStrip } from "../missions/RelatedStrip";
import "../../styles/decisions.css";

// Mission Control > Decisions (design A, picked Dec 13): three plain answers, then each decision as
// six numbered steps from proposal to outcome. Khaneil's six controls sit at step 3; an approved
// action is sent once from step 4. The server decides every move (server/decisions/*); approving
// here and approving in the Task Center are the same approval.

const DAY = 86_400_000;
const daysUntil = (iso: string) => Math.ceil((Date.parse(iso) - Date.now()) / DAY);

type Run = (fn: () => Promise<{ ok: boolean; message: string }>, done?: string) => void;

export function DecisionCenter() {
  const { catalog } = useAtlas();
  const { data, refresh } = useDecisions();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const name = (id: string) => catalog.agents.find((a) => a.id === id)?.registry?.identity?.displayName ?? catalog.agents.find((a) => a.id === id)?.name ?? id;
  const run: Run = (fn, done) => {
    setBusy(true);
    fn()
      .then((r) => setNote(r.ok ? (done ?? r.message) : r.message))
      .catch((e: unknown) => setNote(e instanceof Error ? e.message : String(e)))
      .finally(() => {
        setBusy(false);
        refresh();
      });
  };
  const ready = data.state === "ready" ? data : null;
  const answers = useMemo(() => (ready ? decisionAnswers(ready.decisions, ready.details, daysUntil) : null), [ready]);
  const open = ready ? ready.decisions.filter((d) => d.state !== "closed" && d.state !== "rejected" && d.state !== "expired") : [];
  const closed = ready ? ready.decisions.filter((d) => !open.includes(d)) : [];

  return (
    <section className="card dec" aria-label="Decisions">
      <div className="card-head">
        <h2 className="grow">Decisions</h2>
        {ready && canActOnDecisions() && (
          <button className="btn small" disabled={busy} onClick={() => run(() => checkNow(), "Checked GitHub for sent actions.")}>
            Check GitHub now
          </button>
        )}
      </div>
      <p className="muted small dec-pad">Agents propose; you decide. Your approval is tied to the exact plan, each action is sent once, and Atlas checks the result on GitHub itself.</p>
      {note && <p className="small dec-pad dec-note" role="status">{note}</p>}
      {data.state === "loading" && <p className="muted small dec-pad">Loading…</p>}
      {(data.state === "off" || data.state === "error") && <p className={`small dec-pad ${data.state === "error" ? "task-error" : "muted"}`}>{data.message}</p>}
      {ready && answers && (
        <>
          <div className="dec-answers dec-pad">
            <AnswerBox q="Decisions that need you" a={answers.needs} attention={answers.needs.value !== "Nothing"} />
            <AnswerBox q="Running" a={answers.running} />
            <AnswerBox q="Checked on GitHub" a={answers.checked} />
          </div>
          {open.length === 0 && <p className="muted small dec-pad">No open decisions. An agent files one when its work needs a change in a real system.</p>}
          {open.map((d) => (
            <Decision key={d.id} d={d} detail={ready.details[d.id]} name={name} busy={busy} run={run} />
          ))}
          {closed.length > 0 && (
            <details className="dec-pad dec-closed">
              <summary>Closed decisions ({closed.length})</summary>
              <ul>
                {closed.map((d) => (
                  <li key={d.id}>
                    <b>{d.code}</b> {d.title} · {d.stateLabel}
                    {d.stateReason ? ` · ${d.stateReason}` : ""}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}

function AnswerBox({ q, a, attention }: { q: string; a: Answer; attention?: boolean }) {
  return (
    <div className={`dec-answer${attention ? " attention" : ""}`}>
      <div className="q">{q}</div>
      <div className="a">{a.value}</div>
      <div className="d">{a.detail}</div>
    </div>
  );
}

function Decision({ d, detail, name, busy, run }: { d: DecisionView; detail?: DecisionDetail; name: (id: string) => string; busy: boolean; run: Run }) {
  const steps = detail ? decisionSteps(detail, name) : [];
  const passed = detail?.events.some((e) => e.event === "review.passed" && e.proposal_version === d.version);
  const { stored } = useStoredStrategy();
  const missions = useMissions();
  const related = decisionRelated(d, {
    goals: stored.state === "ready" ? stored.goals : null,
    missions: missions.data.state === "ready" ? missions.data.value.missions : null,
    actions: detail ? detail.actions : null,
  });
  return (
    <article className="dec-item dec-pad">
      <h3 className="dec-title">
        {d.code} · {d.title}
      </h3>
      <div className="dec-chips">
        <span className={`chip${d.state === "awaiting_approval" ? " gold" : ""}`}>{d.state === "awaiting_approval" ? "Awaiting your approval" : d.stateLabel}</span>
        <span className="chip area">{d.area}</span>
        <span className="chip">Proposed by {name(d.proposingAgent)}</span>
        {d.reviewers.length > 0 && <span className={`chip${passed ? " ok" : ""}`}>{passed ? "Reviewed by" : "Review by"} {d.reviewers.map(name).join(", ")}</span>}
        <span className="chip">Spend cap ${d.maxCostUsd.toFixed(2)}</span>
        <span className="chip">Version {d.version}</span>
      </div>
      <RelatedStrip chips={related} label={`${d.code} related records`} />
      {!detail && <p className="muted small">The history couldn't be read.</p>}
      <ol className="dec-steps">
        {steps.map((s) => (
          <li key={s.key} className={`st-${s.status}`}>
            <p>
              <b>{s.title}.</b> {s.detail}
            </p>
            {s.key === "proposal" && <ProposalFold d={d} />}
            {!canActOnDecisions() && s.status === "now" && (s.key === "call" || s.key === "action") && <p className="muted small">Decide and send this on the Atlas web page or in the Mac app.</p>}
            {canActOnDecisions() && s.key === "call" && s.status === "now" && <Controls d={d} busy={busy} run={run} />}
            {canActOnDecisions() && s.key === "action" && s.status === "now" && detail && <SendBox detail={detail} busy={busy} run={run} />}
            {canActOnDecisions() && s.key === "call" && (d.state === "approved" || d.state === "approved_with_conditions") && <CancelOnly d={d} busy={busy} run={run} />}
          </li>
        ))}
      </ol>
      {detail && (
        <details className="dec-fold">
          <summary>History ({detail.events.length} events)</summary>
          <ul>
            {detail.events.map((e, i) => (
              <li key={i}>
                {e.created_at ? formatDateTime(e.created_at) : ""} · {e.event.replace(/[._]/g, " ")} · {e.actor}
                {e.note ? ` · ${e.note}` : ""}
              </li>
            ))}
          </ul>
        </details>
      )}
    </article>
  );
}

function ProposalFold({ d }: { d: DecisionView }) {
  return (
    <details className="dec-fold">
      <summary>Evidence, costs, risks, alternatives</summary>
      <div className="dec-box">
        {d.recommendation && (
          <p>
            <b>Recommendation.</b> {d.recommendation}
          </p>
        )}
        {d.costs.length > 0 && (
          <table className="dec-table">
            <thead>
              <tr>
                <th>Item</th>
                <th>Value</th>
                <th>Basis</th>
              </tr>
            </thead>
            <tbody>
              {d.costs.map((c, i) => (
                <tr key={i}>
                  <td>{c.label}</td>
                  <td>{c.value == null ? "Unknown" : `${c.value}${c.unit ? ` ${c.unit}` : ""}`}</td>
                  <td>
                    <span className={`chip basis-${c.basis}`}>{c.basis.replace("_", " ")}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {d.risks.length > 0 && <p><b>Risks.</b> {d.risks.map((r) => `${r.risk} (${r.mitigation})`).join(" · ")}</p>}
        {d.alternatives.length > 0 && <p><b>Alternatives.</b> {d.alternatives.map((a) => `${a.label}: ${a.why_not}`).join(" · ")}</p>}
        {d.evidence.length > 0 && <p><b>Evidence.</b> {d.evidence.map((e) => e.ref).join(" · ")}</p>}
        {d.successCriteria.length > 0 && <p><b>Success means.</b> {d.successCriteria.join(" · ")}</p>}
        {d.expiresAt && <p className="muted">Expires {formatDateTime(d.expiresAt)}.</p>}
      </div>
    </details>
  );
}

function Controls({ d, busy, run }: { d: DecisionView; busy: boolean; run: Run }) {
  const [form, setForm] = useState<null | "conditions" | "revision" | "defer" | "reject" | "cancel">(null);
  const [text, setText] = useState("");
  const [cap, setCap] = useState("");
  const [days, setDays] = useState(3);
  const go = (v: VerdictBody, done: string) => run(() => decideOn(d.id, v), done);
  const needNote = form === "revision";
  return (
    <div className="dec-ctrl">
      <div className="dec-btns">
        <button className="btn small primary" disabled={busy} onClick={() => go({ verdict: "approve" }, `${d.code} approved. Its action is ready to send.`)}>
          Approve
        </button>
        <button className="btn small" disabled={busy} onClick={() => setForm("conditions")}>Approve with conditions</button>
        <button className="btn small" disabled={busy} onClick={() => setForm("revision")}>Ask for changes</button>
        <button className="btn small" disabled={busy} onClick={() => setForm("defer")}>Defer</button>
        <button className="btn small" disabled={busy} onClick={() => setForm("reject")}>Reject</button>
        <button className="btn small" disabled={busy} onClick={() => setForm("cancel")}>Cancel</button>
      </div>
      {form && (
        <form
          className="dec-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (form === "conditions") go({ verdict: "approve_with_conditions", conditions: { note: text, ...(cap.trim() ? { maxCostUsd: Number(cap) } : {}) } }, `${d.code} approved with your conditions.`);
            if (form === "revision") go({ verdict: "request_revision", note: text }, `${d.code} sent back for changes.`);
            if (form === "defer") go({ verdict: "defer", deferDays: days, note: text || undefined }, `${d.code} deferred ${days} days.`);
            if (form === "reject") go({ verdict: "reject", note: text || undefined }, `${d.code} rejected.`);
            if (form === "cancel") go({ verdict: "cancel", note: text || undefined }, `${d.code} cancelled.`);
            setForm(null);
          }}
        >
          <label>
            {form === "conditions" ? "Your conditions" : needNote ? "What should change" : "Note (optional)"}
            <textarea value={text} onChange={(e) => setText(e.target.value)} required={needNote || form === "conditions"} maxLength={1000} rows={2} />
          </label>
          {form === "conditions" && (
            <label>
              Lower the spend cap to (optional, at most ${d.maxCostUsd.toFixed(2)})
              <input type="number" min={0} max={d.maxCostUsd} step={0.01} value={cap} onChange={(e) => setCap(e.target.value)} />
            </label>
          )}
          {form === "defer" && (
            <label>
              Days
              <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
                {[1, 3, 7, 14].map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </label>
          )}
          <div className="dec-btns">
            <button className="btn small primary" disabled={busy} type="submit">Confirm</button>
            <button className="btn small" type="button" onClick={() => setForm(null)}>Back</button>
          </div>
        </form>
      )}
    </div>
  );
}

function CancelOnly({ d, busy, run }: { d: DecisionView; busy: boolean; run: Run }) {
  return (
    <div className="dec-btns">
      <button className="btn small" disabled={busy} onClick={() => run(() => decideOn(d.id, { verdict: "cancel", note: "Cancelled after approval" }), `${d.code} cancelled; actions not yet sent are cancelled too.`)}>
        Cancel before anything is sent
      </button>
    </div>
  );
}

function SendBox({ detail, busy, run }: { detail: DecisionDetail; busy: boolean; run: Run }) {
  const next = liveActions(detail).find((a) => a.state === "authorized");
  const [content, setContent] = useState("");
  const [prBody, setPrBody] = useState("");
  const [hash, setHash] = useState<string | null>(null);
  if (!next) return null;
  const approved = String(next.params.content_sha256 ?? "");
  const matches = hash != null && hash === approved;
  return (
    <div className="dec-box dec-send">
      <p>
        <b>{actionSummary(next)}</b>
      </p>
      <label>
        The page you approved (paste it)
        <textarea
          rows={4}
          value={content}
          onChange={(e) => {
            setContent(e.target.value);
            pageHash(e.target.value).then(setHash, () => setHash(null));
          }}
        />
      </label>
      <p className={`small ${matches ? "ok" : "muted"}`}>
        {!content ? `Approved page sha-256 ${approved.slice(0, 4)}…${approved.slice(-4)}.` : matches ? `Page sha-256 ${approved.slice(0, 4)}…${approved.slice(-4)} matches what you approved.` : "This isn't the page you approved; the site will refuse it."}
      </p>
      <label>
        Pull request description (optional)
        <textarea rows={2} value={prBody} maxLength={4000} onChange={(e) => setPrBody(e.target.value)} />
      </label>
      <div className="dec-btns">
        <button className="btn small primary" disabled={busy || !matches} onClick={() => run(() => sendOnce(detail.decision.id, next.key, content, prBody), "Sent once. Atlas will check GitHub when n8n reports back.")}>
          Send once
        </button>
      </div>
    </div>
  );
}


