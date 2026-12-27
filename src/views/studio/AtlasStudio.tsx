import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Icon, type IconName } from "../../components/Icon";
import { applyNavEdit, APPROVED_ICONS, describeNavEdit, diffNav, MAX_LABEL, resolveNav, visibleSidebar, type NavConfig, type NavEdit } from "../../studio/navigation";
import { canRedo, canUndo, record, redo, startHistory, undo, type History } from "../../studio/history";
import { STUDIO_RECOVERY, StudioConflict, studioStore, useStudio, type RevisionSource } from "../../studio/store";
import { formatDateTime } from "../../lib/timezone";
import "../../styles/studio.css";
import { ViewsCard } from "./WorkspaceViews";

/**
 * Settings → Atlas Studio (ATLAS-STUDIO-001, layout B picked by Khaneil 2026-12-19). Reorder, rename,
 * re-icon and hide sidebar sections; every change saves at once as a device revision, with undo, redo,
 * history and restore. Nothing here runs code, adds pages or grants anything: it edits presentation only.
 */
export function AtlasStudioView() {
  const studio = useStudio();
  const [history, setHistory] = useState<History<NavConfig>>(() => startHistory(studio.nav));
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<StudioConflict | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const savedRef = useRef(studio.revision);

  // Another window (or a restore) changed the file: start undo from the new state.
  useEffect(() => {
    if (studio.revision !== savedRef.current) {
      savedRef.current = studio.revision;
      setHistory((h) => (JSON.stringify(h.present) === JSON.stringify(studio.nav) ? h : startHistory(studio.nav)));
    }
  }, [studio.revision, studio.nav]);

  const items = useMemo(() => resolveNav(history.present), [history.present]);
  const movable = items.filter((i) => !i.locked).length;

  function persist(nav: NavConfig, summary: string, source: RevisionSource) {
    try {
      const s = studioStore().save(nav, summary, savedRef.current, source);
      savedRef.current = s.revision;
      setError(null);
      setAnnounce(summary);
      return true;
    } catch (e) {
      if (e instanceof StudioConflict) setConflict(e);
      else setError((e as Error).message);
      return false;
    }
  }

  function edit(e: NavEdit) {
    let next: NavConfig;
    try {
      next = applyNavEdit(history.present, e);
    } catch (err) {
      setError((err as Error).message);
      return;
    }
    const summary = describeNavEdit(e);
    if (persist(next, summary, "studio")) setHistory((h) => record(h, next, summary));
  }

  function step(dir: "undo" | "redo") {
    const h = dir === "undo" ? undo(history) : redo(history);
    if (h === history) return;
    const s = dir === "undo" ? history.past[history.past.length - 1] : history.future[0];
    if (persist(h.present, `${dir === "undo" ? "Undid" : "Redid"}: ${s.summary}`, dir)) setHistory(h);
  }

  function onKeys(e: ReactKeyboardEvent) {
    if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z" || (e.target as HTMLElement).tagName === "INPUT") return;
    e.preventDefault();
    step(e.shiftKey ? "redo" : "undo");
  }

  function rowKeys(e: ReactKeyboardEvent, id: string, index: number) {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    edit({ kind: "move", id, to: index + (e.key === "ArrowUp" ? -1 : 1) });
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-studio-row="${id}"]`)?.focus());
  }

  return (
    <div className="page studio" onKeyDown={onKeys}>
      <div className="page-head">
        <div>
          <div className="eyebrow">Settings · Atlas Studio</div>
          <h1>Atlas Studio</h1>
          <p className="lede">Arrange the sidebar your way. Changes save on this device as you make them, and you can undo or restore any earlier version. If a layout ever gets in the way, open Atlas with <code>?studio=off</code> to see the default sidebar.</p>
        </div>
      </div>
      <p className="sr-only" aria-live="polite">{announce}</p>

      {STUDIO_RECOVERY && <div className="studio-note warn" role="status">Recovery mode: the sidebar is showing the default layout for this visit (<code>?studio=off</code>). Your saved layout is untouched. Fix it below, or open Atlas normally to get it back.</div>}
      {studio.problem && <div className="studio-note warn" role="alert">{studio.problem}</div>}
      {error && <div className="studio-note warn" role="alert">{error} <button className="btn" onClick={() => setError(null)}>Dismiss</button></div>}
      {conflict && <ConflictCard conflict={conflict} onKeep={() => { setConflict(null); setHistory(startHistory(conflict.current.nav)); savedRef.current = conflict.current.revision; }} onApply={() => { const p = conflict.proposed; savedRef.current = conflict.current.revision; setConflict(null); if (persist(p, "Kept this window's sidebar after a conflict", "studio")) setHistory(startHistory(p)); }} />}

      <ViewsCard />

      <div className="studio-grid">
        <section className="card">
          <div className="card-head">
            <h2 className="grow">Sidebar</h2>
            <button className="btn" onClick={() => step("undo")} disabled={!canUndo(history)} aria-label="Undo" title="Undo (⌘Z)">↶ Undo</button>
            <button className="btn" onClick={() => step("redo")} disabled={!canRedo(history)} aria-label="Redo" title="Redo (⌘⇧Z)">↷ Redo</button>
          </div>
          <p className="muted small studio-hint">Drag a row, or focus it and press Option (Alt) with ↑ or ↓. Settings always stays at the bottom.</p>
          <ol className="studio-list" aria-label="Sidebar sections in order">
            {items.map((it, index) => {
              const s = it.section;
              return (
                <li
                  key={s.id}
                  data-studio-row={s.id}
                  tabIndex={0}
                  className={`studio-row${it.hidden ? " off" : ""}${dragId === s.id ? " dragging" : ""}${it.locked ? " locked" : ""}`}
                  draggable={!it.locked}
                  aria-label={`${s.label}, position ${index + 1} of ${items.length}${it.hidden ? ", hidden" : ""}${it.locked ? ", locked" : ""}`}
                  onKeyDown={(e) => !it.locked && rowKeys(e, s.id, index)}
                  onDragStart={(e) => { setDragId(s.id); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", s.id); }}
                  onDragEnd={() => setDragId(null)}
                  onDragOver={(e) => { if (dragId && !it.locked) e.preventDefault(); }}
                  onDrop={(e) => { e.preventDefault(); if (dragId && dragId !== s.id) edit({ kind: "move", id: dragId, to: Math.min(index, movable - 1) }); setDragId(null); }}
                >
                  <span className="studio-grip" aria-hidden>{it.locked ? <Icon name="lock" size={14} /> : "⋮⋮"}</span>
                  <Icon name={s.icon} size={18} />
                  <span className="grow studio-name">{s.label}{it.customized && !it.locked && <span className="chip studio-custom">custom</span>}</span>
                  <span className="studio-actions">
                  {it.locked ? (
                    <span className="chip">always shown</span>
                  ) : (
                    <>
                      <button className="btn studio-step" onClick={() => edit({ kind: "move", id: s.id, to: index - 1 })} disabled={index === 0} aria-label={`Move ${s.label} up`}>↑</button>
                      <button className="btn studio-step" onClick={() => edit({ kind: "move", id: s.id, to: index + 1 })} disabled={index >= movable - 1} aria-label={`Move ${s.label} down`}>↓</button>
                      <button className="btn" onClick={() => edit({ kind: "hide", id: s.id, hidden: !it.hidden })}>{it.hidden ? "Show" : "Hide"}</button>
                    </>
                  )}
                  <button className="btn" onClick={() => setEditing(editing === s.id ? null : s.id)} aria-expanded={editing === s.id}>Edit</button>
                  </span>
                  {editing === s.id && <ItemEditor key={s.id} id={s.id} label={s.label} icon={s.icon} onEdit={edit} onClose={() => setEditing(null)} />}
                </li>
              );
            })}
          </ol>
          <div className="studio-foot">
            <span className="muted small">{studio.revision ? `Saved · revision ${studio.revision}` : "Using the default sidebar"}</span>
            <button className="btn" onClick={() => edit({ kind: "reset" })} disabled={!history.present.sidebar.length}>Restore default sidebar</button>
          </div>
        </section>

        <aside className="card studio-preview" aria-label="Sidebar preview">
          <div className="eyebrow">Preview</div>
          <nav className="studio-mini">
            {visibleSidebar(history.present).map((s) => (
              <span key={s.id} className="studio-mini-item"><Icon name={s.icon} size={16} /><span>{s.label}</span></span>
            ))}
          </nav>
        </aside>
      </div>

      <HistoryCard current={studio.nav} />
    </div>
  );
}

function ItemEditor({ id, label, icon, onEdit, onClose }: { id: string; label: string; icon: IconName; onEdit: (e: NavEdit) => void; onClose: () => void }) {
  const [text, setText] = useState(label);
  const commit = () => text.trim() !== label && onEdit({ kind: "rename", id, label: text });
  return (
    <div className="studio-editor" onClick={(e) => e.stopPropagation()}>
      <label className="field">
        <span className="label">Name in the sidebar</span>
        <input value={text} maxLength={MAX_LABEL} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") { commit(); onClose(); } if (e.key === "Escape") onClose(); }} autoFocus />
      </label>
      <div className="label">Icon</div>
      <div className="studio-icons" role="radiogroup" aria-label="Icon">
        {APPROVED_ICONS.map((n) => (
          <button key={n} role="radio" aria-checked={n === icon} aria-label={n} className={`studio-icon${n === icon ? " on" : ""}`} onClick={() => onEdit({ kind: "icon", id, icon: n })}>
            <Icon name={n} size={16} />
          </button>
        ))}
      </div>
      <div className="studio-editor-actions">
        <button className="btn" onClick={() => { onEdit({ kind: "rename", id, label: null }); onEdit({ kind: "icon", id, icon: null }); onClose(); }}>Restore name and icon</button>
        <button className="btn primary" onClick={onClose}>Done</button>
      </div>
    </div>
  );
}

function HistoryCard({ current }: { current: NavConfig }) {
  const { revisions, revision } = useStudio();
  const [open, setOpen] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (!revisions.length) return null;
  return (
    <section className="card studio-history">
      <div className="card-head"><h2 className="grow">History</h2><span className="muted small">{revisions.length} kept on this device</span></div>
      {err && <div className="studio-note warn" role="alert">{err}</div>}
      <ol className="studio-revs">
        {revisions.map((r) => (
          <li key={r.revision}>
            <div className="studio-rev">
              <b>#{r.revision}</b>
              <span className="grow">{r.summary}</span>
              <span className="muted small">{formatDateTime(Date.parse(r.at))}</span>
              {r.revision === revision ? <span className="chip">current</span> : (
                <>
                  <button className="btn" onClick={() => setOpen(open === r.revision ? null : r.revision)} aria-expanded={open === r.revision}>Compare</button>
                  <button className="btn" onClick={() => { try { studioStore().restore(r.revision); setErr(null); } catch (e) { setErr((e as Error).message); } }}>Restore</button>
                </>
              )}
            </div>
            {open === r.revision && (
              <ul className="studio-diff">{diffNav(current, r.nav).map((d) => <li key={d}>{d}</li>)}</ul>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

function ConflictCard({ conflict, onKeep, onApply }: { conflict: StudioConflict; onKeep: () => void; onApply: () => void }) {
  const changes = diffNav(conflict.current.nav, conflict.proposed);
  return (
    <section className="card studio-conflict" role="alert">
      <div className="card-head"><h2 className="grow">The sidebar changed in another window</h2></div>
      <p className="muted small">{conflict.message}</p>
      <div className="label">Your change compared with the saved sidebar</div>
      <ul className="studio-diff">{changes.length ? changes.map((d) => <li key={d}>{d}</li>) : <li>No differences</li>}</ul>
      <div className="studio-editor-actions">
        <button className="btn" onClick={onKeep}>Keep the saved sidebar</button>
        <button className="btn primary" onClick={onApply}>Apply my change</button>
      </div>
    </section>
  );
}
