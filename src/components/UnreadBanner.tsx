import { useState } from "react";
import { unreadHeadline, type UnreadSource } from "../commandCenter/unread";
import "../styles/unread-banner.css";

/**
 * Says once which sources this page couldn't read (Khaneil, Dec 21, gap 5), so the cards below can
 * show a dash. "Why?" lists each source with its exact reason, the same detail the page showed before.
 */
export function UnreadBanner({ sources, onRetry, compact = false }: { sources: readonly UnreadSource[]; onRetry?: () => void; compact?: boolean }) {
  const [why, setWhy] = useState(false);
  if (!sources.length) return null;
  return (
    <div className={`unread-banner${compact ? " compact" : ""}`} role="status">
      <span className="unread-i" aria-hidden>i</span>
      <div className="grow">
        <b>{unreadHeadline(sources)}</b> Atlas shows only what it could read, so a dash means unknown, not zero.
        <div className="unread-actions">
          <button type="button" className="unread-act" aria-expanded={why} onClick={() => setWhy(!why)}>Why?</button>
          {onRetry && <button type="button" className="unread-act" onClick={onRetry}>Try again</button>}
        </div>
        {why && (
          <ul className="unread-why">
            {sources.map((s) => (
              <li key={s.name}><b>{s.name}</b> {s.why}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
