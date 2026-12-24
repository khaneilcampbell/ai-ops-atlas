import { useMemo, useState } from "react";
import type { Catalog } from "../../catalog/types";
import { setTaskStatus } from "../../data/client";
import type { WaitingTaskRow } from "../../data/records";
import { waitingJourney, type WaitingLine } from "../../tasks/waiting";

// "Waiting tasks" at the top of the Task Center (layout A "Journey", Khaneil 2026-12-15): the open
// tasks agents and workflows filed in the Atlas database, sorted by who they belong to. The sorting
// is done by the site (server/data/taskTriage.ts). The only buttons change one task's status, on the
// web page; the Mac app reads the same list without them. Nothing here starts a workflow.

type SetStatus = typeof setTaskStatus;

export function WaitingJourney({ rows, catalog, refresh, readOnly, onSetStatus = setTaskStatus, nowMs }: { rows: readonly WaitingTaskRow[]; catalog: Catalog; refresh: () => void; readOnly: boolean; onSetStatus?: SetStatus; nowMs?: number }) {
  const names = useMemo(() => {
    const m = new Map(catalog.agents.map((a) => [a.id, a.name]));
    return { nameOf: (id: string) => m.get(id) ?? id };
  }, [catalog]);
  const [now] = useState(() => Date.now());
  const j = useMemo(() => waitingJourney(rows, names, nowMs ?? now), [rows, names, nowMs, now]);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const act = async (line: WaitingLine) => {
    if (!line.action) return;
    setBusy(line.id);
    setNote(null);
    try {
      const r = await onSetStatus(line.id, line.action === "done" ? "completed" : "cancelled");
      setNote({ ok: r.ok, text: r.ok ? `${r.message} "${line.title}"` : r.message });
      if (r.ok) refresh();
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  };

  const list = (lines: readonly WaitingLine[], empty: string) =>
    lines.length ? (
      <ul className="card tw-list">
        {lines.map((l) => (
          <li key={l.id}>
            <span className={`tw-tag ${l.tone}`}>{l.tag}</span>
            <div className="tw-main">
              <div className="tw-title">{l.title}</div>
              <div className="tw-detail">{l.detail}</div>
            </div>
            <span className="tw-owner">{l.owner}</span>
            {l.action && !readOnly && (
              <button className="btn small" onClick={() => void act(l)} disabled={busy !== null} aria-label={`${l.action === "done" ? "Mark done" : "Close"}: ${l.title}`}>
                {busy === l.id ? "Saving…" : l.action === "done" ? "Mark done" : "Close"}
              </button>
            )}
          </li>
        ))}
      </ul>
    ) : (
      <p className="muted small tw-empty">{empty}</p>
    );

  return (
    <section className="tw" aria-label="Waiting tasks">
      <div className="tw-head">
        <h2>Waiting tasks</h2>
        <span className="muted small">
          {j.total} filed by agents and workflows in the Atlas database{readOnly ? " · open the web page to close one" : ""}
        </span>
      </div>
      <div className="tw-answers">
        {j.answers.map((a) => (
          <div key={a.question} className={`card tw-answer${a.attention ? " attention" : ""}`}>
            <div className="eyebrow">{a.question}</div>
            <div className="tw-a">{a.answer}</div>
            <div className="tw-d">{a.detail}</div>
          </div>
        ))}
      </div>
      {note && (
        <p className={note.ok ? "muted small" : "task-error small"} role={note.ok ? "status" : "alert"}>
          {note.text}
        </p>
      )}
      <ol className="tw-steps">
        <li>
          <h3>Tasks that need you</h3>
          {list(j.needsYou, "Nothing is waiting for you.")}
        </li>
        <li>
          <h3>With an agent</h3>
          {list(j.withAgent, "No handoff is waiting.")}
          <p className="tw-src">The owner comes from the handoff itself. Nothing starts on its own.</p>
        </li>
        <li>
          <h3>Out of date or no owner</h3>
          {list(j.outOfDate, "Nothing to clear.")}
        </li>
      </ol>
    </section>
  );
}
