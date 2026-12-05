import { MODE_CHOICES, modeMax, SERVER_CEILING, effectivePolicy, type IntelligenceMode, type ModelPolicy } from "../../socialIntelligence/policy";
import { costLabel, ideasLocked, limitsSummary, quietLabel, SHARE_CHOICES, shareChoiceOf, shareChoicePatch } from "../../socialIntelligence/panel";
import { resetCityIntelligence, setCityIntelligence, useCityIntelligence } from "../../socialIntelligence/settings";

/** Styles for the Ideas choice, in the folded limits (only the model-backed modes). */
const IDEA_STYLES = MODE_CHOICES.filter((c) => c.maxLevel >= 2);

/**
 * City Intelligence (inside City life settings): what agents share when they meet. One plain choice up front, today's
 * cost and quiet hours as chips, every number folded under "Limits and quiet hours". This device only, and it can only
 * choose LESS than the code allows: AI ideas stay locked until the Anthropic budget is raised and switched on in a
 * reviewed change, whatever is picked here. The engine applies the lower of the two on every session.
 */
export function CityIntelligenceSettings() {
  const p = useCityIntelligence();
  const eff = effectivePolicy(p);
  const locked = ideasLocked();
  const choice = shareChoiceOf(p);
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
    <div className="cl-block ci" role="group" aria-label="City intelligence settings">
      <span className="cl-label" id="ci-share">
        When agents meet, they share
      </span>
      <div className="cl-seg" role="radiogroup" aria-labelledby="ci-share">
        {SHARE_CHOICES.map((c) => {
          const off = c.choice === "ideas" && locked;
          return (
            <button
              key={c.choice}
              type="button"
              role="radio"
              aria-checked={choice === c.choice}
              className={choice === c.choice ? "on" : undefined}
              disabled={off}
              title={off ? "Locked until the AI budget is raised" : c.hint}
              onClick={() => setCityIntelligence(shareChoicePatch(c.choice, p))}
            >
              {c.label}
              {off && <span aria-hidden="true"> 🔒</span>}
            </button>
          );
        })}
      </div>
      <p className="cl-hint">
        {SHARE_CHOICES.find((c) => c.choice === choice)?.hint}
        {locked && choice !== "nothing" ? " Ideas unlock when the AI budget is raised." : ""}
      </p>
      <div className="cl-chips">
        <span className={`cl-chip${eff.paused ? " warn" : ""}`}>{costLabel(p)}</span>
        <span className="cl-chip">{quietLabel(eff.quietHours)}</span>
      </div>
      <details className="cl-fold">
        <summary>
          <span>Limits and quiet hours</span>
          <small>{limitsSummary(p)}</small>
        </summary>
        <div className="ci-grid">
          {num("dailyUsd", "Daily spend limit", 0.05, "USD", SERVER_CEILING.dailyUsd)}
          {num("maxConcurrent", "Sessions at once", 1, "sessions", SERVER_CEILING.maxConcurrent)}
          {num("cooldownMin", "Cooldown", 15, "minutes")}
          {num("maxTurns", "Most turns", 1, "turns", SERVER_CEILING.maxTurns)}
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
          <label className="ci-num">
            <span>Idea style</span>
            <select value={modeMax(p.mode) >= 2 ? p.mode : "balanced"} disabled={locked} onChange={(e) => setCityIntelligence({ enabled: true, mode: e.target.value as IntelligenceMode })}>
              {IDEA_STYLES.map((c) => (
                <option key={c.mode} value={c.mode} title={c.hint}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label className="ci-num">
            <span>Models</span>
            <select value={p.modelPolicy} disabled={locked} onChange={(e) => setCityIntelligence({ modelPolicy: e.target.value as ModelPolicy })}>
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
        </div>
        <label className="cl-check">
          <input type="checkbox" checked={p.crossDepartment} onChange={(e) => setCityIntelligence({ crossDepartment: e.target.checked })} /> Share across departments (private knowledge stays in its department)
        </label>
        <label className="cl-check">
          <input type="checkbox" checked={p.autoConsolidate} onChange={(e) => setCityIntelligence({ autoConsolidate: e.target.checked })} /> Note what each agent learned in its memory
        </label>
        <label className="cl-check">
          <input type="checkbox" checked={p.opportunityDiscovery} onChange={(e) => setCityIntelligence({ opportunityDiscovery: e.target.checked })} /> Look for opportunities across findings
        </label>
        <button type="button" className="btn small ghost" onClick={resetCityIntelligence}>
          Reset to safe defaults
        </button>
      </details>
      <div className="cl-foot">
        <p className="cl-hint">Saved on this device. Spending limits are enforced where sessions run, not by this panel.</p>
        <button type="button" className={`cl-pause${p.paused ? " on" : ""}`} onClick={() => setCityIntelligence({ paused: !p.paused })} aria-pressed={p.paused}>
          {p.paused ? "Resume" : "Pause all"}
        </button>
      </div>
    </div>
  );
}
