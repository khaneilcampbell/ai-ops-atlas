import { DOMAIN_LABEL, DOMAINS, TRUTH_LABEL, TRUTH_STATES, domainTruth, gapGroups, type Gap, type IntelGraph } from "../../intelGraph";
import { relative } from "../../lib/time";
import { ConsistencyBlock } from "./ConsistencyBlock";

const SOURCE_STATE: Record<string, string> = { connected: "Connected", loading: "Reading…", "not-connected": "Not connected", error: "Error" };

/**
 * System Health: which sources answered, how much of each area is proven, and every gap with its
 * fix, under the AGDC-001 "Is Atlas in step?" answers. Counts only; nothing is estimated. "Read again" asks n8n, the database and missions for fresh answers.
 */
export function HealthPanel({ graph, gaps, refresh, pick }: { graph: IntelGraph; gaps: readonly Gap[]; refresh: () => void; pick: (id: string) => void }) {
  const truth = domainTruth(graph);
  const groups = gapGroups(gaps);
  return (
    <section className="card ix-stage ix-health" aria-label="System Health">
      <ConsistencyBlock graph={graph} refresh={refresh} />
      <div className="ix-health-head">
        <div>
          <div className="eyebrow">Sources</div>
          <p className="muted">Built {relative(graph.builtAt)}. Rebuilt every minute and whenever a source answers.</p>
        </div>
        <button type="button" className="btn" onClick={refresh}>Read again</button>
      </div>
      <table className="ix-table">
        <thead><tr><th>Source</th><th>State</th><th>Read</th><th>What it proves</th></tr></thead>
        <tbody>
          {graph.sources.map((s) => (
            <tr key={s.id}>
              <td>{s.label}</td>
              <td><i className={`ix-dot s-${s.state}`} /> {SOURCE_STATE[s.state] ?? s.state}</td>
              <td>{s.state === "connected" ? (s.observedAt ? relative(s.observedAt) : "In the code") : "Not read"}</td>
              <td className="muted">{s.note}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="eyebrow ix-health-label">How much is proven, by area</div>
      <ul className="ix-bars">
        {DOMAINS.map((d) => {
          const c = truth[d];
          return (
            <li key={d}>
              <span className="ix-bar-name">{DOMAIN_LABEL[d]}</span>
              <span className="ix-bar-track" role="img" aria-label={TRUTH_STATES.filter((t) => c[t]).map((t) => `${c[t]} ${TRUTH_LABEL[t].toLowerCase()}`).join(", ")}>
                {TRUTH_STATES.map((t) => (c[t] ? <i key={t} className={`ix-seg t-${t}`} style={{ flexGrow: c[t] }} title={`${c[t]} ${TRUTH_LABEL[t].toLowerCase()}`} /> : null))}
              </span>
              <b>{c.total}</b>
            </li>
          );
        })}
      </ul>

      <div className="eyebrow ix-health-label">Gaps · {gaps.length}</div>
      {groups.length ? (
        <ul className="ix-gap-groups">
          {groups.map((g) => (
            <li key={g.kind} className={`sev-${g.severity}`}>
              <div className="ix-gap-title"><b>{g.title}</b><span className="muted">{g.items.length} · {g.severity}</span></div>
              <p className="muted">{g.fix}</p>
              <div className="ix-gap-items">
                {g.items.slice(0, 12).map((x) => <button key={x.nodeId} type="button" className="ix-chip" onClick={() => pick(x.nodeId)} title={x.detail}>{x.label}</button>)}
                {g.items.length > 12 && <span className="muted">+{g.items.length - 12} more</span>}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No gaps: every part has an owner, a goal and a link.</p>
      )}
    </section>
  );
}
