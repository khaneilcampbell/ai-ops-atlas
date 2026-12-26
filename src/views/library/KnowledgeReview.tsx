import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAtlas } from "../../state";
import { identityFor } from "../../registry/identity";
import { formatDay } from "../../lib/timezone";
import { useRefreshOnChange } from "../../entities/changes";
import { FEED_ACCEPT, FEED_FORMATS, feedKey, feedRequest, MAX_FEED_FILES, pasteSource, planSource, sourceSummary, type FeedPlan, type FeedSource } from "../../intelligence/feedSources";
import { addBatch, batchOf, linkFields, loadBatches, rememberBatch, type KnowledgeBatch, type KnowledgeLink } from "../../library/knowledgeBatch";
import { fetchMissions } from "../../missions/client";
import { fetchStoredStrategy } from "../../strategy/client";
import { dayKey } from "../../lib/timezone";
import { readFeedFile } from "./feedFile";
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
// ATLAS-FEED-001 Phase 2 (layout A "One panel", Khaneil 2026-12-26): the import became Add knowledge:
// drop, choose or paste; every source shows what was kept, left out or set aside; an optional mission
// or objective link and the readers Khaneil ticks travel with the batch to the waiting cards, where he
// still approves each passage (or the whole batch) before any agent can read it.

const TABS: { id: IntakeStatus; label: string }[] = [
  { id: "pending", label: "Waiting" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Rejected" },
];

export function KnowledgeReview() {
  const [tab, setTab] = useState<IntakeStatus>("pending");
  const [importing, setImporting] = useState(false);
  const [data, setData] = useState<IntakeState>({ state: "loading" });
  const [batches, setBatches] = useState<KnowledgeBatch[]>(() => loadBatches());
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
        {a.shared > 0 ? (
          <div><strong>{a.shared}</strong><span>open to every agent in its area</span></div>
        ) : (
          <div><strong>{a.readers}</strong><span>{a.readers === 1 ? "agent can read some" : "agents can read some"}</span></div>
        )}
      </div>
      <div className="kr-bar">
        <div className="kr-tabs" role="tablist" aria-label="Knowledge by status">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? "on" : ""} onClick={() => setTab(t.id)}>
              {t.label} <span className="lib-chip-n">{data.value.counts[t.id]}</span>
            </button>
          ))}
        </div>
        {!importing && <button type="button" className="kr-import-btn" onClick={() => setImporting(true)}>Add knowledge</button>}
      </div>
      {importing && <AddKnowledge onClose={() => setImporting(false)} onSent={(b) => { if (b) { rememberBatch(b); setBatches((l) => addBatch(l, b)); } setTab("pending"); refresh(); }} />}
      {items.length === 0 ? (
        <p className="lib-empty">{tab === "pending" ? "Nothing waiting. Add knowledge to choose passages for review." : tab === "approved" ? "Nothing approved yet." : "Nothing rejected."}</p>
      ) : (
        <ul className="kr-list">
          {items.map((c) => {
            const b = batchOf(batches, c.id);
            const batchWaiting = b ? items.filter((x) => x.status === "pending" && b.ids.includes(x.id.toLowerCase())) : [];
            return <Card key={c.id} c={c} batch={b} batchWaiting={batchWaiting} onDone={refresh} />;
          })}
        </ul>
      )}
    </div>
  );
}

function Intro() {
  return <p className="lib-sub">Passages screened from what you add. Each one goes to every agent in its area at once, marked unreviewed. Approving marks it trusted, ticking agents keeps it to them, and rejecting takes it back.</p>;
}

// ── Add knowledge (read and screened on this device) ─────────────────────────

const SHOW = 15;

type LinkOption = { value: string; label: string; link: KnowledgeLink };

/** Live missions and Compass objectives Khaneil can link a batch to. Empty when neither can be read. */
function useLinkOptions(): LinkOption[] {
  const [options, setOptions] = useState<LinkOption[]>([]);
  useEffect(() => {
    let live = true;
    void Promise.all([fetchMissions().catch(() => null), fetchStoredStrategy().catch(() => null)]).then(([m, g]) => {
      if (!live) return;
      const missions = m?.state === "ready" ? m.value.missions.filter((x) => x.state !== "CANCELLED" && x.state !== "COMPLETED").map((x) => ({ value: `mission:${x.code}`, label: `Mission ${x.code} · ${x.title}`, link: { kind: "mission" as const, code: x.code } })) : [];
      const goals = g?.state === "ready" ? g.goals.filter((x) => x.code && !x.archived_at && x.status !== "archived" && x.status !== "dropped").map((x) => ({ value: `objective:${x.code}`, label: `Objective ${x.code} · ${x.title}`, link: { kind: "objective" as const, code: x.code } })) : [];
      setOptions([...missions, ...goals]);
    });
    return () => {
      live = false;
    };
  }, []);
  return options;
}

function AddKnowledge({ onClose, onSent }: { onClose: () => void; onSent: (b: KnowledgeBatch | null) => void }) {
  const [sources, setSources] = useState<FeedSource[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [paste, setPaste] = useState("");
  const [reading, setReading] = useState(false);
  const [over, setOver] = useState(false);
  const [includePrivate, setIncludePrivate] = useState(false);
  const [picked, setPicked] = useState<Record<string, number[]>>({});
  const [more, setMore] = useState(false);
  const [link, setLink] = useState("");
  const [readers, setReaders] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; message: string } | null>(null);
  const linkOptions = useLinkOptions();
  const plans = useMemo(() => sources.map((s) => planSource(s, includePrivate)), [sources, includePrivate]);
  const shown = useMemo(() => plans.filter((p) => p.plan.candidates.length || p.leftOut.length).sort((a, b) => b.plan.candidates.length - a.plan.candidates.length), [plans]);
  const key = (p: FeedPlan) => `${p.source.kind}:${p.source.ref}`;
  // Passage counts as last shown, to tell a changed source from one that only re-rendered.
  const counts = useRef<Record<string, number>>({});
  // A new source starts with every passage ticked; one already shown keeps what Khaneil unticked
  // (unless the private-topic switch changed its passages, which starts it over).
  useEffect(
    () =>
      setPicked((prev) =>
        Object.fromEntries(plans.map((p) => {
          const all = p.plan.candidates.map((_, i) => i);
          const had = prev[key(p)];
          return [key(p), had && had.every((i) => i < all.length) && counts.current[key(p)] === all.length ? had : all];
        })),
      ),
    [plans],
  );
  useEffect(() => {
    counts.current = Object.fromEntries(plans.map((p) => [key(p), p.plan.candidates.length]));
  }, [plans]);
  const total = Object.values(picked).reduce((n, l) => n + l.length, 0);
  const quiet = plans.filter((p) => !p.plan.candidates.length && !p.leftOut.length).length;

  const addFiles = async (list: FileList | File[] | null | undefined) => {
    const files = [...(list ?? [])];
    if (!files.length) return;
    setNote(null);
    setReading(true);
    const errs: string[] = files.length > MAX_FEED_FILES ? [`Up to ${MAX_FEED_FILES} files at a time: the first ${MAX_FEED_FILES} were read.`] : [];
    const got: FeedSource[] = [];
    for (const f of files.slice(0, MAX_FEED_FILES)) {
      const r = await readFeedFile(f);
      if (!r.ok) errs.push(r.error);
      else {
        got.push(...r.sources);
        if (r.skipped) errs.push(`${f.name}: ${r.skipped} unreadable conversation${r.skipped === 1 ? "" : "s"} skipped.`);
      }
    }
    setReading(false);
    setErrors(errs);
    setSources((s) => [...s.filter((x) => !got.some((g) => g.kind === x.kind && g.ref === x.ref)), ...got]);
  };
  const addPaste = () => {
    const now = Date.now();
    const r = pasteSource(paste, new Date(now).toISOString(), formatDay(new Date(now).toISOString()));
    if ("error" in r) return setErrors([r.error]);
    setErrors([]);
    setNote(null);
    setSources((s) => [...s, { ...r, ref: `${r.ref} (${dayKey(now)}-${s.length + 1})` }]);
    setPaste("");
  };
  const toggle = (k: string, i: number) => setPicked((p) => ({ ...p, [k]: (p[k] ?? []).includes(i) ? p[k].filter((x) => x !== i) : [...(p[k] ?? []), i].sort((a, b) => a - b) }));
  const toggleReader = (id: string) => setReaders((r) => (r.includes(id) ? r.filter((x) => x !== id) : [...r, id]));
  const chosenLink = linkOptions.find((o) => o.value === link)?.link ?? null;
  const send = async () => {
    setBusy(true);
    let queued = 0;
    let duplicates = 0;
    let refused = 0;
    let failed = "";
    const ids: string[] = [];
    for (const p of plans) {
      const chosen = picked[key(p)] ?? [];
      if (!chosen.length) continue;
      const body = feedRequest(p, chosen, includePrivate, readers.length > 0);
      const r = await sendForReview(body, await feedKey(body));
      if (!r.ok) {
        failed = r.message;
        break;
      }
      queued += r.queued;
      duplicates += r.duplicates;
      refused += r.refused;
      ids.push(...r.ids);
    }
    setBusy(false);
    const batch: KnowledgeBatch | null = ids.length ? { id: `b-${Date.now()}`, at: new Date().toISOString(), ids, agents: readers, link: chosenLink } : null;
    if (failed) {
      onSent(batch);
      return setNote({ ok: false, message: `Stopped: ${failed}${queued ? ` (${queued} were sent before that)` : ""}` });
    }
    setNote({ ok: true, message: `${queued} sent for review${duplicates ? `, ${duplicates} already there` : ""}${refused ? `, ${refused} refused by the server's own check` : ""}. Approve them in Waiting.` });
    setSources([]);
    onSent(batch);
  };

  return (
    <section className="kr-import" aria-label="Add knowledge">
      <div className="kr-import-head">
        <b>Add knowledge</b>
        <button type="button" className="lib-link" onClick={onClose}>Close</button>
      </div>
      <label
        className={`kr-drop${over ? " over" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void addFiles(e.dataTransfer.files); }}
      >
        <input type="file" multiple accept={FEED_ACCEPT} onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }} disabled={busy || reading} />
        <b>{reading ? "Reading…" : "Drop files here or choose"}</b>
        <span>Read and screened on this device; only passages you tick are sent, and agents can read those at once.</span>
      </label>
      <div className="kr-paste">
        <textarea id="kr-paste" value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="Or paste text, with an https link to where it came from" aria-label="Paste text or a link" disabled={busy} />
        <button type="button" disabled={busy || !paste.trim()} onClick={addPaste}>Add pasted text</button>
      </div>
      <p className="kr-fmt">Reads {FEED_FORMATS}.</p>
      {errors.map((e) => <p key={e} className="kr-note bad" role="alert">{e}</p>)}
      {plans.length > 0 && (
        <>
          <p className="kr-sum">
            {plans.length} source{plans.length === 1 ? "" : "s"} read, {total} passage{total === 1 ? "" : "s"} ticked.{quiet ? ` ${quiet} had nothing about Atlas in it.` : ""}
          </p>
          <label className="kr-optin"><input type="checkbox" checked={includePrivate} onChange={(e) => setIncludePrivate(e.target.checked)} /> Include private topics from these sources (health, family, personal money, legal)</label>
          <ul className="kr-convs">
            {(more ? shown : shown.slice(0, SHOW)).map((p) => <Source key={key(p)} p={p} picked={picked[key(p)] ?? []} toggle={(i) => toggle(key(p), i)} onRemove={() => setSources((s) => s.filter((x) => x !== p.source))} />)}
          </ul>
          {shown.length > SHOW && !more && <button type="button" className="lib-link" onClick={() => setMore(true)}>Show all {shown.length} sources</button>}
          {linkOptions.length > 0 && (
            <label className="kr-field kr-link">Link to (optional)
              <select value={link} onChange={(e) => setLink(e.target.value)} disabled={busy}>
                <option value="">No link</option>
                {linkOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
          )}
          <Readers picked={readers} toggle={toggleReader} suggested={[]} disabled={busy} legend="Keep it to these agents (optional)" openTo="its area" holdNote />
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

function Source({ p, picked, toggle, onRemove }: { p: FeedPlan; picked: number[]; toggle: (i: number) => void; onRemove: () => void }) {
  return (
    <li className="kr-conv">
      <div className="kr-conv-head">
        <b>{p.source.title}</b>
        <span>{formatDay(p.source.capturedAt)} · {sourceSummary(p)} · <button type="button" className="lib-link" onClick={onRemove}>Remove</button></span>
      </div>
      {p.source.url && <p className="kr-hint">Source: {p.source.url}</p>}
      {p.plan.candidates.map((c, i) => (
        <label key={i} className="kr-pass">
          <input type="checkbox" checked={picked.includes(i)} onChange={() => toggle(i)} />
          <span><span className="kr-chip">{DOMAIN_LABEL[c.domain]}</span>{c.masked > 0 && <span className="kr-chip warn">{c.masked} detail{c.masked === 1 ? "" : "s"} hidden</span>} {c.text}</span>
        </label>
      ))}
      {p.leftOut.map((l) => (
        <p key={`${l.kind}${l.reason}`} className="kr-pass out"><span className="kr-chip bad">{l.kind === "set_aside" ? "Set aside" : "Left out"}</span> {l.count > 1 ? `${l.count} passages: ` : ""}{l.reason}</p>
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

function Readers({ picked, toggle, suggested, disabled, legend = "Who may read it", openTo, holdNote = false }: { picked: string[]; toggle: (id: string) => void; suggested: string[]; disabled: boolean; legend?: string; openTo?: string; holdNote?: boolean }) {
  const { catalog } = useAtlas();
  const name = (id: string) => identityFor(id, catalog.agents).name;
  const shown = [...new Set([...suggested, ...picked])];
  const rest = nameableAgents().filter((a) => !shown.includes(a));
  return (
    <fieldset className="kr-agents">
      <legend>{legend}</legend>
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
      {picked.length === 0 && <span className="kr-hint">{openTo ? `None ticked: every agent in ${openTo}` : "None ticked: only you"}</span>}
      {holdNote && picked.length > 0 && <span className="kr-hint">No agent reads it until you approve</span>}
    </fieldset>
  );
}

const linkLabel = (l: KnowledgeLink) => `${l.kind === "mission" ? "Mission" : "Objective"} ${l.code}`;
const tagLabel = (t: string) => (t.startsWith("mission:") ? `Mission ${t.slice(8)}` : `Objective ${t.slice(10)}`);

function Card({ c, batch, batchWaiting, onDone }: { c: KnowledgeCandidate; batch: KnowledgeBatch | null; batchWaiting: KnowledgeCandidate[]; onDone: () => void }) {
  const { catalog } = useAtlas();
  const name = (id: string) => identityFor(id, catalog.agents).name;
  // A waiting passage starts with the readers Khaneil ticked for its batch (his own choice), else none.
  const [picked, setPicked] = useState<string[]>(c.status === "pending" && batch ? batch.agents : c.agents);
  // The list can reload while a batch is still sending (each source announces its change), so a card
  // may appear before its batch is remembered: take the batch's readers once it arrives.
  const batchId = batch?.id;
  useEffect(() => {
    if (c.status === "pending" && batch) setPicked((p) => (p.length ? p : batch.agents));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batchId]);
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
    run(() => decideIntake(c.id, { approve: true, subject: subject.trim() || subjectOf(c.passage), agents: restricted ? [] : picked, asFounderDecision, epistemic: truth, classification: privacy, confidence: confidence / 100, reviewAt, ...linkFields(batch?.link ?? null) }));
  // Every waiting passage of this batch, each with its own subject and kind of truth and the batch's
  // readers and link: the same decide route, one call per passage, stopping at the first refusal.
  const approveBatch = () =>
    run(async () => {
      let n = 0;
      for (const x of batchWaiting) {
        // The readers and privacy set on this card apply to the whole batch.
        const r = await decideIntake(x.id, { approve: true, subject: subjectOf(x.passage), agents: restricted ? [] : picked, epistemic: isTruth(x.epistemic) ? x.epistemic : "historical", classification: privacy, confidence: 0.5, reviewAt: defaultReviewDate(), ...linkFields(batch?.link ?? null) });
        if (!r.ok) return { ok: false, message: `Stopped after ${n} of ${batchWaiting.length}: ${r.message}` };
        n++;
      }
      return { ok: true, message: `Approved ${n} for ${picked.length && !restricted ? `${picked.length} agent${picked.length === 1 ? "" : "s"}` : privacy === "internal" || privacy === "public" ? "every agent in its area" : "you only"}.` };
    });
  const status = c.status;

  return (
    <li className="kr-card">
      <div className="kr-meta">
        <span className="kr-chip">{DOMAIN_LABEL[c.domain]}</span>
        <span className="kr-chip quiet">{SOURCE_LABEL[c.source_kind]} · {formatDay(c.captured_at)}</span>
        <span className="kr-chip quiet">{EPISTEMIC_LABEL[c.epistemic]}</span>
        {c.masked > 0 && <span className="kr-chip warn">{c.masked} private detail{c.masked === 1 ? "" : "s"} hidden</span>}
        {c.retired_at && <span className="kr-chip warn">Revoked</span>}
        {c.shared && !c.retired_at && <span className="kr-chip open">{c.status === "pending" ? "Agents can read it · unreviewed" : `Every agent in ${c.area ?? "its area"}`}</span>}
        {c.status === "pending" && batch?.link && <span className="kr-chip quiet">{linkLabel(batch.link)}</span>}
        {(c.links ?? []).map((t) => <span key={t} className="kr-chip quiet">{tagLabel(t)}</span>)}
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
          {restricted ? <p className="kr-hint">Restricted knowledge is never named to an agent.</p> : <Readers picked={picked} toggle={toggle} suggested={suggestedAgents(c.domain)} disabled={busy} openTo={privacy === "internal" || privacy === "public" ? (c.area ?? "its area") : undefined} />}
          <div className="kr-actions">
            <button type="button" className="kr-ok" disabled={busy} onClick={() => approve()}>Approve</button>
            <button type="button" disabled={busy} onClick={() => approve(true)} title="Keep it as your own verified decision">Approve as my decision</button>
            {batchWaiting.length > 1 && batchWaiting[0]?.id === c.id && <button type="button" disabled={busy} onClick={approveBatch} title="Each passage keeps its own wording; the readers and privacy on this card and the batch's link apply to all">Approve all {batchWaiting.length} with these readers</button>}
            <button type="button" className="kr-no" disabled={busy} onClick={() => run(() => decideIntake(c.id, { approve: false }))}>Reject</button>
            <button type="button" className="lib-link kr-more" onClick={() => setMore(!more)} aria-expanded={more}>{more ? "Less" : "More"}</button>
          </div>
        </>
      )}

      {status === "approved" && !c.retired_at &&
        (editing ? (
          <>
            <Readers picked={picked} toggle={toggle} suggested={suggestedAgents(c.domain)} disabled={busy} openTo={c.area ?? "its area"} />
            <div className="kr-actions">
              <button type="button" className="kr-ok" disabled={busy} onClick={async () => { if (await run(() => setReaders(c.id, picked))) setEditing(false); }}>Save readers</button>
              <button type="button" disabled={busy} onClick={() => { setPicked(c.agents); setEditing(false); }}>Cancel</button>
            </div>
          </>
        ) : (
          <>
            <p className="kr-decided">{c.agents.length ? `Readable by ${c.agents.map(name).join(", ")}` : c.shared ? `Readable by every agent in ${c.area ?? "its area"}` : "Readable by you only"}{c.decided_at ? ` · approved ${formatDay(c.decided_at)}` : ""}</p>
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
