import { useState } from "react";
import { CHOICE_LABEL, FBA_CHECKLIST, FBA_PILOT, FRESHNESS_DAYS, KIND_LABEL, PILOT_TASKS, STATUS_LABEL, addEvidence, candidateStatus, decisionBrief, draftCandidate, parseCount, parseFigure, recordDecision, setReview, type Contribution, type Freshness } from "../../business/fbaPilot";
import { money } from "../../business/revenue";
import { businessStore } from "../../business/store";
import type { BusinessData, FbaCandidate, FbaDecisionChoice, FbaEvidenceKind, FbaFigure, FbaReview, Provenance } from "../../business/types";
import { isTauri } from "../../lib/env";
import { dayKey, formatDay } from "../../lib/timezone";
import { ErrorLine, Field, ME, nowIso, pct, ProvChip } from "./parts";

// The Amazon FBA pilot on Business > Products, in the Journey layout: three plain answers, then
// numbered steps with the details folded. Manual only; records stay in this device's business store.

const usd = (f: FbaFigure) => (f.cents === null ? "Unknown" : `${money(f.cents, "USD")}${f.basis === "estimate" ? " (estimate)" : " (quoted)"}`);
const fresh = (f: Freshness) => (f.state === "current" ? `current, ${f.ageDays} d old` : f.state === "stale" ? `stale, ${f.ageDays} d old` : f.state === "undated" ? "undated" : "future date");
const STATUS_TONE: Record<FbaReview, string> = { research: "warn", ready: "ok", pass: "" };

export function contributionText(c: Contribution): string {
  if (c.cents === null) return `Unknown (missing ${c.missing.join(", ")})`;
  return `${money(c.cents, "USD")} per unit${c.estimate ? ", estimate" : ""}${c.margin !== null ? ` · ${pct(c.margin)} of price` : ""}${c.roi !== null ? ` · ${pct(c.roi)} on landed cost` : ""}`;
}

export function FbaPilot({ data, provenance }: { data: BusinessData; provenance: Provenance }) {
  const today = dayKey(Date.now());
  const candidates = data.fbaCandidates.filter((c) => c.provenance === provenance);
  const decisions = data.fbaDecisions.filter((d) => d.provenance === provenance).sort((a, b) => b.decidedAt.localeCompare(a.decidedAt));
  const brief = decisionBrief(candidates, today);
  const latest = decisions[0];
  const scope = isTauri() ? "Saved on this Mac only" : "Saved in this browser only";

  return (
    <section className="card card-pad fba-pilot" aria-label="Amazon FBA pilot">
      <div className="eyebrow">Benjaire private label · Amazon FBA pilot <ProvChip p={provenance} /></div>
      <h2 className="fba-title">{FBA_PILOT.objective}</h2>
      <p className="muted small">{scope} · not synced. Manual only: Atlas doesn't collect data, contact suppliers, order or list anything.</p>

      <div className="fba-answers">
        <div className="card tile biz-tile"><div className="eyebrow">Who decides</div><div className="num">{FBA_PILOT.decisionOwner}</div><div className="sub">Decision owner · linked objective {FBA_PILOT.linkedObjective}</div></div>
        <div className={`card tile biz-tile ${brief.ready.length ? "ok" : ""}`}><div className="eyebrow">Ready for sample review</div><div className="num">{brief.ready.length ? brief.ready.map((c) => c.name).join(", ") : "None yet"}</div><div className="sub">{candidates.length} of {FBA_PILOT.maxCandidates} candidates shortlisted</div></div>
        <div className="card tile biz-tile"><div className="eyebrow">Decision</div><div className="num">{latest ? `${CHOICE_LABEL[latest.choice]}` : "Not recorded"}</div><div className="sub">{latest ? `${latest.candidateName} · ${formatDay(latest.decidedAt)}` : "You record it in step 3"}</div></div>
      </div>

      <ol className="fba-steps">
        <li>
          <h3>Shortlist up to {FBA_PILOT.maxCandidates} candidates</h3>
          {candidates.length === 0 && <p className="muted small">The shortlist is empty. Add each candidate by hand; old product plans and 2021 research exports are not used.</p>}
          {candidates.map((c) => <CandidateCard key={c.id} c={c} today={today} />)}
          {candidates.length < FBA_PILOT.maxCandidates && <NewCandidate data={data} provenance={provenance} />}
        </li>
        <li>
          <h3>Check each candidate against the evidence rule</h3>
          <div className="task-callout fba-rule">
            <b>Freshness rule: demand and competition evidence counts for {FRESHNESS_DAYS} days after the date you observed it.</b>
            <span>A candidate can be Ready for sample review only with a niche, a differentiation, at least one current, sourced demand item and one competition item, and a known selling price, landed cost, Amazon fees and ad cost. Missing, undated or stale evidence keeps it in Research needed, even if you marked it ready earlier. Supplier quote and minimum order are shown when you have them.</span>
          </div>
          {brief.rows.length ? (
            <ul className="biz-list">{brief.rows.map((r) => <li key={r.candidate.id}><b>{r.candidate.name}</b> <span className={`chip ${STATUS_TONE[r.status]}`}>{STATUS_LABEL[r.status]}</span> {r.gaps.length ? <span className="muted small">{r.gaps.join(" ")}</span> : <span className="muted small">Evidence rule passes.</span>}</li>)}</ul>
          ) : <p className="muted small">Nothing to check yet.</p>}
        </li>
        <li>
          <h3>Review the decision brief and record your decision</h3>
          <Brief rows={brief.rows} />
          <DecisionForm candidates={candidates} today={today} provenance={provenance} />
          {decisions.length > 0 && (
            <details className="fba-fold">
              <summary>Decision history ({decisions.length})</summary>
              <ol className="task-events">{decisions.map((d) => <li key={d.id}><b>{CHOICE_LABEL[d.choice]}</b> · {d.candidateName} · {d.contributionCents === null ? "contribution unknown" : `${money(d.contributionCents, "USD")} per unit (estimate at the time)`} <span className="muted small">{formatDay(d.decidedAt)} · {d.decidedBy.name}</span><div className="small">{d.rationale}</div></li>)}</ol>
            </details>
          )}
        </li>
      </ol>

      <details className="fba-fold">
        <summary>Planning reference: FBA launch checklist ({FBA_CHECKLIST.reduce((n, p) => n + p.tasks.length, 0)} tasks, {FBA_CHECKLIST.length} phases)</summary>
        <p className="muted small">From Benjaire's planning tracker. Its status and notes were never filled in, so progress is unknown, not zero. This pilot covers {PILOT_TASKS.join(" and ")}.</p>
        <div className="fba-checklist">{FBA_CHECKLIST.map((p) => <div key={p.phase}><b className="small">{p.phase}</b><ul className="biz-list">{p.tasks.map((t) => <li key={t} className="small">{t} <span className="muted">· {PILOT_TASKS.includes(t) ? "this pilot" : "not recorded"}</span></li>)}</ul></div>)}</div>
      </details>
    </section>
  );
}

function NewCandidate({ data, provenance }: { data: BusinessData; provenance: Provenance }) {
  const [name, setName] = useState("");
  const [niche, setNiche] = useState("");
  const [diff, setDiff] = useState("");
  const [error, setError] = useState<string | null>(null);
  const add = () => {
    const r = draftCandidate({ name, niche, differentiation: diff, provenance }, data.fbaCandidates, ME, nowIso());
    if (!r.ok) return setError(r.error);
    const s = businessStore().create("fbaCandidates", r.value);
    if (!s.ok) return setError(s.error);
    setName(""); setNiche(""); setDiff(""); setError(null);
  };
  return (
    <div className="fba-new">
      <div className="task-row">
        <Field label="Candidate"><input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="e.g. Silicone cable organiser" /></Field>
        <Field label="Niche"><input value={niche} onChange={(e) => setNiche(e.target.value)} maxLength={160} /></Field>
      </div>
      <Field label="Proposed differentiation"><input value={diff} onChange={(e) => setDiff(e.target.value)} maxLength={300} /></Field>
      <ErrorLine error={error} />
      <button className="btn primary" onClick={add}>Add to shortlist</button>
    </div>
  );
}

const FIGURES = [
  ["sellingPrice", "Estimated selling price"],
  ["supplierQuote", "Supplier quote per unit"],
  ["landedCost", "Estimated landed cost per unit"],
  ["amazonFees", "Amazon fees per unit"],
  ["adCost", "Ad cost per unit"],
] as const;
type FigureKey = (typeof FIGURES)[number][0];

function CandidateCard({ c, today }: { c: FbaCandidate; today: string }) {
  const [error, setError] = useState<string | null>(null);
  const save = (next: FbaCandidate) => { const r = businessStore().put("fbaCandidates", next, c.rev); setError(r.ok ? null : r.error); return r.ok; };
  const status = candidateStatus(c, today);
  const review = (to: FbaReview) => { const r = setReview(c, to, ME, today, nowIso()); if (!r.ok) return setError(r.error); save(r.value); };
  return (
    <details className="fba-candidate card card-pad">
      <summary><b>{c.name}</b> <span className={`chip ${STATUS_TONE[status]}`}>{STATUS_LABEL[status]}</span> <span className="muted small">{c.niche || "Niche missing"} · {c.evidence.length} evidence · {c.openQuestions.length} open question{c.openQuestions.length === 1 ? "" : "s"}</span></summary>
      <dl className="biz-dl">
        <dt>Niche</dt><dd>{c.niche || "Unknown"}</dd>
        <dt>Differentiation</dt><dd>{c.differentiation || "Unknown"}</dd>
      </dl>
      <EvidenceBlock c={c} today={today} save={save} setError={setError} />
      <Figures c={c} save={save} setError={setError} />
      <Questions c={c} save={save} />
      <div className="task-actions">
        <span className="small">Your review:</span>
        {(["research", "ready", "pass"] as const).map((r) => <button key={r} className={`btn small${c.review === r ? " primary" : ""}`} aria-pressed={c.review === r} onClick={() => review(r)}>{STATUS_LABEL[r]}</button>)}
        <button className="text-btn" onClick={() => { const r = businessStore().remove("fbaCandidates", c.id); setError(r.ok ? null : r.error); }}>Remove</button>
      </div>
      {c.review === "ready" && status !== "ready" && <p className="small task-error">Marked ready, but the evidence rule no longer passes, so it shows as Research needed.</p>}
      <ErrorLine error={error} />
    </details>
  );
}

type Saver = { c: FbaCandidate; save: (n: FbaCandidate) => boolean; setError: (e: string | null) => void };

function EvidenceBlock({ c, today, save, setError }: Saver & { today: string }) {
  const [kind, setKind] = useState<FbaEvidenceKind>("demand");
  const [summary, setSummary] = useState("");
  const [source, setSource] = useState("");
  const [on, setOn] = useState(today);
  const add = () => {
    const r = addEvidence(c, { kind, summary, source, observedOn: on }, nowIso());
    if (!r.ok) return setError(r.error);
    if (save(r.value)) { setSummary(""); setSource(""); }
  };
  const rows = decisionBrief([c], today).rows[0].evidence;
  return (
    <section>
      <div className="section-title">Demand and competition evidence</div>
      {rows.length ? <ul className="biz-list">{rows.map((e) => <li key={e.id}><b>{KIND_LABEL[e.kind]}</b>: {e.summary} <span className="muted small">· {e.source || "no source"} · {e.observedOn ?? "no date"} ({fresh(e.freshness)})</span> <button className="text-btn small" onClick={() => save({ ...c, evidence: c.evidence.filter((x) => x.id !== e.id), updatedAt: nowIso() })}>Remove</button></li>)}</ul> : <p className="muted small">No evidence yet.</p>}
      <div className="task-row">
        <Field label="Kind"><select value={kind} onChange={(e) => setKind(e.target.value as FbaEvidenceKind)}><option value="demand">Demand</option><option value="competition">Competition</option></select></Field>
        <Field label="Observed on"><input type="date" value={on} max={today} onChange={(e) => setOn(e.target.value)} /></Field>
      </div>
      <Field label="What it shows"><input value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={300} placeholder="e.g. Top 10 listings average 900 reviews" /></Field>
      <Field label="Source" hint="Where it can be checked, e.g. a tool, search or page"><input value={source} onChange={(e) => setSource(e.target.value)} maxLength={200} /></Field>
      <button className="btn" onClick={add}>Add evidence</button>
    </section>
  );
}

function Figures({ c, save, setError }: Saver) {
  const init = () => Object.fromEntries(FIGURES.map(([k]) => [k, c[k].cents === null ? "" : (c[k].cents! / 100).toFixed(2)])) as Record<FigureKey, string>;
  const [text, setText] = useState(init);
  const [basis, setBasis] = useState(() => Object.fromEntries(FIGURES.map(([k]) => [k, c[k].basis])) as Record<FigureKey, FbaFigure["basis"]>);
  const [moq, setMoq] = useState(c.moq === null ? "" : String(c.moq));
  const [ads, setAds] = useState(c.adAssumption);
  const submit = () => {
    const next = { ...c, adAssumption: ads.trim(), updatedAt: nowIso() };
    for (const [k] of FIGURES) {
      const r = parseFigure(text[k], basis[k]);
      if (!r.ok) return setError(r.error);
      next[k] = r.value;
    }
    const m = parseCount(moq);
    if (!m.ok) return setError(m.error);
    next.moq = m.value;
    save(next);
  };
  return (
    <section>
      <div className="section-title">Costs per unit (USD) · blank means unknown</div>
      <div className="fba-figures">
        {FIGURES.map(([k, label]) => (
          <Field key={k} label={label}>
            <span className="fba-figure"><input inputMode="decimal" value={text[k]} onChange={(e) => setText({ ...text, [k]: e.target.value })} placeholder="Unknown" aria-label={label} /><select value={basis[k]} onChange={(e) => setBasis({ ...basis, [k]: e.target.value as FbaFigure["basis"] })} aria-label={`${label} basis`}><option value="estimate">Estimate</option><option value="quoted">Quoted</option></select></span>
          </Field>
        ))}
        <Field label="Minimum order quantity"><input inputMode="numeric" value={moq} onChange={(e) => setMoq(e.target.value)} placeholder="Unknown" /></Field>
      </div>
      <Field label="Ad cost assumption"><input value={ads} onChange={(e) => setAds(e.target.value)} maxLength={200} placeholder="e.g. $0.90 per click, 1 sale per 10 clicks" /></Field>
      <button className="btn" onClick={submit}>Save costs</button>
    </section>
  );
}

function Questions({ c, save }: Omit<Saver, "setError">) {
  const [v, setV] = useState("");
  return (
    <section>
      <div className="section-title">Open questions</div>
      {c.openQuestions.length ? <ul className="biz-list">{c.openQuestions.map((q, i) => <li key={i}>{q} <button className="text-btn small" onClick={() => save({ ...c, openQuestions: c.openQuestions.filter((_, j) => j !== i), updatedAt: nowIso() })}>Resolved</button></li>)}</ul> : <p className="muted small">None yet.</p>}
      <div className="task-artifact-form"><input value={v} onChange={(e) => setV(e.target.value)} maxLength={200} aria-label="New open question" placeholder="e.g. Can the supplier do custom packaging?" /><button className="btn" onClick={() => { if (v.trim() && save({ ...c, openQuestions: [...c.openQuestions, v.trim()], updatedAt: nowIso() })) setV(""); }}>Add</button></div>
    </section>
  );
}

function Brief({ rows }: { rows: ReturnType<typeof decisionBrief>["rows"] }) {
  if (!rows.length) return <p className="muted small">The brief fills in as you add candidates.</p>;
  return (
    <div className="biz-table-card">
      <table className="fba-brief">
        <thead><tr><th>Candidate</th><th>Status</th><th>Dated evidence</th><th>Price · landed · fees · ads</th><th>Contribution</th><th>Open questions</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.candidate.id}>
              <td data-label="Candidate"><b>{r.candidate.name}</b><div className="muted small">{r.candidate.niche || "Niche unknown"}</div></td>
              <td data-label="Status"><span className={`chip ${STATUS_TONE[r.status]}`}>{STATUS_LABEL[r.status]}</span></td>
              <td data-label="Dated evidence" className="small">{r.evidence.length ? r.evidence.map((e) => <div key={e.id}>{KIND_LABEL[e.kind]} · {e.observedOn ?? "undated"} · {fresh(e.freshness)}</div>) : "None"}</td>
              <td data-label="Price · landed · fees · ads" className="small">{usd(r.candidate.sellingPrice)}<br />{usd(r.candidate.landedCost)}<br />{usd(r.candidate.amazonFees)}<br />{usd(r.candidate.adCost)}{r.candidate.adAssumption && <div className="muted">{r.candidate.adAssumption}</div>}<div className="muted">Quote {usd(r.candidate.supplierQuote)} · MOQ {r.candidate.moq ?? "unknown"}</div></td>
              <td data-label="Contribution" className="small">{contributionText(r.contribution)}</td>
              <td data-label="Open questions" className="small">{r.candidate.openQuestions.length ? r.candidate.openQuestions.join(" · ") : "None"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DecisionForm({ candidates, today, provenance }: { candidates: FbaCandidate[]; today: string; provenance: Provenance }) {
  const [candidateId, setCandidateId] = useState("");
  const [choice, setChoice] = useState<FbaDecisionChoice>("investigate");
  const [why, setWhy] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const submit = () => {
    const r = recordDecision({ candidateId: candidateId || null, choice, rationale: why, provenance }, candidates, ME, today, nowIso());
    if (!r.ok) return setError(r.error);
    const s = businessStore().create("fbaDecisions", r.value);
    if (!s.ok) return setError(s.error);
    setWhy(""); setError(null); setDone(true);
  };
  return (
    <div className="fba-decide">
      <div className="section-title">Your decision</div>
      <div className="task-row">
        <Field label="Candidate"><select value={candidateId} onChange={(e) => { setCandidateId(e.target.value); setDone(false); }}><option value="">The whole shortlist</option>{candidates.map((c) => <option key={c.id} value={c.id}>{c.name} · {STATUS_LABEL[candidateStatus(c, today)]}</option>)}</select></Field>
        <Field label="Decision"><select value={choice} onChange={(e) => { setChoice(e.target.value as FbaDecisionChoice); setDone(false); }}>{(["sample", "investigate", "pass"] as const).map((x) => <option key={x} value={x}>{CHOICE_LABEL[x]}</option>)}</select></Field>
      </div>
      <Field label="Why" hint="Sample needs a candidate that is Ready for sample review. Recording orders nothing."><textarea rows={2} value={why} onChange={(e) => { setWhy(e.target.value); setDone(false); }} maxLength={1000} /></Field>
      <ErrorLine error={error} />
      <button className="btn primary" onClick={submit}>Record decision</button>
      {done && <span className="small muted" role="status"> Recorded.</span>}
    </div>
  );
}
