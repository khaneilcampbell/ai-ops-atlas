import { useMemo, type ReactNode } from "react";
import { useAtlas } from "../../state";
import { useN8nRuns } from "../../n8n/runs";
import { relative } from "../../lib/time";
import { identityFor } from "../../registry/identity";
import { isAiAgent } from "../../catalog/roles";
import { operationsBriefing } from "../../operations/briefing";
import type { OpsEntry, SourceHealth } from "../../operations/canonical";
import { CHECK_LABEL, integrityFindings, type IntegrityFinding } from "../../operations/integrity";
import { useOperational } from "../../operations/useOperational";
import { EXEC_STATE_LABEL, type Evidence, type ExecState } from "../../operations/verification";

// Operational Intelligence (Phase 5), inside the existing Atlas Command Center. The "Journey" layout
// Khaneil standardised on (2026-12-05): three plain answers on top, then numbered steps, each folded
// until opened. Every number opens into the records behind it. Unknown is always said as unknown,
// never shown as zero or healthy. All of it comes from src/operations; nothing is computed here.

const TONE: Record<ExecState, "good" | "live" | "bad" | "warn" | "muted"> = {
  running: "live", queued: "live", awaiting_approval: "warn", completed: "good", available: "good", idle: "muted",
  failed: "bad", stale: "warn", inactive: "muted", archived: "muted", unknown: "muted",
};
const SOURCE_TONE: Record<SourceHealth["status"], "good" | "warn" | "bad" | "muted"> = {
  available: "good", partial: "warn", unauthorized: "bad", unavailable: "bad", stale: "warn", "not-applicable": "muted", "not-documented": "muted", "not-recorded": "muted",
};
const SOURCE_LABEL: Record<SourceHealth["status"], string> = {
  available: "Fresh", partial: "Partial", unauthorized: "Key refused", unavailable: "Not answering", stale: "Stale", "not-applicable": "Not used here", "not-documented": "Not documented", "not-recorded": "Not connected",
};
const ORDER: ExecState[] = ["failed", "stale", "running", "queued", "awaiting_approval", "completed", "available", "idle", "unknown", "inactive"];

function Pill({ tone, children }: { tone: string; children: ReactNode }) {
  return <span className={`cc-pill ${tone}`}>{children}</span>;
}

function EvidenceLink({ e }: { e: Evidence | null }) {
  if (!e) return <span className="oi-muted">No run record</span>;
  const what = `${e.source}${e.executionId ? ` run ${e.executionId}` : ""}${e.manual ? " (hand test)" : ""} · ${relative(e.at)}`;
  return e.url ? <a href={e.url} target="_blank" rel="noreferrer">{what}</a> : <span>{what}</span>;
}

function StateCounts({ counts }: { counts: Record<ExecState, number> }) {
  const shown = ORDER.filter((s) => counts[s] > 0);
  return (
    <span className="oi-chips">
      {shown.map((s) => (
        <Pill key={s} tone={TONE[s]}>{counts[s]} {EXEC_STATE_LABEL[s].toLowerCase()}</Pill>
      ))}
    </span>
  );
}

function Step({ n, title, summary, children, tone }: { n: number; title: string; summary: ReactNode; children: ReactNode; tone?: string }) {
  return (
    <li className={`oi-step ${tone ?? ""}`}>
      <details>
        <summary>
          <span className="oi-num" aria-hidden>{n}</span>
          <span className="oi-step-head"><b>{title}</b><span className="oi-step-sum">{summary}</span></span>
          <span className="oi-open" aria-hidden>Details</span>
        </summary>
        <div className="oi-body">{children}</div>
      </details>
    </li>
  );
}

export function OperationalIntelligence() {
  const { catalog } = useAtlas();
  const n8n = useN8nRuns();
  const snap = useOperational();
  const now = Date.parse(snap.at);
  const findings = useMemo(() => integrityFindings({ catalog, n8n: n8n.value, snapshot: snap, now }), [catalog, n8n.value, snap, now]);
  const brief = useMemo(() => operationsBriefing(snap, findings, catalog), [snap, findings, catalog]);
  const who = (id: string) => {
    const a = catalog.agents.find((x) => x.id === id);
    return a && isAiAgent(a) ? identityFor(id, catalog.agents).name : (a?.name ?? id);
  };
  const teamName = (id: string | null) => (id ? (snap.teams.find((t) => t.id === id)?.name ?? id) : "No team");

  return (
    <section className="cc-card oi" aria-label="Operational Intelligence">
      <div className="cc-card-title">
        <span className="cc-eyebrow">Operational Intelligence</span>
        <span className="cc-count">Checked {relative(snap.at)} · a state shows only when a run record supports it</span>
      </div>

      <div className="oi-answers">
        <div className={`oi-tile ${brief.answers.health.tone}`}>
          <small>Is Atlas healthy?</small>
          <b>{brief.answers.health.tone === "good" ? "Yes" : brief.answers.health.tone === "bad" ? "Needs attention" : brief.answers.health.tone === "warn" ? "Mostly" : "Unknown"}</b>
          <span>{brief.answers.health.text}</span>
        </div>
        <div className="oi-tile">
          <small>What is actually running?</small>
          <b>{snap.verifiedAgents} of {snap.population.agents} agents · {snap.verifiedAutomations} of {snap.population.automations} automations</b>
          <span>Verified by a current run. {snap.executions.running} run{snap.executions.running === 1 ? "" : "s"} in progress; {snap.executions.succeeded24h} succeeded, {snap.executions.failed24h} failed in 24 h.</span>
        </div>
        <div className={`oi-tile ${snap.needsYou.length ? "todo" : ""}`}>
          <small>What needs you?</small>
          <b>{snap.needsYou.length ? `${snap.needsYou.length} decision${snap.needsYou.length === 1 ? "" : "s"}` : "Nothing"}</b>
          <span>{brief.answers.needsYou}</span>
        </div>
      </div>

      <ol className="oi-steps">
        <Step n={1} title="AI agents" summary={<><b>{snap.verifiedAgents} of {snap.population.agents}</b> verified · <StateCounts counts={snap.agentStates} /></>} tone={snap.agentStates.failed ? "bad" : ""}>
          <p className="oi-note">An owning agent with no runtime of its own is verified through its automations' runs. Weekly agents are judged against a week.</p>
          <EntryTable rows={snap.entries.filter((e) => e.kind === "agent" && e.state !== "archived")} who={who} teamName={teamName} />
        </Step>

        <Step n={2} title="Automations and executions" summary={<><b>{snap.verifiedAutomations} of {snap.population.automations}</b> automations verified · {snap.executions.succeeded7d} successful / {snap.executions.failed7d} failed runs in 7 days</>} tone={snap.automationStates.failed ? "bad" : ""}>
          <p className="oi-note">Automations, running executions and successful executions are separate numbers. Each run is counted once{snap.executions.duplicatesDropped ? `; ${snap.executions.duplicatesDropped} repeated reports were dropped` : ""}. Counts cover the runs Atlas reads (the newest n8n executions and the live feed), so they are a floor, not a total.</p>
          <StateCounts counts={snap.automationStates} />
          <EntryTable rows={snap.entries.filter((e) => e.kind === "automation" && e.state !== "archived")} who={who} teamName={teamName} />
          <h4>Latest runs</h4>
          <ul className="oi-runs">
            {snap.executions.recent.slice(0, 20).map((r) => (
              <li key={`${r.entry}-${r.at}-${r.executionId ?? r.label}`} className={`r-${r.result}`}><i className="cc-dot" /> <b>{who(r.entry)}</b> <EvidenceLink e={r} /></li>
            ))}
            {!snap.executions.recent.length && <li className="oi-muted">No run records read yet.</li>}
          </ul>
        </Step>

        <Step n={3} title="Data sources and freshness" summary={<span className="oi-chips">{snap.sources.map((s) => <Pill key={s.id} tone={SOURCE_TONE[s.status]}>{s.label.split(" (")[0]}: {SOURCE_LABEL[s.status]}</Pill>)}</span>}>
          <ul className="oi-list">
            {snap.sources.map((s) => (
              <li key={s.id}><Pill tone={SOURCE_TONE[s.status]}>{SOURCE_LABEL[s.status]}</Pill> <b>{s.label}</b> <span className="oi-muted">{s.detail} {s.checkedAt ? `Last answered ${relative(s.checkedAt)}.` : ""}</span></li>
            ))}
          </ul>
        </Step>

        <Step n={4} title="Teams" summary={<>{snap.teams.filter((t) => t.tone === "bad").length} with a failure · agents and automations counted apart</>}>
          <ul className="oi-list">
            {snap.teams.map((t) => (
              <li key={t.id}><Pill tone={t.tone === "unknown" ? "muted" : t.tone}>{t.name}</Pill> {who(t.lead)} · {t.label} · {t.runs7d.ok} successful, {t.runs7d.failed} failed runs in 7 days</li>
            ))}
          </ul>
        </Step>

        <Step n={5} title="Execution timelines" summary="The last 10 runs of each agent and automation, newest first">
          <ul className="oi-timelines">
            {snap.entries.filter((e) => e.kind !== "skill" && e.timeline.length).sort((a, b) => Date.parse(b.timeline[0].at) - Date.parse(a.timeline[0].at)).map((e) => (
              <li key={e.id}>
                <b>{who(e.id)}</b>
                <span className="oi-dots">{e.timeline.map((r) => <a key={`${r.at}-${r.executionId ?? r.label}`} className={`oi-dot r-${r.result}`} href={r.url ?? undefined} target="_blank" rel="noreferrer" title={`${r.result}${r.manual ? " (hand test)" : ""} · ${relative(r.at)}`} />)}</span>
              </li>
            ))}
          </ul>
        </Step>

        <Step n={6} title="Failed, stale and unverified" summary={<><b>{snap.problems.filter((p) => p.state === "failed").length}</b> failed · <b>{snap.problems.filter((p) => p.state === "stale").length}</b> stale · <b>{snap.problems.filter((p) => p.state === "unknown").length}</b> unverified</>} tone={snap.problems.some((p) => p.state === "failed") ? "bad" : ""}>
          <EntryTable rows={snap.problems} who={who} teamName={teamName} />
        </Step>

        <Step n={7} title="Decisions waiting on you" summary={<>{snap.needsYou.length} waiting</>} tone={snap.needsYou.length ? "todo" : ""}>
          <ul className="oi-list">
            {snap.needsYou.map((n) => (
              <li key={`${n.kind}-${n.id}`}><b>{n.title}</b> <span className="oi-muted">{who(n.agent)} · {n.detail}</span> {n.link && <a href={n.link.url} target="_blank" rel="noreferrer">Open in n8n</a>}</li>
            ))}
            {!snap.needsYou.length && <li className="oi-muted">Nothing is failing, waiting to publish or inactive.</li>}
          </ul>
        </Step>

        <Step n={8} title="Integrity checks (Priya Raman, Reliability & Security)" summary={<>{findings.filter((f) => f.severity !== "info").length} to act on · {findings.filter((f) => f.severity === "info").length} for information</>}>
          <p className="oi-note">Each finding has a fixed key, so the same problem stays one item. Findings to act on also open an incident in Autonomous Operations.</p>
          <FindingList items={findings.filter((f) => f.severity !== "info")} empty="Nothing to act on." />
          {findings.some((f) => f.severity === "info") && (
            <details className="oi-more">
              <summary>{findings.filter((f) => f.severity === "info").length} for information</summary>
              <FindingList items={findings.filter((f) => f.severity === "info")} empty="" />
            </details>
          )}
        </Step>

        <Step n={9} title="Yusuf Demir's briefing" summary={<>{brief.recommendations.length} recommendations · {brief.recommendations.filter((r) => r.needsApproval).length} need your OK</>}>
          <p className="oi-note">Built from the records above with fixed rules. No model was called and no agent was asked. Yusuf only recommends; anything that publishes, reassigns or contacts someone waits for you.</p>
          <BriefList title="Recommendations" items={brief.recommendations.map((r) => ({ ...r, text: `${r.needsApproval ? "Needs your OK · " : ""}${r.text}` }))} />
          <BriefList title="Escalations" items={brief.escalations} />
          <BriefList title="Overdue" items={brief.overdue} />
          <BriefList title="Agents with no run in 7 days" items={brief.underused} />
          <BriefList title="Same workflow listed twice" items={brief.redundant} />
          <BriefList title="Workload by team" items={brief.workload} />
        </Step>

        <Step n={10} title="Deliverables and goal contribution" summary="Not recorded yet">
          <p className="oi-note">Atlas does not yet link a run to the file it produced or the goal it served, so delivery quality and goal contribution are shown as not recorded, never as zero. They arrive with the run recorder (PR 627) and run provenance with goal links (PR 631, migration 0008), which need your OK to merge and apply.</p>
        </Step>
      </ol>
    </section>
  );
}

function EntryTable({ rows, who, teamName }: { rows: OpsEntry[]; who: (id: string) => string; teamName: (id: string | null) => string }) {
  if (!rows.length) return <p className="oi-muted">None.</p>;
  const sorted = [...rows].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || who(a.id).localeCompare(who(b.id)));
  return (
    <div className="oi-table-wrap">
      <table className="oi-table">
        <thead><tr><th>Name</th><th>Team</th><th>State</th><th>Why</th><th>Expected</th><th>Evidence</th></tr></thead>
        <tbody>
          {sorted.map((e) => (
            <tr key={e.id}>
              <td><b>{who(e.id)}</b>{e.owner && e.kind === "automation" ? <small> · {who(e.owner)}</small> : null}</td>
              <td>{teamName(e.team)}</td>
              <td><Pill tone={TONE[e.state]}>{EXEC_STATE_LABEL[e.state]}</Pill></td>
              <td>{e.reason}</td>
              <td>{e.cadence.label}</td>
              <td><EvidenceLink e={e.evidence} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FindingList({ items, empty }: { items: IntegrityFinding[]; empty: string }) {
  if (!items.length) return empty ? <p className="oi-muted">{empty}</p> : null;
  return (
    <ul className="oi-list">
      {items.map((f) => (
        <li key={f.key}>
          <Pill tone={f.severity === "critical" || f.severity === "high" ? "bad" : f.severity === "medium" ? "warn" : "muted"}>{f.severity}</Pill> <b>{f.title}</b>
          <span className="oi-muted"> · {CHECK_LABEL[f.check]} · {f.evidence.map((x) => x.replace(/\.$/, "")).join("; ")}. Fix: {f.remedy}</span>
          {f.link && <> <a href={f.link} target="_blank" rel="noreferrer">Open</a></>}
        </li>
      ))}
    </ul>
  );
}

function BriefList({ title, items }: { title: string; items: { text: string; ref: string }[] }) {
  if (!items.length) return null;
  return (
    <>
      <h4>{title}</h4>
      <ul className="oi-list">
        {items.map((i) => (
          <li key={`${title}-${i.ref}-${i.text.slice(0, 40)}`}>{i.text}{/^https:\/\//.test(i.ref) ? <> <a href={i.ref} target="_blank" rel="noreferrer">Open</a></> : null}</li>
        ))}
      </ul>
    </>
  );
}
