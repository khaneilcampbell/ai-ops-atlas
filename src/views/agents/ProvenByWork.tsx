import { useMemo } from "react";
import { provenAnswers, provenRows, provenSteps } from "../../accountability/workforceView";
import { useWorkforceScorecard } from "../../missions/client";
import "../../styles/observability.css";

// Proven by work: the workforce scorecard (ATLAS-AUTO-002) in the Journey layout, at the top of
// Agents › Goals & performance (Khaneil picked mockup A, 2026-12-24). Read only. The Mac app reads it with
// the website sync key; the web page through Access. Scores come only from live records.

export function ProvenByWork() {
  const { data, refresh } = useWorkforceScorecard();
  const r = data.state === "ready" ? data.value : null;
  const answers = useMemo(() => (r ? provenAnswers(r.metrics, r.agents) : []), [r]);
  const steps = useMemo(() => (r ? provenSteps(r.metrics, r.agents, r.limitations) : []), [r]);
  const rows = useMemo(() => (r ? provenRows(r.agents) : []), [r]);

  return (
    <section className="ob-card" aria-label="Proven by work" style={{ marginBottom: 16 }}>
      <div className="eyebrow">Workforce · from live mission records</div>
      <h3 className="ob-title">Proven by work</h3>
      {data.state === "loading" ? (
        <p className="muted small">Reading the scorecard…</p>
      ) : data.state === "error" ? (
        <p className="muted small selectable">
          Couldn't read the scorecard: {data.message}{" "}
          <button type="button" className="btn" onClick={refresh}>
            Try again
          </button>
        </p>
      ) : (
        <>
          <div className="ob-answers wide">
            {answers.map((a) => (
              <div key={a.label} className={`ob-answer ${a.tone}`}>
                <div className="q">{a.label}</div>
                <div className="num">{a.big}</div>
                <div className="why">{a.why}</div>
              </div>
            ))}
          </div>
          {steps.length > 0 && (
            <ol className="ob-steps">
              {steps.map((st, i) => (
                <li key={st.title + st.text}>
                  <span className="n">{i + 1}</span>
                  <span>
                    <b>{st.title}</b>
                    <span className="text"> · {st.text}</span>
                  </span>
                </li>
              ))}
            </ol>
          )}
          <details className="ob-details">
            <summary>All {rows.length} agents</summary>
            <table className="ob-table">
              <thead>
                <tr>
                  <th>Agent</th>
                  <th>Score</th>
                  <th>Proven</th>
                  <th>Set</th>
                  <th className="wide-only">Next level needs</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => (
                  <tr key={a.agentId}>
                    <td>{a.name}</td>
                    <td className={a.score === "unverified" ? "muted" : ""}>{a.score}</td>
                    <td>L{a.proven}</td>
                    <td>
                      {a.configured === null ? "—" : `L${a.configured}`}
                      {a.aboveEvidence && <span className="ob-pill warn">set above proof</span>}
                    </td>
                    <td className="small muted wide-only">{a.next}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted small">
              {r?.note} Score = eight weighted skills, shown only when evidence covers half the weight; "unverified" means no evidence, never zero. Proven = the highest autonomy level the records support; Set = the level in the catalog.
            </p>
          </details>
        </>
      )}
    </section>
  );
}
