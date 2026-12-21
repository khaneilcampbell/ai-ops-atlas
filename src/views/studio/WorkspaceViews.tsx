import { useEffect } from "react";
import { Icon } from "../../components/Icon";
import { SECTIONS, type Section } from "../../lib/sections";
import { useAtlas } from "../../state";
import { resolveNav, visibleSidebar } from "../../studio/navigation";
import { STUDIO_RECOVERY, StudioConflict, studioStore, useSectionLabel, useStudio } from "../../studio/store";
import { currentView, navForView, WORKSPACE_VIEWS, type WorkspaceView } from "../../studio/views";
import "../../styles/views.css";

// Workspace views (design v2, 2026-12-21): Executive, Operator, Engineer and Classic, saved as Atlas
// Studio layouts on this device. Picking one only changes the left pane and the page that opens;
// permissions, approvals, budgets and the emergency stop are the same in every view.

/** Switches to a view: saves its layout as a Studio revision, then opens its first page. */
export function useSwitchView(): (v: WorkspaceView) => string | null {
  const { setView } = useAtlas();
  return (v) => {
    const store = studioStore();
    try {
      store.save(navForView(v), `Switched to the ${v.label} view`, store.get().revision);
    } catch (e) {
      if (!(e instanceof StudioConflict)) return (e as Error).message;
      store.save(navForView(v), `Switched to the ${v.label} view`, e.current.revision);
    }
    setView(v.firstPage);
    return null;
  };
}

/** Which view is in use, or null for a hand-made Studio layout. */
export function useCurrentView() {
  const { nav } = useStudio();
  return STUDIO_RECOVERY ? "classic" : currentView(nav);
}

/** The Views card on Settings → Atlas Studio: one card per view with its left pane and a Use button. */
export function ViewsCard() {
  const current = useCurrentView();
  const use = useSwitchView();
  return (
    <section className="card views-card" aria-labelledby="views-title">
      <div className="card-head">
        <div className="grow">
          <h2 id="views-title">Views</h2>
          <p className="muted small">A view is a saved Studio layout: the left pane and the page that opens first. It only changes what you see first.</p>
        </div>
      </div>
      <div className="views-grid">
        {WORKSPACE_VIEWS.map((v) => {
          const pane = visibleSidebar(navForView(v));
          const on = current === v.id;
          return (
            <article key={v.id} className={`view-card${on ? " on" : ""}`} data-view={v.id}>
              <div className="view-pane" aria-hidden>
                {pane.map((s) => (
                  <span key={s.id}>
                    <Icon name={s.icon} size={15} />
                    <small>{s.label}</small>
                  </span>
                ))}
                {v.sidebar.length > 0 && (
                  <span>
                    <Icon name="more" size={15} />
                    <small>All</small>
                  </span>
                )}
              </div>
              <div className="view-text">
                <div className="view-top">
                  <span className="view-eyebrow">{v.label}</span>
                  {on ? <span className="view-inuse"><span className="dot" />In use</span> : <button type="button" className="btn" onClick={() => use(v)} aria-label={`Use the ${v.label} view`}>Use</button>}
                </div>
                <h3>{v.tagline}</h3>
                <p>{v.opensOn}</p>
                <p className="muted small">{v.sidebar.length ? `Left pane: ${pane.filter((s) => s.id !== "settings").map((s) => s.label).join(", ")}. Every other page is under All.` : "Left pane: every section, as today."}</p>
              </div>
            </article>
          );
        })}
      </div>
      <ul className="views-promises">
        <li><Icon name="check" size={14} />Permissions and agent grants never change with a view</li>
        <li><Icon name="check" size={14} />Approvals, budgets and the emergency stop work in every view</li>
        <li><Icon name="check" size={14} />Classic is the default; <code>?studio=off</code> shows it for one visit</li>
      </ul>
    </section>
  );
}

/** The sections a view leaves out of the left pane, still one tap away. */
export function useHiddenSections(): Section[] {
  const { nav } = useStudio();
  if (STUDIO_RECOVERY) return [];
  return resolveNav(nav).filter((i) => i.hidden).map((i) => i.section);
}

/** "All" in the left pane: every section, the view in use and a way to switch. */
export function AllSections({ onOpen, onClose }: { onOpen: (s: Section) => void; onClose: () => void }) {
  const { nav } = useStudio();
  const labelOf = useSectionLabel();
  const current = useCurrentView();
  const use = useSwitchView();
  const { setView } = useAtlas();
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const all = resolveNav(nav).map((i) => i.section);
  const top = ["map", "overview", "business"].map((id) => SECTIONS.find((s) => s.id === id)!);
  return (
    <>
      <div className="scrim all-scrim" onClick={onClose} />
      <div className="all-sheet" role="dialog" aria-label="All sections">
        <div className="all-head">
          <span className="views-eyebrow">All of Atlas</span>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" size={14} /></button>
        </div>
        <ul className="all-list">
          {[...top, ...all].map((s) => (
            <li key={s.id}>
              <button type="button" onClick={() => { onOpen(s); onClose(); }}>
                <Icon name={s.icon} size={16} />
                <span>{labelOf(s)}</span>
                <small>{s.tabs.length > 1 ? s.tabs.map((t) => t.label).join(" · ") : ""}</small>
              </button>
            </li>
          ))}
        </ul>
        <div className="all-views" role="group" aria-label="View">
          <span className="views-eyebrow">View</span>
          {WORKSPACE_VIEWS.map((v) => (
            <button key={v.id} type="button" className={current === v.id ? "on" : undefined} aria-pressed={current === v.id} onClick={() => { use(v); onClose(); }}>{v.label}</button>
          ))}
          <button type="button" className="all-studio" onClick={() => { setView("studio"); onClose(); }}>Atlas Studio</button>
        </div>
      </div>
    </>
  );
}
