import { useCallback, useEffect, useMemo, useState } from "react";
import { useAtlas } from "../../state";
import { identityFor } from "../../registry/identity";
import { formatDay } from "../../lib/timezone";
import { useRefreshOnChange } from "../../entities/changes";
import { intakeRequest, MAX_EXPORT_BYTES, planExport, readExport, type ConversationPlan, type ExportRead } from "../../intelligence/exportReader";
import {
  decideIntake,
  defaultReviewDate,
  DOMAIN_LABEL,
  EPISTEMIC_LABEL,
  fetchIntake,
  intakeAnswers,
  nameableAgents,
  revokeKnowledge,
  sendForReview,
  setReaders,
  SOURCE_LABEL,
  subjectOf,
  suggestedAgents,
  type IntakeDecision,
  type IntakeState,
  type IntakeStatus,
  type KnowledgeCandidate,
} from "../../library/knowledgeReview";

// Knowledge review, inside the Library's left list. Layout A "Journey queue" (Khaneil 2026-12-15):
// three plain answers on top, then one card per screened passage with approve or reject in place.
// Import and the fuller card are layout A "Inline import" (Khaneil 2026-12-15): the export is read
// and screened on this device, every passage pre-ticked to untick, and only ticked passages are sent.
// Agent chips are suggestions, never pre-ticked: no agent reads anything Khaneil didn't tick.

const TABS: { id: IntakeStatus; label: string }[] = [
  { id: "pending", label: "Waiting" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Rejected" },
];

export function KnowledgeReview() {
  const [tab, setTab] = useState<IntakeStatus>("pending");
  const [importing, setImporting] = useState(false);
  const [data, setData] = useState<IntakeState>({ state: "loading" });
  const refresh = useCallback(() => {
    fetchIntake().then(setData);
  }, []);
  useEffect(refresh, [refresh]);
  useRefreshOnChange(["memory"], refresh);

  if (data.state !== "ready") {
    return (
      <div className="kr">
        <Intro />
        {data.state === "loading" ? <p className="lib-empty">Loading…</p> : <p className={`lib-banner ${data.state === "error" ? "bad" : "info"}`} role={data.state === "error" ? "alert" : "note"}>{data.message} {data.state === "error" && <button type="button" className="lib-link" onClick={refresh}>Try again</button>}</p>}
      </div>
    );
  }
  const a = intakeAnswers(data.value);
  const items = data.value.candidates.filter((c) => c.status === tab);
  return (
    <div className="kr">
      <Intro />
      <div className="kr-answers">
        <div><strong>{a.waiting}</strong><span>waiting for you</span></div>
        <div><strong>{a.approved}</strong><span>approved</span></div>
        <div><strong>{a.readers}</strong><span>{a.readers === 1 ? "agent can read some" : "agents can read some"}</span></div>
      </div>
      <div className="kr-bar">
        <div className="kr-tabs" role="tablist" aria-label="Knowledge by status">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? "on" : ""} onClick={() => setTab(t.id)}>
              {t.label} <span className="lib-chip-n">{data.value.counts[t.id]}</span>
            </button>
          ))}
        </div>
        {!importing && <button type="button" className="kr-import-btn" onClick={() => setImporting(true)}>Import an export</button>}
      </div>
      {importing && <ImportPanel onClose={() => setImporting(false)} onSent={() => { setTab("pending"); refresh(); }} />}
      {items.length === 0 ? (
        <p className="lib-empty">{tab === "pending" ? "Nothing waiting. Import an export to choose passages for review." : tab === "approved" ? "Nothing approved yet." : "Nothing rejected."}</p>
      ) : (
        <ul className="kr-list">
          {items.map((c) => <Card key={c.id} c={c} onDone={refresh} />)}
        </ul>
      )}
    </div>
  );
}

function Intro() {
  return <p className="lib-sub">Passages screened from your exports. Nothing reaches an agent until you approve it, and only the agents you tick can read it.</p>;
}

// ── Import (read and screened on this device) ────────────────────────────────

const SHOW = 15;

function ImportPanel({ onClose, onSent }: { onClose: () => void; onSent: () => void }) {
  const [read, setRead] = useState<ExportRead | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [includePrivate, setIncludePrivate] = useState(false);
  const [picked, setPicked] = useState<Record<string, number[]>>({});
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; message: string } | null>(null);
  const plans = useMemo(() => (read ? planExport(read, includePrivate) : []), [read, includePrivate]);
  const left = useMemo(() => plans.reduce((n, p) => ({ dropped: n.dropped + p.plan.dropped.length, quarantined: n.quarantined + p.plan.quarantined.length }), { dropped: 0, quarantined: 0 }), [plans]);
  // Every passage starts ticked: Khaneil unticks what he doesn't want reviewed.
  useEffect(() => setPicked(Object.fromEntries(plans.map((p) => [p.conversation.ref, p.plan.candidates.map((_, i) => i)]))), [plans]);
  const total = Object.values(picked).reduce((n, l) => n + l.length, 0);

  const onFile = async (f: File | undefined) => {
    setError(null);
    setNote(null);
    setRead(null);
    if (!f) return;
    if (f.size > MAX_EXPORT_BYTES) return setError("That file is over 200 MB. Use the conversations.json inside the export.");
    try {
      const r = readExport(JSON.parse(await f.text()));
      if ("error" in r) setError(r.error);
      else setRead(r);
    } catch {
      setError("That file isn't readable JSON. Use the conversations.json inside the export.");
    }
  };
  const toggle = (ref: string, i: number) => setPicked((p) => ({ ...p, [ref]: (p[ref] ?? []).includes(i) ? p[ref].filter((x) => x !== i) : [...(p[ref] ?? []), i].sort((a, b) => a - b) }));
  const send = async () => {
    if (!read) return;
    setBusy(true);
    let queued = 0;
    let duplicates = 0;
    let refused = 0;
    let failed = "";
    for (const p of plans) {
      const chosen = picked[p.conversation.ref] ?? [];
      if (!chosen.length) continue;
      const r = await sendForReview(intakeRequest(p, read.kind, chosen, includePrivate), `intake-${p.conversation.ref}-${chosen.join(".")}-${includePrivate ? 1 : 0}`);
      if (!r.ok) {
        failed = r.message;
        break;
      }
      queued += r.queued;
      duplicates += r.duplicates;
      refused += r.refused;
    }
    setBusy(false);
    if (failed) return setNote({ ok: false, message: `Stopped: ${failed}${queued ? ` (${queued} were sent before that)` : ""}` });
    setNote({ ok: true, message: `${queued} sent for review${duplicates ? `, ${duplicates} already there` : ""}${refused ? `, ${refused} refused by the server's own check` : ""}.` });
    setRead(null);
    onSent();
  };

  return (
    <section className="kr-import" aria-label="Import an export">
      <div className="kr-import-head">
        <b>Import an export</b>
        <button type="button" className="lib-link" onClick={onClose}>Close</button>
      </div>
      <label className="kr-drop">
        <input type="file" accept=".json,application/json" onChange={(e) => onFile(e.target.files?.[0])} disabled={busy} />
        <b>Choose conversations.json</b>
        <span>From a ChatGPT or Claude data export. The file is read on this device and never uploaded; only passages you tick are sent.</span>
      </label>
      {error && <p className="kr-note bad" role="alert">{error}</p>}
      {read && (
        <>
          <p className="kr-sum">
            Read {read.conversations.length} conversation{read.conversations.length === 1 ? "" : "s"}{read.skipped ? ` (${read.skipped} unreadable skipped)` : ""}. {plans.length} {plans.length === 1 ? "has" : "have"} something for Atlas.
            {left.dropped ? ` ${left.dropped} passage${left.dropped === 1 ? " was" : "s were"} left out (private topics, secrets or over the limit).` : ""}
            {left.quarantined ? ` ${left.quarantined} ${left.quarantined === 1 ? "reads like instructions and was" : "read like instructions and were"} set aside.` : ""}
          </p>
          <label className="kr-optin"><input type="checkbox" checked={includePrivate} onChange={(e) => setIncludePrivate(e.target.checked)} /> Include private topics from this file (health, family, personal money, legal)</label>
          <ul className="kr-convs">
            {(more ? plans : plans.slice(0, SHOW)).map((p) => <Conversation key={p.conversation.ref} p={p} picked={picked[p.conversation.ref] ?? []} toggle={(i) => toggle(p.conversation.ref, i)} />)}
          </ul>
          {plans.length > SHOW && !more && <button type="button" className="lib-link" onClick={() => setMore(true)}>Show all {plans.length} conversations</button>}
          <div className="kr-actions">
            <button type="button" className="kr-ok" disabled={busy || total === 0} onClick={send}>{busy ? "Sending…" : `Send ${total} for review`}</button>
            <button type="button" disabled={busy} onClick={onClose}>Cancel</button>
          </div>
        </>
      )}
      {note && <p className={`kr-note ${note.ok ? "" : "bad"}`} role={note.ok ? "status" : "alert"}>{note.message}</p>}
    </section>
  );
}

function Conversation({ p, picked, toggle }: { p: ConversationPlan; picked: number[]; toggle: (i: number) => void }) {
  const n = p.plan.candidates.length;
  return (
    <li className="kr-conv">
      <div className="kr-conv-head"><b>{p.conversation.title}</b><span>{formatDay(p.conversation.capturedAt)} · {n} passage{n === 1 ? "" : "s"}</span></div>
      {p.plan.candidates.map((c, i) => (
        <label key={i} className="kr-pass">
          <input type="checkbox" checked={picked.includes(i)} onChange={() => toggle(i)} />
          <span><span className="kr-chip">{DOMAIN_LABEL[c.domain]}</span> {c.text}</span>
        </label>
      ))}
    </li>
  );
}

// ── Review card ──────────────────────────────────────────────────────────────

const TRUTH: NonNullable<IntakeDecision["epistemic"]>[] = ["historical", "ai_recommendation", "assumption"];
const PRIVACY: { id: NonNullable<IntakeDecision["classification"]>; label: string }[] = [
  { id: "public", label: "Shared" },
  { id: "internal", label: "Internal" },
  { id: "restricted", label: "Restricted (you only)" },
];
const isTruth = (v: string): v is NonNullable<IntakeDecision["epistemic"]> => (TRUTH as string[]).includes(v);

function Readers({ picked, toggle, suggested, disabled }: { picked: string[]; toggle: (id: string) => void; suggested: string[]; disabled: boolean }) {
  const { catalog } = useAtlas();
  const name = (id: string) => identityFor(id, catalog.agents).name;
  const shown = [...new Set([...suggested, ...picked])];
  const rest = nameableAgents().filter((a) => !shown.includes(a));
  return (
    <fieldset className="kr-agents">
      <legend>Who may read it</legend>
      {shown.map((id) => (
        <label key={id} className={picked.includes(id) ? "on" : ""}>
          <input type="checkbox" checked={picked.includes(id)} onChange={() => toggle(id)} disabled={disabled} /> {name(id)}
        </label>
      ))}
      {rest.length > 0 && (
        <select className="kr-add" value="" disabled={disabled} onChange={(e) => e.target.value && toggle(e.target.value)} aria-label="Add an agent">
          <option value="">+ Add agent</option>
          {rest.map((id) => <option key={id} value={id}>{name(id)}</option>)}
        </select>
      )}
      {picked.length === 0 && <span className="kr-hint">None ticked: only you</span>}
    </fieldset>
  );
}

function Card({ c, onDone }: { c: KnowledgeCandidate; onDone: () => void }) {
  const { catalog } = useAtlas();
  const name = (id: string) => identityFor(id, catalog.agents).name;
  const [picked, setPicked] = useState<string[]>(c.agents);
  const [more, setMore] = useState(false);
  const [subject, setSubject] = useState(() => subjectOf(c.passage));
  const [truth, setTruth] = useState<NonNullable<IntakeDecision["epistemic"]>>(isTruth(c.epistemic) ? c.epistemic : "historical");
  const [confidence, setConfidence] = useState(50);
  const [privacy, setPrivacy] = useState<NonNullable<IntakeDecision["classification"]>>("internal");
  const [reviewAt, setReviewAt] = useState(() => defaultReviewDate());
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; message: string } | null>(null);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const restricted = privacy === "restricted";
  const run = async (f: () => Promise<{ ok: boolean; message: string }>): Promise<boolean> => {
    setBusy(true);
    const r = await f();
    setBusy(false);
    setNote(r);
    if (r.ok) onDone();
    return r.ok;
  };
  const approve = (asFounderDecision = false) =>
    run(() => decideIntake(c.id, { approve: true, subject: subject.trim() || subjectOf(c.passage), agents: restricted ? [] : picked, asFounderDecision, epistemic: truth, classification: privacy, confidence: confidence / 100, reviewAt }));
  const status = c.status;

  return (
    <li className="kr-card">
      <div className="kr-meta">
        <span className="kr-chip">{DOMAIN_LABEL[c.domain]}</span>
        <span className="kr-chip quiet">{SOURCE_LABEL[c.source_kind]} · {formatDay(c.captured_at)}</span>
        <span className="kr-chip quiet">{EPISTEMIC_LABEL[c.epistemic]}</span>
        {c.masked > 0 && <span className="kr-chip warn">{c.masked} private detail{c.masked === 1 ? "" : "s"} hidden</span>}
        {c.retired_at && <span className="kr-chip warn">Revoked</span>}
      </div>
      <blockquote>{c.passage}</blockquote>
      {c.note && <p className="kr-hint">{c.note}</p>}

      {status === "pending" && (
        <>
          {more && (
            <div className="kr-fields">
              <label className="kr-field">Subject<input type="text" value={subject} maxLength={160} onChange={(e) => setSubject(e.target.value)} disabled={busy} /></label>
              <div className="kr-field" role="radiogroup" aria-label="What kind of truth">What kind of truth
                <div className="kr-seg">{TRUTH.map((t) => <button key={t} type="button" role="radio" aria-checked={truth === t} className={truth === t ? "on" : ""} onClick={() => setTruth(t)} disabled={busy}>{EPISTEMIC_LABEL[t]}</button>)}</div>
              </div>
              <label className="kr-field">How sure, {confidence}%<input type="range" min={0} max={100} step={5} value={confidence} onChange={(e) => setConfidence(Number(e.target.value))} disabled={busy} /></label>
              <div className="kr-field" role="radiogroup" aria-label="Privacy">Privacy
                <div className="kr-seg">{PRIVACY.map((p) => <button key={p.id} type="button" role="radio" aria-checked={privacy === p.id} className={privacy === p.id ? "on" : ""} onClick={() => setPrivacy(p.id)} disabled={busy}>{p.label}</button>)}</div>
              </div>
              <label className="kr-field">Review again<input type="date" value={reviewAt} onChange={(e) => setReviewAt(e.target.value)} disabled={busy} /></label>
            </div>
          )}
          {restricted ? <p className="kr-hint">Restricted knowledge is never named to an agent.</p> : <Readers picked={picked} toggle={toggle} suggested={suggestedAgents(c.domain)} disabled={busy} />}
          <div className="kr-actions">
            <button type="button" className="kr-ok" disabled={busy} onClick={() => approve()}>Approve</button>
            <button type="button" disabled={busy} onClick={() => approve(true)} title="Keep it as your own verified decision">Approve as my decision</button>
            <button type="button" className="kr-no" disabled={busy} onClick={() => run(() => decideIntake(c.id, { approve: false }))}>Reject</button>
            <button type="button" className="lib-link kr-more" onClick={() => setMore(!more)} aria-expanded={more}>{more ? "Less" : "More"}</button>
          </div>
        </>
      )}

      {status === "approved" && !c.retired_at &&
        (editing ? (
          <>
            <Readers picked={picked} toggle={toggle} suggested={suggestedAgents(c.domain)} disabled={busy} />
            <div className="kr-actions">
              <button type="button" className="kr-ok" disabled={busy} onClick={async () => { if (await run(() => setReaders(c.id, picked))) setEditing(false); }}>Save readers</button>
              <button type="button" disabled={busy} onClick={() => { setPicked(c.agents); setEditing(false); }}>Cancel</button>
            </div>
          </>
        ) : (
          <>
            <p className="kr-decided">{c.agents.length ? `Readable by ${c.agents.map(name).join(", ")}` : "Readable by you only"}{c.decided_at ? ` · approved ${formatDay(c.decided_at)}` : ""}</p>
            <div className="kr-actions">
              <button type="button" disabled={busy} onClick={() => setEditing(true)}>Change readers</button>
              <button type="button" className="kr-no" disabled={busy} onClick={() => run(() => revokeKnowledge(c.id, "revoked from knowledge review"))}>Revoke</button>
            </div>
          </>
        ))}

      {(status === "rejected" || c.retired_at) && (
        <p className="kr-decided">{c.retired_at ? `Revoked ${formatDay(c.retired_at)}: no agent reads it` : "Rejected"}{status === "rejected" && c.decided_at ? ` · ${formatDay(c.decided_at)}` : ""}{c.reason ? ` · ${c.reason}` : ""}</p>
      )}
      {note && <p className={`kr-note ${note.ok ? "" : "bad"}`} role={note.ok ? "status" : "alert"}>{note.message}</p>}
    </li>
  );
}
