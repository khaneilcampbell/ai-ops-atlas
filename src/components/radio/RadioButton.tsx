import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Icon } from "../Icon";
import { radio, useRadio } from "../../radio/engine";
import "../../styles/radio.css";

// Atlas Radio's header button. The panel's code (and Apple's MusicKit script) load only when the
// button is first pressed, so the map's first paint is untouched. The panel can close and reopen
// without affecting playback, which the engine owns.
const RadioPanel = lazy(() => import("./RadioPanel").then((m) => ({ default: m.RadioPanel })));

export function RadioButton() {
  const s = useRadio();
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  // A connected account comes back quietly a few seconds after launch (if allowed in settings).
  useEffect(() => {
    const t = setTimeout(() => radio().restoreOnLaunch(), 4000);
    return () => clearTimeout(t);
  }, []);

  const playing = s.state === "playing";
  const label = playing && s.nowPlaying ? `Atlas Radio: playing ${s.nowPlaying.title} by ${s.nowPlaying.artist}` : "Atlas Radio";
  const toggle = () => {
    setLoaded(true);
    setOpen((o) => !o);
  };

  return (
    <div className="radio-anchor">
      <button ref={button} className={`icon-btn radio-btn${playing ? " playing" : ""}${open ? " open" : ""}`} onClick={toggle} aria-label={label} title={label} aria-expanded={open} aria-haspopup="dialog">
        <Icon name="music" size={16} />
        {playing && <span className="radio-eq" aria-hidden><i /><i /><i /></span>}
      </button>
      {s.prefs.miniPlayer && playing && s.nowPlaying && !open && (
        <button className="radio-chip" onClick={toggle} title={label}>
          <span className="radio-chip-title">{s.nowPlaying.title}</span>
          <span className="radio-chip-artist">{s.nowPlaying.artist}</span>
        </button>
      )}
      {loaded && (
        <Suspense fallback={open ? <div className="radio-panel radio-loading" role="status">Loading Atlas Radio…</div> : null}>
          <RadioPanel open={open} onClose={() => { setOpen(false); button.current?.focus(); }} />
        </Suspense>
      )}
    </div>
  );
}
