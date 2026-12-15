import { useCallback, useEffect, useState } from "react";
import { useAtlas } from "../../state";
import { identityFor } from "../../registry/identity";
import { formatDay } from "../../lib/timezone";
import { useRefreshOnChange } from "../../entities/changes";
import { decideIntake, DOMAIN_LABEL, EPISTEMIC_LABEL, fetchIntake, intakeAnswers, SOURCE_LABEL, subjectOf, suggestedAgents, type IntakeState, type IntakeStatus, type KnowledgeCandidate } from "../../library/knowledgeReview";

// Knowledge review, inside the Library's left list (layout A "Journey queue", Khaneil 2026-12-15):
// three plain answers on top, then one card per screened passage with approve or reject in place and
// the agents who may read it as chips. Chips are suggestions, never pre-ticked.

const TABS: { id: IntakeStatus; label: string }[] = [
  { id: "pending", label: "Waiting" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Rejected" },
];

export function KnowledgeReview() {
  const [tab, setTab] = useState<IntakeStatus>("pending");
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
      <div className="kr-tabs" role="tablist" aria-label="Knowledge by status">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? "on" : ""} onClick={() => setTab(t.id)}>
            {t.label} <span className="lib-chip-n">{data.value.counts[t.id]}</span>
          </button>
        ))}
      </div>
      {items.length === 0 ? (
        <p className="lib-empty">{tab === "pending" ? "Nothing waiting. Passages you import from your exports land here first." : tab === "approved" ? "Nothing approved yet." : "Nothing rejected."}</p>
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

function Card({ c, onDone }: { c: KnowledgeCandidate; onDone: () => void }) {
  const { catalog } = useAtlas();
  const name = (id: string) => identityFor(id, catalog.agents).name;
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; message: string } | null>(null);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const act = async (approve: boolean, asFounderDecision = false) => {
    setBusy(true);
    const r = await decideIntake(c.id, approve ? { approve, subject: subjectOf(c.passage), agents: picked, asFounderDecision } : { approve });
    setBusy(false);
    setNote(r);
    if (r.ok) onDone();
  };
  const pending = c.status === "pending";
  return (
    <li className="kr-card">
      <div className="kr-meta">
        <span className="kr-chip">{DOMAIN_LABEL[c.domain]}</span>
        <span className="kr-chip quiet">{SOURCE_LABEL[c.source_kind]} · {formatDay(c.captured_at)}</span>
        <span className="kr-chip quiet">{EPISTEMIC_LABEL[c.epistemic]}</span>
        {c.masked > 0 && <span className="kr-chip warn">{c.masked} private detail{c.masked === 1 ? "" : "s"} hidden</span>}
      </div>
      <blockquote>{c.passage}</blockquote>
      {pending ? (
        <>
          <fieldset className="kr-agents">
            <legend>Who may read it</legend>
            {suggestedAgents(c.domain).map((id) => (
              <label key={id} className={picked.includes(id) ? "on" : ""}>
                <input type="checkbox" checked={picked.includes(id)} onChange={() => toggle(id)} disabled={busy} /> {name(id)}
              </label>
            ))}
            {picked.length === 0 && <span className="kr-hint">None ticked: only you</span>}
          </fieldset>
          <div className="kr-actions">
            <button type="button" className="kr-ok" disabled={busy} onClick={() => act(true)}>Approve</button>
            <button type="button" disabled={busy} onClick={() => act(true, true)} title="Keep it as your own verified decision">Approve as my decision</button>
            <button type="button" className="kr-no" disabled={busy} onClick={() => act(false)}>Reject</button>
          </div>
        </>
      ) : (
        <p className="kr-decided">
          {c.status === "approved" ? (c.agents.length ? `Readable by ${c.agents.map(name).join(", ")}` : "Readable by you only") : "Rejected"}
          {c.decided_at ? ` · ${formatDay(c.decided_at)}` : ""}
          {c.reason ? ` · ${c.reason}` : ""}
        </p>
      )}
      {note && <p className={`kr-note ${note.ok ? "" : "bad"}`} role={note.ok ? "status" : "alert"}>{note.message}</p>}
    </li>
  );
}
