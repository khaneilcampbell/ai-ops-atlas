import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";
import { relative } from "../lib/time";
import { useLiveStatus } from "../live/feed";
import { headerStatus } from "../lib/headerStatus";

/**
 * One status button for the header (Khaneil, Dec 21, "a tidy header", mockup gap 3): CI, the live
 * feed, the GitHub sync, the Showcase and the tutorial sit in its menu instead of six pills. The
 * button's color is the worst of CI, sync and live. Every action here is one the header already had.
 */
export interface StatusMenuProps {
  ci: { failing: string[]; passing: number; checked: number };
  sync: { text: string; coverage: string; failing: number; title: string };
  refreshing: boolean;
  platform: string;
  compact?: boolean;
  onRefresh: () => void;
  onOpenCI: () => void;
  onShowcase: () => void;
  onTutorial: () => void;
}

export function StatusMenu({ ci, sync, refreshing, platform, compact = false, onRefresh, onOpenCI, onShowcase, onTutorial }: StatusMenuProps) {
  const live = useLiveStatus();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const status = headerStatus({ ciFailing: ci.failing.length, syncFailing: refreshing ? 0 : sync.failing, live: live.state });
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", away);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("mousedown", away);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);
  const act = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  const showLive = !(live.state === "off" && !live.message);
  const liveTitle = live.state === "live" ? "Live updates on" : live.state === "connecting" ? "Live updates connecting…" : live.state === "error" ? "Live updates paused" : "Live updates off";
  const liveNote = live.state === "live" ? (live.last ? `Latest: ${live.last.text} (${relative(live.last.at)})` : "Nothing new since this window opened") : live.state === "error" ? "Atlas tries again on its own" : live.message ?? "";
  return (
    <div className="status-menu" ref={box}>
      <button
        type="button"
        className={`status-menu-btn ${status.level}`}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={`Status: ${status.label}`}
        title={`Status: ${status.label}. CI, live updates, sync, Showcase and tutorial.`}
        onClick={() => setOpen(!open)}
      >
        <span className="dot" />
        {compact ? (status.count ? <span>{status.count}</span> : null) : <span>{status.label}</span>}
        {!compact && <span aria-hidden>▾</span>}
      </button>
      {open && (
        <div className="status-menu-list" role="dialog" aria-label="Atlas status">
          <div className="status-row">
            <span className={`dot ${ci.failing.length ? "bad" : ci.checked ? "good" : ""}`} />
            <div className="grow">
              <b>{ci.failing.length ? `CI: ${ci.failing.length} failing` : ci.checked ? `CI: ${ci.passing} of ${ci.checked} passing` : "CI not checked yet"}</b>
              <small>{ci.failing.length ? ci.failing.join(", ") : "Latest runs on each repository's main branch"}</small>
            </div>
            <button type="button" className="status-act" onClick={act(onOpenCI)}>Open</button>
          </div>
          {showLive && (
            <div className="status-row">
              <span className={`dot ${live.state === "live" ? "good" : live.state === "error" ? "warn" : ""}`} />
              <div className="grow">
                <b>{liveTitle}</b>
                {liveNote && <small>{liveNote}</small>}
              </div>
            </div>
          )}
          <div className="status-row" title={sync.title}>
            <span className={`dot ${sync.failing && !refreshing ? "warn" : "good"}`} />
            <div className="grow">
              <b>{sync.text}</b>
              <small>{sync.coverage}{platform !== "Desktop" ? ` · ${platform.toLowerCase()}` : ""}</small>
            </div>
            <button type="button" className="status-act" onClick={onRefresh} disabled={refreshing} aria-label="Refresh GitHub data">
              <Icon name="refresh" size={13} className={refreshing ? "spin" : undefined} /> Refresh
            </button>
          </div>
          <div className="status-row">
            <span className="status-glyph"><Icon name="play" size={11} /></span>
            <div className="grow"><b>Showcase</b><small>A read-only tour of Atlas</small></div>
            <button type="button" className="status-act" onClick={act(onShowcase)} aria-label="Open the Atlas Showcase">Open</button>
          </div>
          <div className="status-row">
            <span className="status-glyph">?</span>
            <div className="grow"><b>Tutorial</b><small>A walk through Atlas, nine steps</small></div>
            <button type="button" className="status-act" onClick={act(onTutorial)}>Start</button>
          </div>
        </div>
      )}
    </div>
  );
}
