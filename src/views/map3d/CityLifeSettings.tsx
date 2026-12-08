import { PACE_CHOICES, setCityLife, useCityLife } from "../../lifestyle/citySettings";
import { useReducedMotion } from "../../lib/motion";
import { CityIntelligenceSettings } from "./CityIntelligenceSettings";

/**
 * City life settings (Living City step 8): pace of free time and a calm, non-animated map, then City intelligence.
 * This device only. Layout is Khaneil's pick "one page, two choices" (Dec 5): pill switches, numbers folded away.
 */
export function CityLifeSettings() {
  const { pace, calm } = useCityLife();
  const system = useReducedMotion();
  return (
    <div className="ca-life cl" role="group" aria-label="City life settings">
      <div className="cl-block">
        <span className="cl-label" id="cl-pace">
          Pace of city life
        </span>
        <div className="cl-seg" role="radiogroup" aria-labelledby="cl-pace">
          {PACE_CHOICES.map((c) => (
            <button key={c.pace} type="button" role="radio" aria-checked={pace === c.pace} className={pace === c.pace ? "on" : undefined} title={c.hint} onClick={() => setCityLife({ pace: c.pace })}>
              {c.label}
            </button>
          ))}
        </div>
        <p className="cl-hint">{PACE_CHOICES.find((c) => c.pace === pace)?.hint}. Real work always follows real runs.</p>
      </div>
      <label className="cl-row">
        <span>
          Calm map <small>{system ? "(on: Reduce motion is on in your system)" : "(no animation)"}</small>
        </span>
        <input type="checkbox" role="switch" className="cl-switch" checked={calm || system} disabled={system} onChange={(e) => setCityLife({ calm: e.target.checked })} />
      </label>
      <CityIntelligenceSettings />
    </div>
  );
}
