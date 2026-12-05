import { useId } from "react";
import { MODE_CHOICES, modeMax, SERVER_CEILING, effectivePolicy, type ModelPolicy } from "../../socialIntelligence/policy";
import { resetCityIntelligence, setCityIntelligence, useCityIntelligence } from "../../socialIntelligence/settings";

/**
 * City Intelligence (inside City life settings): how agents share knowledge when they meet. This device only, and it
 * can only choose LESS than the code allows: model levels stay off until the Anthropic budget is raised and switched
 * on in a reviewed change, whatever is picked here. The engine applies the lower of the two on every session.
 */
export function CityIntelligenceSettings() {
  const p = useCityIntelligence();
  const eff = effectivePolicy(p);
  const name = useId();
  const ceilingMax = modeMax(SERVER_CEILING.mode);
  const num = (key: "dailyUsd" | "maxConcurrent" | "cooldownMin" | "maxTurns", label: string, step: number, unit: string, codeMax?: number) => (
    <label className="ci-num">
      <span>{label}</span>
      <input type="number" min={0} step={step} value={p[key]} onChange={(e) => setCityIntelligence({ [key]: Number(e.target.value) })} />
      <small>
        {unit}
        {codeMax !== undefined && eff[key] < p[key] ? ` · code limit ${codeMax}` : ""}
      </small>
    </label>
  );
  return (
    <fieldset className="ca-life ci" aria-label="City intelligence settings">
      <legend className="sub">City intelligence</legend>
      <label className="ca-life-calm">
        <input type="checkbox" checked={p.enabled} onChange={(e) => setCityIntelligence({ enabled: e.target.checked })} /> Agents share knowledge when they meet
      </label>
      <div className="ca-freechoices" role="radiogroup" aria-label="Intelligence mode">
        {MODE_CHOICES.map((c) => (
          <label key={c.mode} className={p.mode === c.mode ? "on" : undefined} title={c.hint}>
            <input type="radio" name={name} checked={p.mode === c.mode} onChange={() => setCityIntelligence({ mode: c.mode })} /> {c.label}
          </label>
        ))}
      </div>
      <p className="sub hint">
        {MODE_CHOICES.find((c) => c.mode === p.mode)?.hint}
        {modeMax(p.mode) > ceilingMax ? " Model discussions are off until the Anthropic budget is raised, so this runs as Passive for now." : ""}
      </p>
      <div className="ci-grid">
        {num("dailyUsd", "Daily spend limit", 0.05, "USD", SERVER_CEILING.dailyUsd)}
        {num("maxConcurrent", "Sessions at once", 1, "sessions", SERVER_CEILING.maxConcurrent)}
        {num("cooldownMin", "Cooldown", 15, "minutes")}
        {num("maxTurns", "Most turns", 1, "turns", SERVER_CEILING.maxTurns)}
        <label className="ci-num">
          <span>Models</span>
          <select value={p.modelPolicy} onChange={(e) => setCityIntelligence({ modelPolicy: e.target.value as ModelPolicy })}>
            <option value="economical">Economical</option>
            <option value="balanced">Balanced</option>
            <option value="capable">Capable (high-value only)</option>
          </select>
        </label>
        <label className="ci-num">
          <span>Notify me</span>
          <select value={p.notify} onChange={(e) => setCityIntelligence({ notify: e.target.value as "off" | "opportunities" | "all" })}>
            <option value="off">Never</option>
            <option value="opportunities">New opportunities</option>
            <option value="all">Every session</option>
          </select>
        </label>
        <label className="ci-num">
          <span>Quiet from</span>
          <input type="number" min={0} max={23} value={p.quietHours?.[0] ?? 22} onChange={(e) => setCityIntelligence({ quietHours: [Number(e.target.value), p.quietHours?.[1] ?? 7] })} />
          <small>hour</small>
        </label>
        <label className="ci-num">
          <span>Quiet until</span>
          <input type="number" min={0} max={23} value={p.quietHours?.[1] ?? 7} onChange={(e) => setCityIntelligence({ quietHours: [p.quietHours?.[0] ?? 22, Number(e.target.value)] })} />
          <small>hour</small>
        </label>
      </div>
      <label className="ca-life-calm">
        <input type="checkbox" checked={p.crossDepartment} onChange={(e) => setCityIntelligence({ crossDepartment: e.target.checked })} /> Share across departments (private knowledge always stays in its department)
      </label>
      <label className="ca-life-calm">
        <input type="checkbox" checked={p.autoConsolidate} onChange={(e) => setCityIntelligence({ autoConsolidate: e.target.checked })} /> Note what each agent learned in its memory
      </label>
      <label className="ca-life-calm">
        <input type="checkbox" checked={p.opportunityDiscovery} onChange={(e) => setCityIntelligence({ opportunityDiscovery: e.target.checked })} /> Look for opportunities across findings
      </label>
      <div className="ci-actions">
        <button className={`btn small${p.paused ? "" : " danger"}`} onClick={() => setCityIntelligence({ paused: !p.paused })} aria-pressed={p.paused}>
          {p.paused ? "Resume" : "Emergency pause"}
        </button>
        <button className="btn small ghost" onClick={resetCityIntelligence}>
          Reset to safe defaults
        </button>
      </div>
      <p className="sub hint">Saved on this device. Real spending limits are enforced where sessions run, never only here.</p>
    </fieldset>
  );
}
