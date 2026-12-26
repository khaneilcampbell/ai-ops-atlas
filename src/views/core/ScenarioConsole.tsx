import { useMemo, useState } from "react";
import { buildScenario, DEFAULT_ASSUMPTIONS, scenarioMarkdown, type Assumptions, type Basis, type Figure, type ScenarioInput, type StrategyResult } from "../../intelligenceCore/scenarios";
import { formatDateTime } from "../../lib/timezone";
import { canRunMissions, createMission, type MissionsState } from "../../missions/client";
import { STANDALONE_REASON } from "../../strategy/goalLink";
import { DELIVERABLES } from "../../missions/templates";
import { EXECUTIVE_OWNER, MISSION_LIMITS } from "../../missions/types";
import { markdownPdf, savePdf } from "../../reports/pdf";
import { useAtlas } from "../../state";
import { taskService } from "../../tasks/store";
import { KHANEIL } from "../../tasks/types";

// Scenario planning in the Intelligence Core: try an objective against six ways of doing it before
// anything runs. Every number says where it comes from. A scenario changes nothing; turning it into a
// dry-run mission or Task Center tasks is a separate button, and both still wait for Khaneil.

const BASIS_LABEL: Record<Basis, string> = { recorded: "Recorded", assumption: "Assumption", estimate: "Estimate" };
const EXAMPLE = "Research the candle market and write a launch plan for the Benjaire store";

function Fig({ f, money = false, unit = "" }: { f: Figure; money?: boolean; unit?: string }) {
  return (
    <span className={`icore-scn-fig b-${f.basis}`} title={f.note}>
      {f.value === null ? "Unknown" : money ? `$${f.value.toFixed(2)}` : `${f.value}${unit}`}
      <small>{BASIS_LABEL[f.basis]}</small>
    </span>
  );
}

function Num({ label, value, onChange, step = 1, min = 0, max }: { label: string; value: number; onChange: (n: number) => void; step?: number; min?: number; max?: number }) {
  return (
    <label className="icore-scn-num">
      <span>{label}</span>
      <input type="number" inputMode="decimal" value={value} step={step} min={min} max={max} onChange={(e) => onChange(Math.max(min, Math.min(max ?? Infinity, Number(e.target.value) || 0)))} />
    </label>
  );
}

export function ScenarioConsole({ missions }: { missions: MissionsState }) {
  const { catalog } = useAtlas();
  const [objective, setObjective] = useState(EXAMPLE);
  const [budgetUsd, setBudget] = useState(5);
  const [maxOwnerHours, setHours] = useState(4);
  const [a, setA] = useState<Assumptions>(DEFAULT_ASSUMPTIONS);
  const [pick, setPick] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const history = useMemo(() => (missions.state === "ready" ? missions.value.missions : []), [missions]);
  const input: ScenarioInput = { objective, budgetUsd, maxOwnerHours, assumptions: a };
  const result = useMemo(() => buildScenario(input, history, Date.now()), [objective, budgetUsd, maxOwnerHours, a, history]); // eslint-disable-line react-hooks/exhaustive-deps
  const s = result.ok ? result.scenario : null;
  const chosen: StrategyResult | undefined = s?.strategies.find((r) => r.id === (pick ?? s.recommended)) ?? s?.strategies.find((r) => r.id === "balanced");
  const name = (id: string) => catalog.agents.find((x) => x.id === id)?.name ?? id;
  const order = (key: string) => { const i = s?.plan.tasks.findIndex((t) => t.key === key) ?? -1; return i < 0 ? 999 : i; };
  const title = (key: string) => s?.plan.tasks.find((t) => t.key === key)?.title ?? key;

  const exportPdf = async () => {
    if (!s) return;
    const md = scenarioMarkdown(s, input, formatDateTime(Date.now()));
    try {
      const saved = await savePdf(`Atlas scenario ${new Date().toISOString().slice(0, 10)}.pdf`, markdownPdf(md, `Scenario: ${s.objective}`.slice(0, 120)));
      setNote(saved ? "Scenario report saved as a PDF." : "Not saved.");
    } catch (e) {
      setNote(`Couldn't save the report: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  const copyMd = async () => {
    if (!s) return;
    try {
      await navigator.clipboard.writeText(scenarioMarkdown(s, input, formatDateTime(Date.now())));
      setNote("Scenario report copied as Markdown.");
    } catch {
      setNote("Copying isn't allowed here. Use Save as PDF instead.");
    }
  };
  const toMission = async () => {
    if (!s) return;
    setBusy(true);
    const r = await createMission({ objective: s.objective, mode: "dry_run", budgetUsd: Math.min(MISSION_LIMITS.maxMissionBudgetUsd, budgetUsd), noGoalReason: STANDALONE_REASON.scenario });
    setNote(r.ok ? "Created as a dry-run mission. Nothing runs until you approve its plan in the Task Center." : r.message);
    setBusy(false);
  };
  const toTasks = () => {
    if (!chosen) return;
    const made = chosen.manualSteps.map((t) =>
      taskService().create(
        {
          title: t.title.slice(0, 160),
          description: `Your step in the "${chosen.label}" scenario for: ${s!.objective}. Done when: ${t.acceptance.join("; ") || "you mark it done"}.`,
          priority: "medium",
          requiresApproval: true,
        },
        KHANEIL,
      ),
    );
    const ok = made.filter((r) => r.ok).length;
    setNote(`${ok} of ${made.length} tasks created in the Task Center. Each waits for your approval.`);
  };

  return (
    <section className="icore-card wide icore-exec icore-scn" aria-label="Scenario Planning">
      <header>
        <h3>Scenario Planning</h3>
        <span className="icore-fresh f-cached">Simulation only</span>
      </header>
      <div className="icore-scn-form">
        <label className="icore-scn-obj">
          <span>Objective</span>
          <textarea rows={2} value={objective} maxLength={2000} onChange={(e) => setObjective(e.target.value)} aria-label="Scenario objective" />
        </label>
        <Num label="Budget ($)" value={budgetUsd} step={0.5} max={MISSION_LIMITS.maxMissionBudgetUsd} onChange={setBudget} />
        <Num label="Your hours" value={maxOwnerHours} step={0.5} max={200} onChange={setHours} />
        <Num label="Min per approval" value={a.approvalMinutes} max={600} onChange={(n) => setA({ ...a, approvalMinutes: n })} />
        <Num label="Min per review" value={a.reviewMinutes} max={600} onChange={(n) => setA({ ...a, reviewMinutes: n })} />
        <Num label="Hours per step you do" value={a.manualHours} step={0.5} max={100} onChange={(n) => setA({ ...a, manualHours: n })} />
      </div>
      <p className="icore-exec-meta">
        Recorded: cost caps the engine enforces{s ? `, and ${s.history.tasks ? `${s.history.tasks} completed live tasks` : "no past live missions yet"}` : ""}. Assumption: the numbers above. Estimate: arithmetic over both. No model is called and nothing runs.
      </p>
      {!s ? (
        <p className="icore-exec-meta" role="alert">
          {result.ok ? null : result.problems.join(" ")}
        </p>
      ) : (
        <>
          <div className="icore-scn-table" role="table" aria-label="Strategy comparison">
            <div role="row" className="icore-scn-row head">
              <span role="columnheader">Strategy</span>
              <span role="columnheader">Steps</span>
              <span role="columnheader">Worst case</span>
              <span role="columnheader">Typical</span>
              <span role="columnheader">Your time</span>
              <span role="columnheader">Up to</span>
              <span role="columnheader">Fits</span>
            </div>
            {s.strategies.map((r) => (
              <button type="button" role="row" key={r.id} className={`icore-scn-row${chosen?.id === r.id ? " on" : ""}${s.recommended === r.id ? " rec" : ""}`} onClick={() => setPick(r.id)} aria-pressed={chosen?.id === r.id}>
                <span role="cell">
                  <b>{r.label}</b>
                  {s.recommended === r.id && <i className="icore-scn-tag">Recommended</i>}
                </span>
                <span role="cell">
                  {r.agentSteps.length} agent · {r.manualSteps.length} you
                </span>
                <span role="cell">
                  <Fig f={r.maxCostUsd} money />
                </span>
                <span role="cell">
                  <Fig f={r.typicalCostUsd} money />
                </span>
                <span role="cell">
                  <Fig f={r.ownerHours} unit=" h" />
                </span>
                <span role="cell">
                  <Fig f={r.maxDurationHours} unit=" h" />
                </span>
                <span role="cell" className={r.fitsBudget && r.fitsHours ? "ok" : "no"}>
                  {r.fitsBudget && r.fitsHours ? "Yes" : !r.fitsBudget ? "Over budget" : "Over your hours"}
                </span>
              </button>
            ))}
          </div>
          <p className="icore-scn-why selectable">{s.why}</p>
          {chosen && (
            <article className="icore-exec-card" aria-label={`Scenario detail: ${chosen.label}`}>
              <header>
                <b>{chosen.label}</b>
                <span className="icore-exec-state">{chosen.approvals} approval{chosen.approvals === 1 ? "" : "s"} by you</span>
              </header>
              <p className="icore-exec-sum">{chosen.note}</p>
              <dl className="icore-meet-facts">
                <dt>Steps and dependencies</dt>
                <dd>
                  <ol className="icore-scn-steps">
                    {[...chosen.agentSteps.map((t) => ({ t, who: name(t.agentId) })), ...chosen.manualSteps.map((t) => ({ t, who: EXECUTIVE_OWNER }))].sort((x, y) => order(x.t.key) - order(y.t.key)).map(({ t, who }) => (
                      <li key={t.key} className={who === EXECUTIVE_OWNER ? "you" : ""}>
                        <b>{t.title}</b> · {who}
                        {who !== EXECUTIVE_OWNER && t.maxCostUsd > 0 ? ` · cap $${t.maxCostUsd.toFixed(2)}` : ""}
                        {t.dependsOn.length ? <small> after {t.dependsOn.map(title).join(", ")}</small> : null}
                      </li>
                    ))}
                  </ol>
                </dd>
                <dt>Outputs</dt>
                <dd>{s.plan.deliverables.length ? s.plan.deliverables.map((d) => DELIVERABLES[d]?.label ?? d).join(", ") : "The mission report"}</dd>
                <dt>Success criteria</dt>
                <dd>{s.plan.successCriteria.join("; ") || "Not documented"}</dd>
                <dt>Risks</dt>
                <dd>
                  <ul>
                    {chosen.risks.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                    {s.plan.risk.items.map((r) => (
                      <li key={r.risk}>
                        {r.risk}: {r.mitigation}
                      </li>
                    ))}
                    {s.held.length > 0 && <li>Not planned, left for you to decide: {s.held.join(", ")}</li>}
                  </ul>
                </dd>
              </dl>
              <div className="icore-exec-actions">
                {chosen.agentSteps.length > 0 && chosen.manualSteps.length === 0 && (
                  <button type="button" disabled={busy || !canRunMissions()} onClick={toMission}>
                    Turn into a dry-run mission
                  </button>
                )}
                {chosen.manualSteps.length > 0 && (
                  <button type="button" onClick={toTasks}>
                    Create {chosen.manualSteps.length} task{chosen.manualSteps.length === 1 ? "" : "s"} for you
                  </button>
                )}
                <button type="button" onClick={exportPdf}>
                  Save as PDF
                </button>
                <button type="button" onClick={copyMd}>
                  Copy as Markdown
                </button>
              </div>
              {chosen.agentSteps.length > 0 && chosen.manualSteps.length === 0 && !canRunMissions() && <small className="icore-exec-meta">Missions are created from the hosted web page.</small>}
              {chosen.id === "high-resource" && <small className="icore-exec-meta">The mission planner decides the reviews itself; the extra reviews here show the cost of asking for them.</small>}
              {note && (
                <p className="icore-exec-meta" role="status">
                  {note}
                </p>
              )}
            </article>
          )}
        </>
      )}
    </section>
  );
}
