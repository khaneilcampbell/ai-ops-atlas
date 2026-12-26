import { useMemo, useState } from "react";
import { createObjective } from "../../strategy/client";
import { LIFE_DOMAINS } from "../../strategy/domains";
import { domainSensitivity, MAX_GOAL_BUDGET_USD, nextObjectiveCode, PRIORITIES, type CreateInput } from "../../strategy/stored";
import type { StrategySeed } from "../../strategy/seeds";
import { METRIC_UNITS, type LifeDomainId, type MetricUnit, type ProgressMethod, type StrategyPriority } from "../../strategy/types";
import { objectiveSuggestions, type Suggestion } from "../../strategy/suggestions";
import { guessObjective, type AutofillGuess } from "../../strategy/autofill";
import { useMissions } from "../../missions/client";
import type { EditContext } from "./GoalEditor";
import { requestStrategyGoal } from "./openPage";

// "New objective" in Compass (2026-12-26, design A): one form above the objective list, opened from
// the Compass header and from Business > Goals. Saving stores an active objective with the next LS
// code in Khaneil's database (server/data/strategy.ts); its wording never goes into Atlas's code, no
// agent is named as its owner, and nothing starts until he plans a mission for it.

const DONE_WHEN_OPTIONS: { id: ProgressMethod; label: string; hint: string }[] = [
  { id: "verified_measurement", label: "A number I'll record", hint: "Target, baseline today, unit" },
  { id: "milestones", label: "Milestones", hint: "Done when every step is ticked" },
  { id: "owner_confirmation", label: "I'll confirm it", hint: "No number; you mark it achieved" },
];

const UNIT_LABEL: Record<MetricUnit, string> = { usd: "US dollars", count: "count", hours: "hours", percent: "percent" };
const shortArea = (label: string) => label.split(" & ")[0];

const number = (s: string): number | null | "bad" => {
  if (!s.trim()) return null;
  const n = Number(s.replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? n : "bad";
};

/** Who can read a new objective in this area, in plain words, from the area's default sensitivity. */
export function audienceLine(domain: LifeDomainId): string {
  const area = shortArea(LIFE_DOMAINS.find((d) => d.id === domain)?.label ?? domain);
  return domainSensitivity(domain) === "standard" ? `You, and agents working in ${area}, can read it.` : "Private: only you can read it. No agent can.";
}

export interface NewObjectiveProps {
  seeds: readonly StrategySeed[];
  edit: EditContext;
  domain: LifeDomainId;
  /** True when the area came from where the form was opened (Business > Goals), so autofill keeps it. */
  areaPicked?: boolean;
  onClose: () => void;
  /** After a save: the code it was stored as, and whether Khaneil asked to plan a mission next. */
  onCreated: (code: string, plan: boolean) => void;
}

type Field = "domain" | "method" | "unit" | "target" | "priority";

export function NewObjectiveForm({ seeds, edit, domain: firstDomain, areaPicked = false, onClose, onCreated }: NewObjectiveProps) {
  const [domain, setDomain] = useState<LifeDomainId>(firstDomain);
  const [title, setTitle] = useState("");
  const [why, setWhy] = useState("");
  const [method, setMethod] = useState<ProgressMethod>("verified_measurement");
  const [target, setTarget] = useState("");
  const [unit, setUnit] = useState<MetricUnit>("count");
  const [baseline, setBaseline] = useState("");
  const [date, setDate] = useState("");
  const [priority, setPriority] = useState<StrategyPriority>("medium");
  const [budget, setBudget] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const code = useMemo(() => nextObjectiveCode(seeds.map((s) => s.code)), [seeds]);
  const measured = method === "verified_measurement";
  const { data } = useMissions();
  const missions = useMemo(() => (data.state === "ready" ? data.value.missions : []), [data]);
  // Fields Khaneil set by hand; autofill never changes those.
  const [touched, setTouched] = useState<ReadonlySet<Field>>(() => new Set<Field>(areaPicked ? ["domain"] : []));
  const touch = (f: Field) => setTouched((t) => new Set(t).add(f));
  const [guess, setGuess] = useState<AutofillGuess | null>(null);
  const typeTitle = (v: string) => {
    setTitle(v);
    setUsed(null);
    const g = guessObjective(v, seeds);
    setGuess(g);
    if (!g) return;
    if (!touched.has("method")) setMethod(g.progressMethod);
    if (g.metricUnit && !touched.has("unit")) setUnit(g.metricUnit);
    if (!touched.has("target")) setTarget(g.targetValue === null ? "" : String(g.targetValue));
    if (g.priority && !touched.has("priority")) setPriority(g.priority);
    if (g.domain && !touched.has("domain")) setDomain(g.domain);
  };
  const suggestions = useMemo(() => objectiveSuggestions(domain, seeds, missions), [domain, seeds, missions]);
  const [used, setUsed] = useState<string | null>(null);
  const use = (s: Suggestion) => {
    if (!s.fill) {
      // A draft is confirmed on its own row, not created again.
      if (s.ref) requestStrategyGoal(s.ref);
      return onClose();
    }
    setUsed(s.id);
    setGuess(null);
    setTitle(s.fill.title);
    setWhy(s.fill.description ?? "");
    setMethod(s.fill.progressMethod);
    if (s.fill.metricUnit) setUnit(s.fill.metricUnit);
    setTarget(s.fill.targetValue === null ? "" : String(s.fill.targetValue));
    setBaseline("");
    setError(null);
  };

  if (!edit.canEdit)
    return (
      <section className="cc-card ls-new" aria-label="New objective">
        <h2 className="ls-new-title">New objective</h2>
        <p className="cc-meta">Create objectives in the Atlas Mac app or on the signed-in Atlas web page, once your goals have loaded.</p>
        <button type="button" className="cc-link" onClick={onClose}>Close</button>
      </section>
    );

  const submit = async (plan: boolean) => {
    const t = number(target);
    const b = number(baseline);
    const u = number(budget);
    if (t === "bad" || b === "bad" || u === "bad") return setError("Numbers only, for example 3 or 1500.50.");
    if (title.trim().length < 3) return setError("Write the objective (at least 3 characters).");
    if (measured && t === null) return setError("A measured objective needs a target.");
    const body: CreateInput = {
      domain,
      title: title.trim(),
      description: why.trim() || null,
      priority,
      progressMethod: method,
      metricUnit: measured ? unit : null,
      targetValue: measured ? t : null,
      baselineValue: measured ? b : null,
      targetDate: date || null,
      budgetUsd: u,
    };
    setBusy(true);
    setError(null);
    const r = await createObjective(body);
    setBusy(false);
    if (!r.ok) return setError(r.message);
    edit.onSaved();
    onCreated(r.code, plan);
  };

  return (
    <form className="cc-card ls-new" aria-label="New objective" onSubmit={(e) => (e.preventDefault(), void submit(false))}>
      <div className="ls-new-head">
        <h2 className="ls-new-title">New objective</h2>
        <span className="cc-meta">{code ? <>Will be saved as <span className="ls-code">{code}</span> · active as soon as you create it</> : "Every objective code is in use."}</span>
      </div>
      <fieldset className="ls-new-field">
        <legend>Area</legend>
        <div className="ls-chips">
          {LIFE_DOMAINS.map((d) => (
            <button key={d.id} type="button" className={`ls-chip${d.id === domain ? " on" : ""}`} aria-pressed={d.id === domain} onClick={() => (setDomain(d.id), setUsed(null), touch("domain"))}>{shortArea(d.label)}</button>
          ))}
        </div>
      </fieldset>
      {suggestions.length > 0 && (
        <section className="ls-new-field" aria-label={`Suggestions for ${shortArea(LIFE_DOMAINS.find((d) => d.id === domain)?.label ?? domain)}`}>
          <div className="ls-sug-head">
            <span>Start from what Atlas already knows about {shortArea(LIFE_DOMAINS.find((d) => d.id === domain)?.label ?? domain)}</span>
            <span className="cc-meta">From your records, no AI</span>
          </div>
          <ul className="ls-sugs">
            {suggestions.map((s) => (
              <li key={s.id}>
                <button type="button" className={`ls-sug${used === s.id ? " on" : ""}`} aria-pressed={used === s.id} onClick={() => use(s)}>
                  <b>{s.title}</b>
                  <span>{s.doneWhen}</span>
                  <small>{s.ref && <span className="ls-code">{s.ref}</span>} {s.source}</small>
                  <span className="ls-sug-use">{s.fill ? (used === s.id ? "Filled in below" : "Use this ›") : "Go to it ›"}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="ls-form-row ls-new-two">
        <label>Objective<input value={title} maxLength={200} onChange={(e) => typeTitle(e.target.value)} placeholder="Write your own, or use a suggestion" required /></label>
        <label>Why it matters (optional)<input value={why} maxLength={4000} onChange={(e) => setWhy(e.target.value)} placeholder="One line, for you and for the agents in this area" /></label>
      </div>
      {guess && (
        <p className="ls-autofill" role="status">
          <b>Filled in for you.</b> {guess.reason} Change anything; Atlas won't overwrite what you set.
        </p>
      )}
      <fieldset className="ls-new-field">
        <legend>How you'll know it's done</legend>
        <div className="ls-done-when">
          {DONE_WHEN_OPTIONS.map((o) => (
            <button key={o.id} type="button" className={`ls-option${o.id === method ? " on" : ""}`} aria-pressed={o.id === method} onClick={() => (setMethod(o.id), touch("method"))}>
              {o.label}
              <small>{o.hint}</small>
            </button>
          ))}
        </div>
      </fieldset>
      <div className="ls-form-row">
        {measured && <label>Target<input inputMode="decimal" value={target} onChange={(e) => (setTarget(e.target.value), touch("target"))} placeholder="3" /></label>}
        {measured && (
          <label>Unit
            <select value={unit} onChange={(e) => (setUnit(e.target.value as MetricUnit), touch("unit"))}>{METRIC_UNITS.map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}</select>
          </label>
        )}
        {measured && <label>Baseline today (optional)<input inputMode="decimal" value={baseline} onChange={(e) => setBaseline(e.target.value)} placeholder="0" /></label>}
        <label>By when (optional)<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label>Priority
          <select value={priority} onChange={(e) => (setPriority(e.target.value as StrategyPriority), touch("priority"))}>{PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}</select>
        </label>
      </div>
      <div className="ls-form-row ls-new-two">
        <label>Approved budget (optional)<input inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder={`$0 to $${MAX_GOAL_BUDGET_USD.toLocaleString("en-US")}; missions for it can't spend more`} /></label>
        <div className="ls-new-audience">
          <span>Who may see it</span>
          <p>{audienceLine(domain)}</p>
        </div>
      </div>
      <div className="ls-form-actions">
        <button type="submit" className="ls-btn" disabled={busy || !code}>{busy ? "Creating…" : "Create objective"}</button>
        <button type="button" className="ls-btn ghost" disabled={busy || !code} onClick={() => void submit(true)}>Create and plan a mission</button>
        <button type="button" className="cc-link" onClick={onClose}>Cancel</button>
        <span className="cc-meta ls-new-private">Wording stays in your Atlas database, never in Atlas's code.</span>
      </div>
      {error && <p className="ls-note bad" role="alert">{error}</p>}
    </form>
  );
}
