import { useMemo } from "react";
import { EXEC_ASSESS_TEMPLATE, EXEC_TOOL_LABELS, yusufProfile, YUSUF_ID, type ExecFinding } from "../executive/yusufProfile";
import { useMissions } from "../missions/client";
import type { Agent } from "../catalog/types";
import { identityFor } from "../registry/identity";
import { useAtlas } from "../state";
import "../styles/observability.css";

// Yusuf's profile inside his Overview (no new tab), layout A "Journey in Overview" (Khaneil picked it
// 2026-12-30, ATLAS-EXEC-002): three plain answers, numbered steps, details folded. Read only. There is no
// Start button yet: starting a run from here would be a new action, so it waits for Khaneil's approval.

const SEVERITY_PILL: Record<string, string> = { high: "ob-pill warn", medium: "ob-pill warn", low: "ob-pill" };

function ownerName(id: string | null, agents: readonly Agent[]): string {
  if (!id) return "";
  if (id === "khaneil") return "Khaneil";
  return identityFor(id, agents).name;
}

function Finding({ f, agents }: { f: ExecFinding; agents: readonly Agent[] }) {
  return (
    <li>
      <span className="n" aria-hidden="true">
        •
      </span>
      <span>
        {f.severity && <span className={SEVERITY_PILL[f.severity]} style={{ marginLeft: 0, marginRight: 6 }}>{f.severity}</span>}
        <b>{f.problem}</b>
        <span className="text">
          {f.owner ? ` · ${ownerName(f.owner, agents)}` : ""}
          {f.needsKhaneil ? " · needs you" : ""}
        </span>
      </span>
    </li>
  );
}

/** Shown only on Yusuf's profile; other agents read nothing (the missions overview isn't polled for them). */
export function YusufDashboard({ agentId }: { agentId: string }) {
  return agentId === YUSUF_ID ? <YusufJourney /> : null;
}

function YusufJourney() {
  const { data, refresh } = useMissions();
  const { catalog } = useAtlas();
  const p = useMemo(() => yusufProfile(data), [data]);
  const tools = Object.values(EXEC_TOOL_LABELS);
  return (
    <section className="ob-card" aria-label="What Yusuf is doing" style={{ marginBottom: 16 }}>
      <div className="eyebrow">Chief of Staff · from Atlas's mission records</div>
      <h3 className="ob-title">What Yusuf is doing</h3>
      <div className="ob-answers wide">
        {p.answers.map((a) => (
          <div key={a.label} className={`ob-answer ${a.tone}`}>
            <div className="q">{a.label}</div>
            <div className="num">{a.big}</div>
            <div className="why selectable">{a.why}</div>
          </div>
        ))}
      </div>
      {p.unreadable && (
        <p className="muted small">
          <button type="button" className="btn" onClick={refresh}>
            Try again
          </button>
        </p>
      )}
      <ol className="ob-steps">
        <li>
          <span className="n">1</span>
          <span>
            <b>Latest findings</b>
            {!p.latest ? (
              <span className="text"> · None yet. His first assessment fills this in.</span>
            ) : p.latest.failed ? (
              <span className="text selectable"> · {p.latest.missionCode} didn't finish: {p.latest.error}</span>
            ) : p.latest.findings.length === 0 ? (
              <span className="text"> · {p.latest.missionCode} found no gaps.</span>
            ) : (
              <ol className="ob-steps" style={{ marginTop: 4 }}>
                {p.latest.findings.map((f, i) => (
                  <Finding key={`${f.id}-${i}`} f={f} agents={catalog.agents} />
                ))}
              </ol>
            )}
          </span>
        </li>
        <li>
          <span className="n">2</span>
          <span>
            <b>Run an assessment</b>
            <span className="text">
              {" "}
              · Missions › New mission, template {EXEC_ASSESS_TEMPLATE}. One call on Gemini's free tier (4 a day at most), read-only, no schedule.
              {p.running ? ` Running now: ${p.running.missionCode}.` : ""}
            </span>
          </span>
        </li>
        <li>
          <span className="n">3</span>
          <span>
            <b>What he can use</b>
            <span className="text"> · {tools.length} read-only tools · Gemini free tier for the assessment · Claude Haiku for Ask Atlas ($0.25 a month)</span>
          </span>
        </li>
      </ol>
      <details className="ob-details">
        <summary>Tools, models and limits</summary>
        <table className="ob-table">
          <tbody>
            <tr>
              <th>Tools</th>
              <td>{tools.join(" · ")}</td>
            </tr>
            <tr>
              <th>Models</th>
              <td>Assessment: Gemini free tier, counts and states only, no paid fallback. Ask Atlas: Claude Haiku.</td>
            </tr>
            <tr>
              <th>Limits</th>
              <td>One model call per run, one attempt, 12-second model limit, 6 seconds per tool. No writes, no schedule. His grants and limits change only in a reviewed pull request.</td>
            </tr>
            <tr>
              <th>Runs</th>
              <td>
                {p.runs} on record · ${p.spentUsd.toFixed(2)} this month
              </td>
            </tr>
          </tbody>
        </table>
      </details>
    </section>
  );
}
