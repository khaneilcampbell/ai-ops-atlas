import { useMemo, type ReactNode } from "react";
import type { Agent } from "../catalog/types";
import { EXEC_ASSESS_TEMPLATE, EXEC_TOOL_LABELS, OVERVIEW_WINDOW, yusufProfile, YUSUF_ID } from "../executive/yusufProfile";
import { useMissions } from "../missions/client";
import { identityFor } from "../registry/identity";
import { useAtlas } from "../state";
import "../styles/observability.css";

// Yusuf's profile inside his Overview (no new tab), layout B "Two-column console" (Khaneil, 2026-12-30:
// "Implement B console instead", replacing his first pick A). Left: status, models and limits, tools. Right:
// his latest findings. Read only, from the shared missions overview. There is no Start button yet: starting a
// run from here would be a new action, so it waits for Khaneil's approval.

const SEVERITY_PILL: Record<string, string> = { high: "ob-pill warn", medium: "ob-pill warn", low: "ob-pill" };

function ownerName(id: string | null, agents: readonly Agent[]): string {
  if (!id) return "Not documented";
  if (id === "khaneil") return "Khaneil";
  return identityFor(id, agents).name;
}

/** Shown only on Yusuf's profile; other agents read nothing (the missions overview isn't polled for them). */
export function YusufDashboard({ agentId }: { agentId: string }) {
  return agentId === YUSUF_ID ? <YusufConsole /> : null;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <tr>
      <th scope="row">{label}</th>
      <td className="selectable">{children}</td>
    </tr>
  );
}

function YusufConsole() {
  const { data, refresh } = useMissions();
  const { catalog } = useAtlas();
  const p = useMemo(() => yusufProfile(data), [data]);
  const [doing, needs, safe] = p.answers;
  const tools = Object.entries(EXEC_TOOL_LABELS);
  const findings = p.latest && !p.latest.failed ? p.latest.findings : [];
  return (
    <section className="ob-card" aria-label="What Yusuf is doing" style={{ marginBottom: 16 }}>
      <div className="eyebrow">Chief of Staff · from Atlas's mission records</div>
      <h3 className="ob-title">What Yusuf is doing</h3>
      <div className="ys-cols">
        <div>
          <h4 className="ys-h">Status</h4>
          <table className="ob-table ys-kv">
            <tbody>
              <Row label="Now">
                <b className={doing.tone === "bad" ? "ys-bad" : undefined}>{doing.big}</b>
                <div className="muted small">{doing.why}</div>
              </Row>
              <Row label="Needs you">
                <b>{needs.big}</b>
                <div className="muted small">{needs.why}</div>
              </Row>
              <Row label="Safety">
                <b>{safe.big}</b>
                <div className="muted small">{safe.why}</div>
              </Row>
              <Row label="Runs">
                {p.runs} {OVERVIEW_WINDOW} · ${p.spentUsd.toFixed(2)} this month
              </Row>
              <Row label="Start">Missions › New mission, template {EXEC_ASSESS_TEMPLATE}. No schedule.</Row>
            </tbody>
          </table>
          {p.unreadable && (
            <p className="muted small">
              <button type="button" className="btn" onClick={refresh}>
                Try again
              </button>
            </p>
          )}
          <h4 className="ys-h">Models and limits</h4>
          <table className="ob-table ys-kv">
            <tbody>
              <Row label="Assessment">Claude Haiku · at most $0.01 a run</Row>
              <Row label="Backup">Gemini free tier, only if Claude can't answer · 4 a day · counts and states only</Row>
              <Row label="Ask Atlas">Claude Haiku · $0.25 a month, shared with the assessment</Row>
              <Row label="Paid fallback">None beyond Claude</Row>
              <Row label="Limits">1 answer a run (at most 2 model calls) · 1 attempt · 12 s Gemini, 6 s per tool · no writes</Row>
            </tbody>
          </table>
          <p className="muted small">His grants and limits change only in a reviewed pull request.</p>
          <details className="ob-details">
            <summary>Tools ({tools.length}, read-only)</summary>
            <ul className="ys-tools">
              {tools.map(([id, label]) => (
                <li key={id}>
                  {label} <span className="ob-pill">read-only</span>
                </li>
              ))}
            </ul>
          </details>
        </div>
        <div>
          <h4 className="ys-h">Findings{p.latest ? ` · ${p.latest.missionCode}` : ""}</h4>
          {!p.latest ? (
            <p className="muted small">None yet. His first assessment fills this in.</p>
          ) : p.latest.failed ? (
            <p className="small selectable ys-bad">
              {p.latest.missionCode} didn't finish: {p.latest.error}
            </p>
          ) : findings.length === 0 ? (
            <p className="muted small">{p.latest.missionCode} found no gaps.</p>
          ) : (
            <table className="ob-table">
              <thead>
                <tr>
                  <th>Severity</th>
                  <th>Problem</th>
                  <th className="wide-only">Owner</th>
                  <th>Approval</th>
                </tr>
              </thead>
              <tbody>
                {findings.map((f, i) => (
                  <tr key={`${f.id}-${i}`}>
                    <td>{f.severity ? <span className={SEVERITY_PILL[f.severity]} style={{ marginLeft: 0 }}>{f.severity}</span> : <span className="muted">Not documented</span>}</td>
                    <td className="selectable">
                      <b>{f.problem}</b>
                      {f.id && <div className="muted small">{f.id}</div>}
                    </td>
                    <td className="wide-only">{ownerName(f.owner, catalog.agents)}</td>
                    <td>{f.needsKhaneil === null ? <span className="muted">Not documented</span> : f.needsKhaneil ? "You" : "None"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </section>
  );
}
