/**
 * Atlas Showcase, layout A "Guided tour" (Khaneil's pick, 2026-12-18). Full-screen, read-only chapters
 * that click through like a deck. It reads only the allow-listed snapshot (src/showcase/snapshot.ts):
 * no fetch, no store, no writes. Showcase.test.tsx proves that.
 */
import { useCallback, useEffect, useState } from "react";
import { ARCHITECTURE, CHAPTERS, CHECKED_ON, departments, FLAGSHIP, GOVERNANCE, STACK, type Chapter } from "../../showcase/snapshot";

export function Showcase({ onClose, onOpenCity, start = 0 }: { onClose: () => void; onOpenCity?: () => void; start?: number }) {
  const [at, setAt] = useState(start);
  const last = CHAPTERS.length - 1;
  const go = useCallback((n: number) => setAt(Math.max(0, Math.min(last, n))), [last]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight" || e.key === "PageDown") go(at + 1);
      else if (e.key === "ArrowLeft" || e.key === "PageUp") go(at - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [at, go, onClose]);
  const ch = CHAPTERS[at];
  return (
    <div className="showcase" role="dialog" aria-modal="true" aria-label="Atlas Showcase">
      <header className="showcase-bar">
        <b className="showcase-brand">Atlas</b>
        <span className="showcase-ro">Showcase · read-only</span>
        <span className="showcase-where">Chapter {at + 1} of {CHAPTERS.length} · {ch.title}</span>
        <button type="button" className="showcase-exit" onClick={onClose}>Exit showcase</button>
      </header>
      <main className="showcase-stage">
        <nav className="showcase-steps" aria-label="Chapters">
          {CHAPTERS.map((c, i) => (
            <button key={c.id} type="button" className={i <= at ? "on" : undefined} aria-current={i === at ? "step" : undefined} aria-label={c.title} title={c.title} onClick={() => go(i)} />
          ))}
        </nav>
        <h1 className="showcase-headline">{ch.headline}</h1>
        <p className="showcase-lead">{ch.lead}</p>
        <ChapterBody chapter={ch} onOpenCity={onOpenCity} />
        <div className="showcase-nav">
          {at > 0 && <button type="button" className="showcase-btn ghost" onClick={() => go(at - 1)}>← {CHAPTERS[at - 1].title}</button>}
          {at < last ? <button type="button" className="showcase-btn" onClick={() => go(at + 1)}>{CHAPTERS[at + 1].title} →</button> : <button type="button" className="showcase-btn" onClick={onClose}>Finish</button>}
        </div>
        <Skyline />
        <p className="showcase-note">Production numbers checked {CHECKED_ON}. The city is a visualization of the agent organization, not a record of work.</p>
      </main>
    </div>
  );
}

function ChapterBody({ chapter, onOpenCity }: { chapter: Chapter; onOpenCity?: () => void }) {
  if (chapter.metrics) {
    return (
      <div className="showcase-metrics">
        {chapter.metrics.map((m) => (
          <div key={m.label} className="showcase-card">
            <b>{m.value}</b>
            <span>{m.label}</span>
            <small>{m.source}</small>
          </div>
        ))}
        {chapter.id === "governance" && (
          <ul className="showcase-list wide">
            {GOVERNANCE.map((g) => <li key={g.control}><b>{g.control}.</b> {g.how}</li>)}
          </ul>
        )}
      </div>
    );
  }
  switch (chapter.id) {
    case "city":
      return onOpenCity ? <button type="button" className="showcase-btn ghost inline" onClick={onOpenCity}>Open the live city</button> : null;
    case "architecture":
      return (
        <ol className="showcase-flow">
          {ARCHITECTURE.map((a) => <li key={a.layer}><b>{a.layer}</b><span>{a.parts}</span></li>)}
        </ol>
      );
    case "agents":
      return (
        <div className="showcase-grid">
          {departments().map((d) => (
            <div key={d.id} className="showcase-card dept">
              <b>{d.name}</b>
              <span>{d.leads.join("; ") || "Not documented"}</span>
              <small>{d.duty}</small>
              <em className={d.live ? "live" : undefined}>{d.live ? "Live work today" : "Contract only"}</em>
            </div>
          ))}
        </div>
      );
    case "stack":
      return <div className="showcase-chips">{STACK.map((s) => <span key={s}>{s}</span>)}</div>;
    case "flagship":
      return (
        <div className="showcase-flagship">
          <ol className="showcase-flow steps">
            {FLAGSHIP.steps.map((s) => <li key={s.step}><b>{s.step}</b><span>{s.who}: {s.what}</span></li>)}
          </ol>
          <div className="showcase-card">
            <b>{FLAGSHIP.liveRun ? FLAGSHIP.liveRun.result : "Live run pending"}</b>
            <span>{FLAGSHIP.liveRun ? `${FLAGSHIP.liveRun.date} · ${FLAGSHIP.liveRun.costUsd}` : `Budget cap $${FLAGSHIP.budgetUsd.toFixed(2)}, approved by the owner`}</span>
            <small>{FLAGSHIP.liveRun ? FLAGSHIP.liveRun.source : `Mission ${FLAGSHIP.id}`}</small>
          </div>
        </div>
      );
    default:
      return null;
  }
}

/** Decorative skyline in the Atlas palette; the real 3D city opens from the City chapter. */
function Skyline() {
  return (
    <div className="showcase-skyline" aria-hidden>
      {[150, 230, 120, 300, 180, 260, 140].map((h, i) => <i key={i} className={i === 3 ? "gold" : undefined} style={{ height: h }} />)}
    </div>
  );
}
