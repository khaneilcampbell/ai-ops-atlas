import { useEffect, useMemo, useState } from "react";
import {
  approve,
  assign,
  cityDirectory,
  infrastructureCoverage,
  loadIncidents,
  missionRoutes,
  reconcile,
  resolveByOwner,
  review,
  saveIncidents,
  STAGE_LABEL,
  STAGES,
  stageOf,
  suggestAssignee,
  type BuildingHealth,
  type CoverageState,
  type IncidentRecord,
} from "../../intelligenceCore/city";
import type { OperationalState } from "../../intelligenceCore/types";
import { HOSTS, hostStatus } from "../../infra/hosts";
import { useHostDeploys } from "../../infra/deploys";
import { formatDateTime } from "../../lib/timezone";
import type { MissionsState } from "../../missions/client";
import { workspaceBuildings } from "../../modules/instances";
import { securityRepos, useSecurityAlerts } from "../../security/alerts";
import { useAtlas } from "../../state";
import { taskService } from "../../tasks/store";
import { KHANEIL } from "../../tasks/types";

// City-wide coordination in the Intelligence Core: every registered building with a module and what
// Atlas verified about it, how open missions move between buildings, which infrastructure telemetry
// is actually connected, and the incident lifecycle. Diagnostics are read-only; a fix becomes a Task
// Center task only when Khaneil approves it, and that task still needs his approval to run.

const HEALTH_LABEL: Record<BuildingHealth, string> = { healthy: "Healthy", attention: "Needs attention", critical: "Critical", unknown: "Not verified" };
const COVERAGE_LABEL: Record<CoverageState, string> = { ok: "OK", warning: "Warning", problem: "Problem", unavailable: "Unavailable", "not-connected": "Not connected" };

function Incident({ r, onChange, assignee }: { r: IncidentRecord; onChange: (next: (rs: IncidentRecord[]) => IncidentRecord[], note?: string) => void; assignee: IncidentRecord["assignee"] }) {
  const [note, setNote] = useState("");
  const stage = stageOf(r);
  const approveFix = () => {
    const t = taskService().create(
      {
        title: `Fix: ${r.title}`.slice(0, 160),
        description: `Incident (${r.classification}, ${r.severity}). Recommended fix: ${r.remediation}\n\nDiagnostics:\n${r.diagnostics.map((d) => `- ${d}`).join("\n")}`.slice(0, 2000),
        priority: r.severity === "critical" ? "high" : "medium",
        requiresApproval: true,
      },
      KHANEIL,
    );
    if (!t.ok) return onChange((rs) => rs, t.error);
    onChange((rs) => approve(rs, r.id, t.task.id, new Date().toISOString()), "Fix task created in the Task Center. It still waits for your approval before anything runs.");
  };
  return (
    <li className={`icore-inc sev-${r.severity}${r.resolvedAt ? " closed" : ""}`}>
      <header>
        <b className="selectable">{r.title}</b>
        <span className="icore-exec-state">
          {r.severity} · {STAGE_LABEL[stage]}
        </span>
      </header>
      <ol className="icore-inc-stages" aria-label="Lifecycle">
        {STAGES.filter((s) => s !== "detected").map((s) => (
          <li key={s} className={STAGES.indexOf(s) <= STAGES.indexOf(stage) ? "on" : ""}>
            {STAGE_LABEL[s]}
          </li>
        ))}
      </ol>
      <p className="icore-exec-meta">
        {r.classification} · detected {formatDateTime(r.detectedAt)}
        {r.assignee ? ` · assigned to ${r.assignee.name}` : ""}
        {r.resolvedAt ? ` · resolved ${formatDateTime(r.resolvedAt)} ${r.resolvedBy === "checks" ? "(Atlas's checks no longer see it)" : "by you"}` : ""}
      </p>
      <details>
        <summary>Diagnostics and recommended fix</summary>
        <ul>
          {r.diagnostics.map((d, i) => (
            <li key={i} className="selectable">
              {d}
            </li>
          ))}
        </ul>
        <p className="selectable">
          <b>Recommended:</b> {r.remediation}
        </p>
      </details>
      {!r.resolvedAt && (
        <div className="icore-exec-actions">
          {!r.assignee && assignee && (
            <button type="button" className="ghost" onClick={() => onChange((rs) => assign(rs, r.id, assignee), `Assigned to ${assignee.name}.`)}>
              Assign to {assignee.name}
            </button>
          )}
          {r.assignee && !r.approval && (
            <button type="button" onClick={approveFix}>
              Approve the fix as a task
            </button>
          )}
          <button type="button" className="ghost" onClick={() => onChange((rs) => resolveByOwner(rs, r.id, new Date().toISOString()), "Marked resolved.")}>
            Mark resolved
          </button>
        </div>
      )}
      {r.resolvedAt && !r.review && (
        <div className="icore-inc-review">
          <textarea rows={2} value={note} maxLength={1200} placeholder="What happened, and what should change so it doesn't happen again" onChange={(e) => setNote(e.target.value)} aria-label={`Post-incident review: ${r.title}`} />
          <button
            type="button"
            onClick={() => {
              const x = review([r], r.id, note, new Date().toISOString());
              if (!x.ok) return onChange((rs) => rs, x.error);
              onChange((rs) => rs.map((y) => (y.id === r.id ? x.records[0] : y)), "Review saved.");
            }}
          >
            Save review
          </button>
        </div>
      )}
      {r.review && <p className="icore-exec-meta selectable">Review: {r.review.note}</p>}
    </li>
  );
}

export function CityConsole({ missions, state }: { missions: MissionsState; state: OperationalState }) {
  const { catalog } = useAtlas();
  const [records, setRecords] = useState<IncidentRecord[]>(() => loadIncidents());
  const [note, setNote] = useState<string | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const list = useMemo(() => (missions.state === "ready" ? missions.value.missions : []), [missions]);
  const buildings = useMemo(() => workspaceBuildings(catalog).map((b) => ({ id: b.id, name: b.name, moduleType: b.moduleType, enabled: b.enabled, projectId: b.projectId, ...("linked" in b && b.linked ? { linked: b.linked } : {}) })), [catalog]);
  const directory = useMemo(() => cityDirectory(buildings, state, list), [buildings, state, list]);
  const routes = useMemo(() => missionRoutes(list, state), [list, state]);
  const deploys = useHostDeploys();
  const security = useSecurityAlerts(useMemo(() => securityRepos(catalog.projects.map((p) => p.repository)), [catalog]));
  const hosts = useMemo(() => HOSTS.map((h) => { const d = deploys.get(h.id); return { name: h.name, health: d?.state === "ready" ? hostStatus(d.value ?? null).health : null }; }), [deploys]);
  const coverage = useMemo(() => infrastructureCoverage(state, { hosts, security }), [state, hosts, security]);
  const incidentKey = state.incidents.map((i) => i.id).join("|");

  useEffect(() => {
    setRecords((rs) => {
      const next = reconcile(rs, state, new Date().toISOString());
      saveIncidents(next);
      return next;
    });
    // Reconcile when the set of incidents changes, not on every state tick.
  }, [incidentKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = (fn: (rs: IncidentRecord[]) => IncidentRecord[], msg?: string) => {
    setRecords((rs) => {
      const next = fn(rs);
      saveIncidents(next);
      return next;
    });
    if (msg) setNote(msg);
  };
  const open = records.filter((r) => !r.resolvedAt);
  const closed = records.filter((r) => r.resolvedAt);
  const counts = directory.reduce((m, b) => ((m[b.health] = (m[b.health] ?? 0) + 1), m), {} as Record<BuildingHealth, number>);

  return (
    <section className="icore-card wide icore-exec icore-city" aria-label="City Operations">
      <header>
        <h3>City Operations</h3>
        <span className="icore-fresh f-cached">Read-only</span>
      </header>
      <p className="icore-exec-meta">
        {directory.length} buildings with a module, from the module registry · {(["critical", "attention", "healthy", "unknown"] as BuildingHealth[]).filter((h) => counts[h]).map((h) => `${counts[h]} ${HEALTH_LABEL[h].toLowerCase()}`).join(" · ")}
      </p>
      <ul className="icore-city-grid" aria-label="Buildings">
        {directory.filter((b) => showAll || b.health !== "unknown").map((b) => (
          <li key={b.id} className={`hb-${b.health}`}>
            <b>{b.name}</b>
            <small>{b.module}</small>
            <span>
              {b.agents ? `${b.agents} agent${b.agents === 1 ? "" : "s"}${b.working ? `, ${b.working} working` : ""}` : "No agents"}
              {b.missions.length ? ` · ${b.missions.join(", ")}` : ""}
            </span>
            <span className="icore-city-health">
              {HEALTH_LABEL[b.health]}: {b.why}
            </span>
          </li>
        ))}
      </ul>
      {counts.unknown > 0 && (
        <button type="button" className="ghost icore-city-toggle" onClick={() => setShowAll(!showAll)}>
          {showAll ? "Hide" : "Show"} {counts.unknown} not verified
        </button>
      )}

      <h4 className="icore-meet-sub">Missions across the city</h4>
      {missions.state !== "ready" ? (
        <p className="icore-exec-meta">{missions.state === "loading" ? "Reading missions…" : `Missions can't be read here: ${missions.message.replace(/\.+$/, "")}.`}</p>
      ) : routes.length ? (
        <ul className="icore-learn-list">
          {routes.slice(0, 4).map((r) => (
            <li key={r.id}>
              <b>
                {r.code} · {r.title}
                {r.dryRun ? " · Dry run" : ""}
              </b>
              <span>{r.stops.map((s) => `${s.building} (${s.done}/${s.steps})`).join(" → ")}</span>
              <span>
                {r.handoffs.length} hand-off{r.handoffs.length === 1 ? "" : "s"} between buildings · ${r.spentUsd.toFixed(2)} of ${r.budgetUsd.toFixed(2)} · {r.state.toLowerCase().replace(/_/g, " ")}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="icore-exec-meta">No open mission. A mission that needs several departments shows its route here as it runs.</p>
      )}

      <h4 className="icore-meet-sub">Infrastructure telemetry</h4>
      <ul className="icore-city-cov" aria-label="Infrastructure telemetry">
        {coverage.map((c) => (
          <li key={c.id} className={`c-${c.state}`}>
            <b>{c.label}</b>
            <span className="icore-city-state">{COVERAGE_LABEL[c.state]}</span>
            <small>{c.line}</small>
          </li>
        ))}
      </ul>

      <h4 className="icore-meet-sub">Incidents</h4>
      {open.length ? (
        <ul className="icore-inc-list">
          {open.map((r) => (
            <Incident key={r.id} r={r} onChange={change} assignee={suggestAssignee(r, directory, state)} />
          ))}
        </ul>
      ) : (
        <p className="icore-exec-meta">No open incident in Atlas's checks.</p>
      )}
      {closed.length > 0 && (
        <button type="button" className="ghost icore-city-toggle" onClick={() => setShowClosed(!showClosed)}>
          {showClosed ? "Hide" : "Show"} {closed.length} resolved
        </button>
      )}
      {showClosed && (
        <ul className="icore-inc-list">
          {closed.slice(0, 10).map((r) => (
            <Incident key={r.id} r={r} onChange={change} assignee={null} />
          ))}
        </ul>
      )}
      {note && (
        <p className="icore-exec-meta" role="status">
          {note}
        </p>
      )}
    </section>
  );
}
