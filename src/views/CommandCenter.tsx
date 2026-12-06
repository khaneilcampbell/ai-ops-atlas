import { useEffect, useMemo, useState } from "react";
import "../styles/command-center.css";
import { AgentAvatar, useAgentIdentity } from "../components/AgentIdentity";
import { ExternalLink } from "../components/bits";
import { Icon } from "../components/Icon";
import { ProductDiscoveryMission } from "./commandCenter/ProductDiscovery";
import { OperationalIntelligence } from "./commandCenter/OperationalIntelligence";
import { useIntel } from "../intel/state";
import { fetchOutputs, fetchTextPreview, fileUrl, libraryAvailability, openLibrary, openOnMac } from "../library/client";
import { safeFilename, type OutputSummary } from "../library/model";
import { isTauri } from "../lib/env";
import { relative } from "../lib/time";
import { useN8nRuns } from "../n8n/runs";
import { fetchHealth, type HealthLoad } from "../observability/health";
import { agentStatuses, IDENTITY_STATUS_LABEL, type IdentityStatus } from "../registry/agentStatus";
import { buildRegistry } from "../registry/registry";
import { useAtlas } from "../state";
import { IntelligenceCoreChip } from "./core/IntelligenceCoreChip";
import {
  checklist,
  DELIVERABLE_STATE_LABEL,
  deliverables,
  integrations,
  MISSION,
  MISSION_STATUS_LABEL,
  missionStatus,
  parseRunSummary,
  RUN_OUTPUT_KEY,
  STEP_STATE_LABEL,
  stepStates,
  STEPS,
  TEAM,
  type LibraryLoad,
  type MissionStatus,
  type RunSummary,
  type TeamRole,
} from "../commandCenter/mission";

// The Atlas Command Center: two missions. The daily Atlas System Health Check (below), the four catalog
// agents on it, its n8n workflow step by step, and what it delivered. Every state is read from
// n8n, the Output Library and the site's health report; "No run yet" until a run has happened.

const STATUS_TONE: Record<MissionStatus, string> = { loading: "muted", "not-connected": "muted", missing: "warn", draft: "warn", running: "live", active: "good", idle: "muted", failing: "bad" };

/** The latest run record and the deliverables, from the Output Library. */
function useMissionLibrary(): { lib: LibraryLoad; run: RunSummary | null } {
  const [lib, setLib] = useState<LibraryLoad>({ kind: "loading" });
  const [run, setRun] = useState<RunSummary | null>(null);
  useEffect(() => {
    const can = libraryAvailability();
    if (!can.ok) {
      setLib({ kind: "unavailable", message: can.message });
      return;
    }
    const ctl = new AbortController();
    (async () => {
      try {
        const page = await fetchOutputs({ q: MISSION.id, agent: MISSION.owner }, ctl.signal);
        setLib({ kind: "ok", outputs: page.outputs, storageConnected: page.storageConnected });
        const rec = page.outputs.find((o) => o.outputKey === RUN_OUTPUT_KEY);
        if (rec && rec.latest.storage === "saved") {
          const { text } = await fetchTextPreview(rec.id, rec.latest.version, ctl.signal);
          setRun(parseRunSummary(text));
        }
      } catch (e) {
        if (!ctl.signal.aborted) setLib({ kind: "error", message: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => ctl.abort();
  }, []);
  return { lib, run };
}

function useHealth(): HealthLoad {
  const [h, setH] = useState<HealthLoad>({ kind: "loading" });
  useEffect(() => {
    let live = true;
    void fetchHealth().then((v) => live && setH(v));
    return () => {
      live = false;
    };
  }, []);
  return h;
}

/** The file itself: the authorized file route on the web page, Preview or Numbers in the Mac app. */
function FileLink({ output, title }: { output: OutputSummary; title: string }) {
  const v = output.latest;
  if (isTauri())
    return (
      <button type="button" className="cc-file-open" onClick={() => void openOnMac(output.id, v.version, safeFilename(v.title, v.mime)).catch(() => undefined)}>
        {title}
      </button>
    );
  return (
    <a href={fileUrl(output.id, v.version, "inline")} target="_blank" rel="noreferrer noopener">
      {title}
    </a>
  );
}

function TeamMember({ role, status }: { role: TeamRole; status: IdentityStatus }) {
  const who = useAgentIdentity(role.agentId);
  return (
    <li className="cc-member">
      <AgentAvatar identity={who} size={52} status={status} />
      <div className="cc-member-text">
        <b>{role.role}</b>
        <span className="selectable">{who.name}</span>
        <small>
          <i className={`cc-dot st-${status}`} aria-hidden /> {IDENTITY_STATUS_LABEL[status]}
        </small>
      </div>
    </li>
  );
}

const MISSIONS = [
  { id: "health", label: "System Health Check" },
  { id: "discovery", label: "Benjaire Product Discovery" },
] as const;
type MissionTab = (typeof MISSIONS)[number]["id"];

export function CommandCenterView() {
  const [tab, setTab] = useState<MissionTab>("health");
  return (
    <div className="cc">
      <header className="cc-head">
        <h1>Atlas Command Center</h1>
        <p>AI Agent Operations · Orchestration · Execution</p>
        <IntelligenceCoreChip />
      </header>
      <OperationalIntelligence />
      <div className="cc-mission-tabs" role="tablist" aria-label="Missions">
        {MISSIONS.map((m) => (
          <button key={m.id} type="button" role="tab" aria-selected={tab === m.id} className={tab === m.id ? "on" : ""} onClick={() => setTab(m.id)}>
            {m.label}
          </button>
        ))}
      </div>
      {tab === "health" ? <HealthCheckMission /> : <ProductDiscoveryMission />}
    </div>
  );
}

function HealthCheckMission() {
  const { catalog, repos, setView } = useAtlas();
  const { telemetry: intel } = useIntel();
  const n8n = useN8nRuns();
  const health = useHealth();
  const { lib, run } = useMissionLibrary();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  const statuses = useMemo(() => agentStatuses(catalog.agents, new Map(buildRegistry(catalog, repos, intel).map((e) => [e.profile.id, e.telemetry]))), [catalog, repos, intel]);
  const { status, workflow } = missionStatus(n8n, now);
  const steps = stepStates(run, status === "running");
  const files = deliverables(lib);
  const teamInCatalog = TEAM.filter((t) => catalog.agents.some((a) => a.id === t.agentId)).length;
  const check = checklist(run, teamInCatalog, files);
  const links = integrations(n8n, health);
  const lastRun = workflow?.runs.find((r) => r.stoppedAt) ?? null;
  const roleOf = (id: string) => TEAM.find((t) => t.id === id)!;
  const memberStatus = (agentId: string): IdentityStatus => statuses.get(agentId)?.status ?? "unknown";

  return (
    <>
      <div className="cc-grid">
        <section className="cc-card cc-mission" aria-label="Mission">
          <div className="cc-card-title">
            <span className="cc-eyebrow">Mission</span>
            <span className={`cc-pill ${STATUS_TONE[status]}`}>{MISSION_STATUS_LABEL[status]}</span>
          </div>
          <h2>{MISSION.name}</h2>
          <p className="cc-goal">{MISSION.goal}</p>
          <p className="cc-meta">
            {status === "draft" ? "Waiting for Khaneil to publish it in n8n. " : ""}
            {lastRun ? `Last run ${relative(lastRun.stoppedAt!)} (${lastRun.status}). ` : "No run yet. "}
            {run ? `Last report ${relative(run.finishedAt)}.` : ""}
          </p>
        </section>

        <section className="cc-card cc-team" aria-label="Agent team">
          <div className="cc-card-title">
            <span className="cc-eyebrow">Agent team</span>
            <span className="cc-count">{teamInCatalog} agents</span>
          </div>
          <ul>
            {TEAM.map((r) => (
              <TeamMember key={r.id} role={r} status={memberStatus(r.agentId)} />
            ))}
          </ul>
        </section>

        <section className="cc-card cc-flow" aria-label="Workflow">
          <div className="cc-card-title">
            <span className="cc-eyebrow">
              <Icon name="flow" size={14} /> n8n · Atlas Workflow: System Health Check
            </span>
            <span className="cc-count">{MISSION.schedule} · {workflow?.active ? "Published" : "Draft"}</span>
          </div>
          <ol className="cc-steps">
            {STEPS.map((s, i) => {
              const st = steps[s.id];
              const owner = roleOf(s.owner);
              return (
                <li key={s.id} className={`cc-step st-${st.state}`}>
                  <span className="cc-step-n">{i + 1}</span>
                  <b>{s.label}</b>
                  <small className="cc-step-owner">{owner.role}</small>
                  <span className="cc-step-state">{STEP_STATE_LABEL[st.state]}</span>
                  {st.state !== "no-run" && st.state !== "running" && <small className="cc-step-detail selectable">{st.detail}</small>}
                  {s.knowledge && <i className="cc-kb-tick" title="Uses the Atlas Knowledge Base" aria-hidden />}
                </li>
              );
            })}
          </ol>
          <div className="cc-kb">
            <Icon name="layers" size={14} /> <b>Atlas Knowledge Base</b> · catalog, Output Library · used by {STEPS.filter((s) => s.knowledge).map((s) => s.label).join(", ")}
          </div>
          <div className="cc-flow-foot">
            <ExternalLink href={MISSION.n8nUrl} className="cc-link">
              Open in n8n <Icon name="external" size={12} />
            </ExternalLink>
            <span>Fixes are proposals; nothing changes or merges without Khaneil's OK.</span>
          </div>
        </section>

        <section className="cc-card cc-status" aria-label="Execution status">
          <div className="cc-card-title">
            <span className="cc-eyebrow">Execution status</span>
            <span className="cc-count">{run ? `Run ${run.execution}` : "No run yet"}</span>
          </div>
          <ul className="cc-checks">
            {check.items.map((c) => (
              <li key={c.label} className={c.done ? "done" : ""}>
                <i aria-hidden>{c.done ? <Icon name="check" size={12} /> : null}</i>
                <span>
                  {c.label}
                  <small>{c.detail}</small>
                </span>
              </li>
            ))}
          </ul>
          <div className="cc-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={check.progress} aria-label="Mission progress">
            <span style={{ width: `${check.progress}%` }} />
          </div>
          <p className="cc-progress-label">{check.progress}% complete{run?.claude.used ? ` · Claude ${run.claude.model}, $${(run.claude.costUsd ?? 0).toFixed(4)} of $${run.claude.capUsd} cap` : ""}</p>
        </section>

        <section className="cc-card cc-outputs" aria-label="Outputs and deliverables">
          <div className="cc-card-title">
            <span className="cc-eyebrow">Outputs &amp; deliverables</span>
            <button type="button" className="cc-link" onClick={() => { setView("map"); requestAnimationFrame(() => openLibrary()); }}>
              Output Library
            </button>
          </div>
          {lib.kind === "error" || lib.kind === "unavailable" ? <p className="cc-note">{lib.message}</p> : null}
          <ul className="cc-files">
            {files.map((f) => (
              <li key={f.id} className={`st-${f.state}`}>
                <Icon name={f.kind === "PDF" || f.kind === "Spreadsheet" ? "download" : "tasks"} size={16} />
                <span>
                  {f.output && f.state !== "failed" && f.state !== "saving" ? (
                    <FileLink output={f.output} title={f.title} />
                  ) : (
                    f.title
                  )}
                  <small>
                    {f.kind} · <em>{DELIVERABLE_STATE_LABEL[f.state]}</em>
                  </small>
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="cc-card cc-integrations" aria-label="Key integrations">
        <span className="cc-eyebrow">Key integrations</span>
        <ul>
          {links.map((i) => (
            <li key={i.id} className={`st-${i.state}`} title={i.detail}>
              <i className="cc-dot" aria-hidden />
              <b>{i.label}</b>
              <small>{i.state === "live" ? "Live" : i.state === "problem" ? "Problem" : i.state === "checking" ? "Checking" : "Not connected"}</small>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
