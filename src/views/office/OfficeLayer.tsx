import { locateAgent } from "../../buildings/buildingDefinition";
import { cityFigureFor } from "../../registry/cityFigures";
import { seatedAtDesk, segmentAt } from "../../routine/routine";
import { useRoutines } from "../../routine/useRoutineOps";
import { mapBuildings } from "../../buildings/insideFloors";

/** The desk floor of an agent, or of an automation's owner when the owner works in the same building. */
function deskFloor(agentId: string, projectId: string) {
  const at = locateAgent(mapBuildings(), agentId);
  return at && at.building.projectId === projectId ? at.desk.floor : undefined;
}
import { officeAutomations, officeDeskAgents } from "../../catalog/workplaces";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useActions } from "../../actions/state";
import { Icon } from "../../components/Icon";
import { ExternalLink, StatusPill } from "../../components/bits";
import { useIntel } from "../../intel/state";
import { repoData, verifiedState } from "../../lib/derive";
import { useReducedMotion } from "../../lib/motion";
import { formatDate, relative } from "../../lib/time";
import type { ExecutionRecord } from "../../registry/types";
import { useAtlas } from "../../state";
import { CATEGORY_LABEL } from "../../registry/types";
import type { LightMode } from "../map3d/living";
import { AutonomyMeter, ListField, NA, OperationalPill } from "../agents/parts";
import { AgentReportSummary } from "../../components/AgentReports";
import { ApprovalQueue } from "../../components/ApprovalQueue";
import { isReportAgent } from "../../reports/model";
import { useProposals } from "../../approvals/state";
import type { Proposal } from "../../approvals/proposals";
import { ACTION_AGENTS, accentFor, planOffice, RUNTIME_LABEL, toolIcon } from "./model";
import OfficeScene, { type DeskData, type OfficeApi } from "./OfficeScene";
import { useNinaSections } from "../../components/NinaDashboard";
import { studioFloor, studioStations, WEBSITE_STUDIO } from "../../nina/studio";
import { officeRows, type OfficeRow } from "./officeRows";
import { leaveBuilding, useOffice } from "./store";
import { STATE_COLOR } from "./textures";
import { byTier, hologramData } from "./officeOrg";
import { agentPlaces } from "../../catalog/agentPlaces";
import "../../styles/office.css";
import { formatDateTime } from "../../lib/timezone";

type Row = OfficeRow;

/** The office for the building that was entered, over the map, with its controls and inspector. */
export default function OfficeLayer({ light }: { light: LightMode }) {
  const { projectId, phase } = useOffice();
  const { catalog, repos, setView } = useAtlas();
  const { telemetry: intel } = useIntel();
  const actions = useActions();
  const pending = useProposals();
  const reduced = useReducedMotion();
  const [floor,setFloor]=useState(-1);
  const [picked, setPicked] = useState<string | null>(null);
  const api = useRef<OfficeApi | null>(null);
  const project = catalog.projects.find((p) => p.id === projectId);
  // Every AI agent of the project has a desk in its building. Automations are workflows, not staff,
  // so they get no desk; the wall display still counts them.
  const agents = useMemo(() => officeDeskAgents(catalog.agents,projectId??""), [catalog, projectId]);
  const automations = useMemo(() => officeAutomations(catalog.agents,projectId??"").length, [catalog, projectId]);
  const plan = useMemo(() => (project ? planOffice(project, agents) : null), [project, agents]);
  const places = useMemo(() => agentPlaces(catalog), [catalog]);
  // Named agents sit at their own desks only while their day (the same one the city walks) has them
  // there; re-checked every 20 s so one who walks in shows up without leaving the building.
  const routines = useRoutines();
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setTick(Date.now()), 20_000);
    return () => window.clearInterval(id);
  }, []);

  const rows = useMemo(
    () => officeRows(catalog.projects, agents, repos, intel, { available: actions.available, status: actions.status, audit: actions.audit }, pending),
    [catalog.projects, agents, repos, intel, actions.available, actions.status, actions.audit, pending],
  );

  const desks = useMemo<DeskData[]>(
    () =>
      (plan?.workstations ?? []).map((ws) => {
        const r = rows.get(ws.agentId)!;
        const a = agents.find((x) => x.id === ws.agentId)!;
        const b = r.runtime.basis;
        const figure = cityFigureFor(a.id);
        const day = routines.get(a.id);
        return {
          ws,
          figure: figure ?? undefined,
          // Only a named agent whose day has them at the desk right now sits there; every other chair is empty.
          away: !(figure && day && seatedAtDesk(segmentAt(day, tick))),
          // The same floor as the map's Inside view and the agent's walk in (buildings/buildingDefinition.ts):
          // an AI agent's own desk floor, an automation on its owner's floor.
          floor: deskFloor(a.id, a.projectId) ?? a.officeFloor ?? 4,
          name: r.entry.profile.title,
          accent: accentFor(ws.slot, ws.id.split("/")[0]),
          icon: toolIcon(a),
          runtime: r.runtime,
          // While waiting on Khaneil, the monitor shows what the agent proposes, not its last run.
          task: firstFor(pending, ws.agentId)?.title ?? (b ? b.label : null),
          when: firstFor(pending, ws.agentId) ? `${pending.filter((p) => p.agentId === ws.agentId).length} awaiting approval` : b ? `${relative(b.at)} · ${r.runtime.source}` : r.runtime.source,
          holo: hologramData({ name: r.entry.profile.displayName ?? r.entry.profile.title, role: r.entry.profile.displayName ? r.entry.profile.title : null, ws, runtime: r.runtime, history: r.history, profile: r.entry.profile, places: places.get(ws.agentId) }),
        };
      }),
    [plan, rows, agents, pending, places, routines, tick],
  );

  // Nina's Website Operations Studio on a shared floor of her building (src/nina/studio.ts).
  const isStudio = projectId === WEBSITE_STUDIO.projectId;
  const ninaSections = useNinaSections(isStudio);
  const studio = useMemo(() => {
    if (!isStudio) return undefined;
    const at = studioFloor(desks.map((d) => d.floor ?? 4));
    return at === null ? undefined : { floor: at, name: WEBSITE_STUDIO.name, stations: studioStations(ninaSections) };
  }, [isStudio, desks, ninaSections]);

  // Escape closes the inspector, then leaves the building. Captured first so the map's own
  // Escape handler (which clears the map selection) does not also fire.
  const exit = useCallback(() => leaveBuilding(reduced), [reduced]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      if (picked) setPicked(null);
      else exit();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [picked, exit]);

  if (!project || !plan) return null;
  const visibleDesks=desks.filter(d=>floor===-1||(d.floor??4)===floor);
  const topFloor=visibleDesks.length>0;
  const row = picked ? rows.get(picked) : undefined;
  const states = [...new Set(desks.map((d) => d.runtime.state))];

  return (
    <div className={`office-layer phase-${phase ?? "inside"} ${light === "night" ? "night" : ""}`} role="region" aria-label={`${project.name} office`}>
      <div className="office-stage">
        <OfficeScene
          plan={plan}
          floor={floor}
          desks={desks}
          automations={automations}
          wall={{ title: project.name, repo: project.repository, line: verifiedState(repos[project.repository]).label }}
          light={light}
          reduced={reduced}
          selected={picked}
          onSelect={setPicked}
          api={api}
          studio={studio}
        />
        <nav className="skyline-floor-picker office-floor-nav" aria-label="Building floor navigation"><strong>Floor navigation</strong>{[-1,4,3,2,1,0].map(n=><button key={n} aria-pressed={floor===n} onClick={()=>{setFloor(n);setPicked(null);}}>{n===-1?"All floors":n===0?"Lobby":`Floor ${n}`}</button>)}</nav>
        <div className="office-head">
          <button className="office-back" onClick={exit}>
            <span aria-hidden>‹</span> Exit building
          </button>
          <div>
            <div className="eyebrow">Headquarters · {project.repository}</div>
            <h2>{project.name}</h2>
            <div className="muted small">{`${floor===-1?"All floors · Lobby, hallways & elevator":floor===0?"Lobby":`Floor ${floor}`} · ${floor===4||floor===-1?"Agents by assigned floor":floor===3&&projectId==="ai-ops-atlas"?"Atlas system production":studio?.floor===floor?`${studio.name}: Nina's private office, ${studio.stations.length} live screens from her dashboard`:"Shared spaces"}`}</div>
          </div>
          {pending.some((p) => agents.some((a) => a.id === p.agentId)) && (
            <button className="office-awaiting" onClick={() => {setFloor(4);setPicked(pending.find((p) => agents.some((a) => a.id === p.agentId))!.agentId);}}>
              <i /> {pending.filter((p) => agents.some((a) => a.id === p.agentId)).length} awaiting approval
            </button>
          )}
        </div>

        {desks.length === 0 && (
          <div className="office-empty">
            <h3>No AI agents work here yet</h3>
            <p>{automations ? `This project runs ${automations === 1 ? "1 automation" : `${automations} automations`}. Automations are workflows, so they have no desks.` : "This project has no registered agents or automations, so the office has no desks."}</p>
          </div>
        )}

        {desks.length > 0 && topFloor && (
          <details className="office-roster" aria-label="Select an agent">
            <summary>AI agents <span>{visibleDesks.length}</span></summary>
            <div className="office-roster-list">
            {byTier(visibleDesks, (d) => d.ws.tier).map((g) => (
              <div key={g.tier} className="office-roster-group" role="group" aria-label={g.label}>
                <div className="office-roster-tier">{g.label} <span>{g.items.length}</span></div>
                {g.items.map((d) => (
                  <button key={d.ws.id} className={picked === d.ws.agentId ? "on" : ""} onClick={() => setPicked(picked === d.ws.agentId ? null : d.ws.agentId)} title={`${d.name}: ${RUNTIME_LABEL[d.runtime.state]}`}>
                    <i style={{ background: STATE_COLOR[d.runtime.state] }} />
                    {d.name}
                  </button>
                ))}
              </div>
            ))}
            </div>
          </details>
        )}

        <div className="office-legend" aria-label="Workstation states">
          {states.map((s) => (
            <span key={s}>
              <i style={{ background: STATE_COLOR[s] }} />
              {RUNTIME_LABEL[s]}
            </span>
          ))}
        </div>

        <div className="map-controls office-controls">
          <button className="icon-btn" onClick={() => api.current?.orbit(-0.35)} aria-label="Orbit left" title="Orbit left">
            <span aria-hidden>⟲</span>
          </button>
          <button className="icon-btn" onClick={() => api.current?.orbit(0.35)} aria-label="Orbit right" title="Orbit right">
            <span aria-hidden>⟳</span>
          </button>
          <button className="icon-btn" onClick={() => api.current?.reset()} aria-label="Reset view" title="Reset view">
            <Icon name="focus" size={17} />
          </button>
          <button className="icon-btn" onClick={() => api.current?.zoom(1.25)} aria-label="Zoom in" title="Zoom in">
            <Icon name="plus" size={17} />
          </button>
          <button className="icon-btn" onClick={() => api.current?.zoom(0.8)} aria-label="Zoom out" title="Zoom out">
            <Icon name="minus" size={17} />
          </button>
        </div>
      </div>

      {row && (
        <AgentInspectionPanel
          row={row}
          onClose={() => setPicked(null)}
          onProfile={() => {
            leaveBuilding(true);
            setView("agents");
          }}
          branch={repoData(repos[row.entry.profile.repository])?.defaultBranch ?? "HEAD"}
        />
      )}
    </div>
  );
}

const firstFor = (ps: Proposal[], agentId: string) => ps.find((p) => p.agentId === agentId);

const RESULT_LABEL: Record<ExecutionRecord["result"], string> = { success: "Succeeded", failure: "Failed", running: "In progress", other: "Other" };

/** AgentInspectionPanel: the registry profile plus what verified telemetry says right now. */
function AgentInspectionPanel({ row, onClose, onProfile, branch }: { row: Row; onClose: () => void; onProfile: () => void; branch: string }) {
  const { entry, runtime, history } = row;
  const p = entry.profile;
  const t = entry.telemetry;
  const errors = history.filter((e) => e.result === "failure").slice(0, 3);
  const file = (path: string) => `https://github.com/${p.repository}/blob/${branch}/${path}`;
  const lastVerified = history.find((e) => e.result === "success") ?? null;
  // A heartbeat is newer evidence of life than the last run, so it counts as received too.
  const received = [t.productionSeenAt, history[0]?.at].filter((x): x is string => !!x).sort().pop() ?? null;
  return (
    <aside className="panel docked office-panel" aria-label={`${p.title} details`}>
      <div className="panel-head">
        <div className="grow">
          <div className="eyebrow">Agent · {p.project.name}</div>
          <h2>{p.title}</h2>
          {p.originalName && <div className="muted small">Manifest name: {p.originalName}</div>}
          <div className="chips" style={{ marginTop: 10 }}>
            <span className={`chip office-state s-${runtime.state}`}>
              <i style={{ background: STATE_COLOR[runtime.state] }} />
              {RUNTIME_LABEL[runtime.state]}
            </span>
            <OperationalPill op={entry.operational} />
            <StatusPill status={entry.status} />
          </div>
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="Close agent details">
          <Icon name="close" />
        </button>
      </div>
      <div className="panel-body selectable">
        <section>
          <div className="section-title">Current status</div>
          <p style={{ margin: 0, fontSize: 13.5 }}>{runtime.reason}</p>
          <div className="muted small">Source: {runtime.source ?? <NA kind="connected" />}</div>
          {runtime.source && <div className="muted small">Last received: {received ? `${formatDateTime(received)} (${relative(received)})` : "Nothing received yet"}</div>}
        </section>
        {isReportAgent(p.id) && (
          <section>
            <div className="section-title">Latest report</div>
            <AgentReportSummary agent={p.id} onOpen={onProfile} />
          </section>
        )}
        {ACTION_AGENTS[p.id] && (
          <section>
            <div className="section-title">Awaiting your approval</div>
            <ApprovalQueue agentId={p.id} compact />
          </section>
        )}
        <section>
          <div className="section-title">Autonomy</div>
          <AutonomyMeter level={p.governance.autonomy} />
          {p.governance.approval && <div className="muted small">Approval: {p.governance.approval}</div>}
        </section>
        <section>
          <div className="section-title">Role</div>
          <p style={{ margin: 0, fontSize: 14 }}>{p.mission.purpose}</p>
          <div className="muted small">
            {CATEGORY_LABEL[p.category]}
            {p.subcategory ? ` · ${p.subcategory}` : ""}
          </div>
        </section>
        <ListField title="Responsibilities" items={p.responsibilities.tasks} />
        <dl className="kv">
          <dt>Repository</dt>
          <dd>
            <ExternalLink href={p.repositoryUrl}>{p.repository}</ExternalLink>
          </dd>
          <dt>Framework</dt>
          <dd>{p.framework}</dd>
          {p.model && (
            <>
              <dt>Model</dt>
              <dd>{p.model}</dd>
            </>
          )}
          <dt>Runtime</dt>
          <dd>{p.execution.environment ?? <NA />}</dd>
          <dt>Trigger</dt>
          <dd>{p.execution.trigger ?? <NA />}</dd>
          <dt>Last verified</dt>
          <dd>{lastVerified ? `${formatDate(lastVerified.at)} (${relative(lastVerified.at)})` : <NA kind="verified" />}</dd>
        </dl>
        <ListField title="Tools and integrations" items={p.responsibilities.tools} />
        <section>
          <div className="section-title">Recent task history</div>
          {history.length === 0 ? (
            <div className="muted small">{t.loaded || ACTION_AGENTS[p.id] ? "No executions observed yet." : runtime.reason}</div>
          ) : (
            <ul className="runs">
              {history.slice(0, 8).map((e) => (
                <li key={`${e.at}${e.label}`}>
                  <i className={`h-${e.result === "success" ? "good" : e.result === "failure" ? "bad" : "unknown"}`} />
                  <span className="grow">
                    {e.url ? <ExternalLink href={e.url}>{e.label}</ExternalLink> : e.label}
                    <span className="muted"> · {RESULT_LABEL[e.result]}</span>
                  </span>
                  <span className="muted small" title={formatDateTime(e.at)}>
                    {relative(e.at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        {errors.length > 0 && (
          <section>
            <div className="section-title">Recent failures</div>
            <ul className="runs">
              {errors.map((e) => (
                <li key={`f${e.at}`}>
                  <i className="h-bad" />
                  <span className="grow">{e.url ? <ExternalLink href={e.url}>{e.label}</ExternalLink> : e.label}</span>
                  <span className="muted small">{relative(e.at)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section>
          <div className="section-title">Sources</div>
          <div className="links">
            {p.docs.source && (
              <ExternalLink href={file(p.docs.source)}>
                <Icon name="external" size={14} /> Source on GitHub
              </ExternalLink>
            )}
            {p.docs.technical && (
              <ExternalLink href={file(p.docs.technical)}>
                <Icon name="external" size={14} /> Technical notes
              </ExternalLink>
            )}
            <ExternalLink href={p.repositoryUrl}>
              <Icon name="external" size={14} /> Repository
            </ExternalLink>
          </div>
        </section>
        <button className="ghost-btn office-profile" onClick={onProfile}>
          <Icon name="agents" size={15} /> Open full profile
        </button>
      </div>
    </aside>
  );
}

