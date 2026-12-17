import { useState } from "react";
import { changeGoalStatus, confirmGoal, recordMeasurement, rewordGoal } from "../../strategy/client";
import type { StrategySeed } from "../../strategy/seeds";
import type { StatusAction } from "../../strategy/stored";

// Khaneil's controls for one goal (Phase 3): confirm a draft with his own wording, target, baseline,
// date and budget; pause, resume, mark achieved, drop or archive; record a verified measurement.
// Only on the signed-in web page; everywhere else the page says where to make the change.

export interface EditContext {
  canEdit: boolean;
  /** Re-reads the stored goals after a change. */
  onSaved: () => void;
}

const numberOrNull = (s: string): number | null | "bad" => {
  if (!s.trim()) return null;
  const n = Number(s.replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? n : "bad";
};

function useSave(onSaved: () => void) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async (fn: () => Promise<{ ok: boolean; message: string }>) => {
    setBusy(true);
    setNote(null);
    const r = await fn();
    setBusy(false);
    setNote({ ok: r.ok, text: r.message });
    if (r.ok) onSaved();
  };
  return { busy, note, run };
}

function Note({ note }: { note: { ok: boolean; text: string } | null }) {
  return note ? <p className={`ls-note ${note.ok ? "ok" : "bad"}`} role="status">{note.text}</p> : null;
}

export function ConfirmForm({ goal, edit }: { goal: StrategySeed; edit: EditContext }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(goal.title);
  const [description, setDescription] = useState(goal.description);
  const [targetDate, setTargetDate] = useState("");
  const [target, setTarget] = useState(goal.targetValue === null ? "" : String(goal.targetValue));
  const [baseline, setBaseline] = useState("");
  const [budget, setBudget] = useState("");
  const { busy, note, run } = useSave(edit.onSaved);
  const structure = goal.level === "vision" || goal.level === "domain";
  // A confirmed goal keeps its stored target, date and budget; "Edit wording" changes only the words.
  const rewording = !structure && goal.status !== "proposed";
  if (!edit.canEdit) return <p className="cc-meta ls-edit-where">Confirm and edit goals on the signed-in Atlas web page.</p>;
  if (!open)
    return (
      <button type="button" className="cc-link" onClick={() => setOpen(true)}>
        {goal.status === "proposed" ? (structure ? "Write and confirm" : "Review and confirm") : "Edit wording"}
      </button>
    );
  const submit = () => {
    if (rewording) {
      if (!title.trim()) return void run(async () => ({ ok: false, message: "Enter a title." }));
      return void run(() => rewordGoal(goal.code, { title: title.trim(), description: description.trim() || null }));
    }
    const t = numberOrNull(target);
    const b = numberOrNull(baseline);
    const u = numberOrNull(budget);
    if (t === "bad" || b === "bad" || u === "bad") return void run(async () => ({ ok: false, message: "Numbers only, for example 1500 or 1500.50." }));
    const body = structure
      ? { title: title.trim() || null, description: description.trim() || null }
      : { title: title.trim() || null, description: description.trim() || null, targetDate: targetDate || null, targetValue: goal.metricUnit ? t : undefined, baselineValue: goal.metricUnit ? b : undefined, budgetUsd: u };
    void run(() => confirmGoal(goal.code, body as never));
  };
  const unit = goal.metricUnit === "usd" ? "USD" : goal.metricUnit;
  return (
    <form className="ls-form" onSubmit={(e) => (e.preventDefault(), submit())} aria-label={`${rewording ? "Edit" : "Confirm"} ${goal.code}`}>
      <label>Title<input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} /></label>
      <label>Description<textarea value={description} maxLength={4000} rows={3} onChange={(e) => setDescription(e.target.value)} /></label>
      {!structure && !rewording && (
        <div className="ls-form-row">
          <label>Target date<input type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} /></label>
          {goal.metricUnit && <label>Target ({unit})<input inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} /></label>}
          {goal.metricUnit && <label>Baseline today ({unit})<input inputMode="decimal" value={baseline} onChange={(e) => setBaseline(e.target.value)} placeholder="Optional" /></label>}
          <label>Approved budget (USD)<input inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="Optional, $0 to $10,000" /></label>
        </div>
      )}
      {goal.sensitivity !== "standard" && <p className="cc-meta">Private: stored in your database only, never in Atlas's public code, and no agent can read it.</p>}
      <div className="ls-form-actions">
        <button type="submit" className="ls-btn" disabled={busy}>{busy ? "Saving…" : goal.status === "proposed" ? "Confirm" : "Save"}</button>
        <button type="button" className="cc-link" onClick={() => setOpen(false)}>Cancel</button>
      </div>
      <Note note={note} />
    </form>
  );
}

const ACTIONS: Record<string, { to: StatusAction; label: string }[]> = {
  active: [
    { to: "paused", label: "Pause" },
    { to: "achieved", label: "Mark achieved" },
    { to: "dropped", label: "Drop" },
  ],
  paused: [
    { to: "active", label: "Resume" },
    { to: "dropped", label: "Drop" },
  ],
  achieved: [{ to: "archived", label: "Archive" }],
  dropped: [{ to: "archived", label: "Archive" }],
};

export function StatusActions({ goal, edit }: { goal: StrategySeed; edit: EditContext }) {
  const { busy, note, run } = useSave(edit.onSaved);
  const actions = ACTIONS[goal.status] ?? [];
  if (!edit.canEdit || !actions.length || goal.status === "proposed") return null;
  return (
    <div className="ls-actions">
      {actions.map((a) => (
        <button key={a.to} type="button" className="ls-btn ghost" disabled={busy} onClick={() => void run(() => changeGoalStatus(goal.code, a.to))}>{a.label}</button>
      ))}
      <Note note={note} />
    </div>
  );
}

export function MeasurementForm({ goal, edit }: { goal: StrategySeed; edit: EditContext }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [source, setSource] = useState("");
  const [evidence, setEvidence] = useState("");
  const { busy, note, run } = useSave(edit.onSaved);
  if (!edit.canEdit || !goal.metricUnit || goal.status === "proposed") return null;
  if (!open) return <button type="button" className="cc-link" onClick={() => setOpen(true)}>Record a verified number</button>;
  const submit = () => {
    const v = numberOrNull(value);
    if (v === null || v === "bad") return void run(async () => ({ ok: false, message: "Enter the number." }));
    void run(() => recordMeasurement(goal.code, { value: v, measuredAt: new Date().toISOString(), source: source.trim(), evidenceUrl: evidence.trim() || null }));
  };
  return (
    <form className="ls-form" onSubmit={(e) => (e.preventDefault(), submit())} aria-label={`Record a measurement for ${goal.code}`}>
      <div className="ls-form-row">
        <label>Value ({goal.metricUnit === "usd" ? "USD" : goal.metricUnit})<input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} /></label>
        <label>Where it comes from<input value={source} maxLength={300} onChange={(e) => setSource(e.target.value)} placeholder="Bank statement, Stripe payouts…" /></label>
        <label>Evidence link<input type="url" value={evidence} onChange={(e) => setEvidence(e.target.value)} placeholder="Optional https link" /></label>
      </div>
      <div className="ls-form-actions">
        <button type="submit" className="ls-btn" disabled={busy}>{busy ? "Saving…" : "Record"}</button>
        <button type="button" className="cc-link" onClick={() => setOpen(false)}>Cancel</button>
      </div>
      <Note note={note} />
    </form>
  );
}
