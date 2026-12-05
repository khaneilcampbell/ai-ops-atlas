import { useId } from "react";
import { PACE_CHOICES, setCityLife, useCityLife } from "../../lifestyle/citySettings";
import { useReducedMotion } from "../../lib/motion";
import { CityIntelligenceSettings } from "./CityIntelligenceSettings";

/** City life settings (Living City step 8): pace of free time and a calm, non-animated map. This device only. */
export function CityLifeSettings() {
  const { pace, calm } = useCityLife();
  const system = useReducedMotion();
  const name = useId();
  return (
    <div className="ca-life" role="group" aria-label="City life settings">
      <fieldset>
        <legend className="sub">Pace of city life</legend>
        <div className="ca-freechoices">
          {PACE_CHOICES.map((c) => (
            <label key={c.pace} className={pace === c.pace ? "on" : undefined} title={c.hint}>
              <input type="radio" name={name} checked={pace === c.pace} onChange={() => setCityLife({ pace: c.pace })} /> {c.label}
            </label>
          ))}
        </div>
        <p className="sub hint">{PACE_CHOICES.find((c) => c.pace === pace)?.hint}. Real work always follows verified runs on real time.</p>
      </fieldset>
      <label className="ca-life-calm">
        <input type="checkbox" checked={calm || system} disabled={system} onChange={(e) => setCityLife({ calm: e.target.checked })} /> Calm map: stop the animation (redraws when you move the camera)
      </label>
      {system && <p className="sub hint">On because Reduce motion is on in your system settings.</p>}
      <p className="sub hint">Saved on this device only.</p>
      <CityIntelligenceSettings />
    </div>
  );
}
