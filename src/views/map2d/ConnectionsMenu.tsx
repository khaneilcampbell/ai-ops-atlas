// The 2D map's Connections menu and its saved preferences. Moved out of Map.tsx.
import { useEffect, useRef } from "react";
import { type ConnectionType } from "../../catalog/types";
import { CONNECTION_LABEL, LINK_COLORS } from "../../lib/connections";

export interface LinkPrefs {
  on: boolean;
  types: Record<ConnectionType, boolean>;
  /** Selecting a building fades everything but it and its connections. */
  focus: boolean;
  paused: boolean;
}
export const LINK_DEFAULTS: LinkPrefs = { on: false, types: { github: true, agent: true, n8n: true, dependency: true }, focus: true, paused: false };

/** The toolbar's Connections popover: what to draw, focus mode and animation. */
export function ConnectionsMenu({ prefs, counts, types, picked, onChange, onClear, onClose }: {
  prefs: LinkPrefs;
  counts: Record<ConnectionType, number>;
  /** The colors this view draws; the key shows only these, plus red for failures. */
  types: readonly ConnectionType[];
  picked: boolean;
  onChange: (p: Partial<LinkPrefs>) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: PointerEvent) => !ref.current?.parentElement?.contains(e.target as Node) && onClose();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", esc);
    };
  }, [onClose]);
  const missing = types.filter((t) => !counts[t]);
  return (
    <div className="map-menu" ref={ref} role="dialog" aria-label="Connections">
      <label className="row strong">
        <input type="checkbox" checked={prefs.on} onChange={(e) => onChange({ on: e.target.checked })} />
        Show all connections in this view
      </label>
      <div className="group">
        {types.map((t) => (
          <label key={t} className="row">
            <input type="checkbox" checked={prefs.types[t]} onChange={(e) => onChange({ types: { ...prefs.types, [t]: e.target.checked } })} />
            <i className="swatch" style={{ background: LINK_COLORS[t].day }} />
            {CONNECTION_LABEL[t]}
            <span className="count">{counts[t] || "None yet"}</span>
          </label>
        ))}
        <div className="row key">
          <i className="swatch" style={{ background: LINK_COLORS.unhealthy.day }} />
          Failing, any kind
        </div>
      </div>
      <label className="row">
        <input type="checkbox" checked={prefs.focus} onChange={(e) => onChange({ focus: e.target.checked })} />
        Selected building only
      </label>
      <label className="row">
        <input type="checkbox" checked={prefs.paused} onChange={(e) => onChange({ paused: e.target.checked })} />
        Pause animation
      </label>
      <button className="text-btn" disabled={!picked} onClick={onClear}>
        Clear connection selection
      </button>
      <p className="note">
        Drawn only from catalog manifests and GitHub data. Moving dots mean recently verified activity; faint lines have no live data. Red needs a real failure.
        {missing.length > 0 &&
          ` Not declared yet: ${missing.map((t) => CONNECTION_LABEL[t]).join(", ")}. To add one, list agent ids under registry.responsibilities.dependencies, or add connections to a project, in catalog/*.yaml.`}
      </p>
    </div>
  );
}

/** Islands stand this far above the meadow. */
