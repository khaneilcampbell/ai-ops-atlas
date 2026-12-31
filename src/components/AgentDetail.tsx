// An agent's detail panel (overview, work report, output, intelligence, workday). Moved out of DetailPanel.tsx.
import { AgentMemoryPanel } from "../views/tasks/MemoryPanels";
import { RoutinePanel } from "../views/agents/RoutinePanel";
import { AgentOutput } from "./AgentOutput";
import { RunButton } from "./RunSheet";
import { hasIntelligence, IntelligenceTab } from "../views/agents/IntelligenceTab";
import { AgentPresence } from "../views/agents/PresenceEditor";
import { ClaudeReviewHandoff } from "./ClaudeReviewHandoff";
import { isAiAgent } from "../catalog/roles";
import { useMemo, useState } from "react";
import { Icon } from "./Icon";
import { CopyValue, ExternalLink, StatusPill } from "./bits";
import { activityFeed, effectiveLastRun, observedRun, repoData } from "../lib/derive";
import { formatDate, relative } from "../lib/time";
import { useAtlas } from "../state";
import type { Agent } from "../catalog/types";
import { AgentOrganizationRows } from "./Organization";
import { BuildingTasks } from "./BuildingTasks";
import { Head } from "./DetailHead";
import { NinaDashboard } from "./NinaDashboard";
import { YusufDashboard } from "./YusufDashboard";
import { hasWorkReport } from "../selfReports/workReport";
import { WorkReport } from "../views/agents/WorkReport";
import { identityFor } from "../registry/identity";

function githubFileUrl(agent: Agent, branch = "HEAD") {
  return agent.source ? `https://github.com/${agent.repository}/blob/${branch}/${agent.source}` : undefined;
}

export function AgentDetail({ id, onClose }: { id: string; onClose?:()=>void }) {
  const [tab, setTab] = useState<"overview" | "work" | "output" | "intelligence" | "workday">("overview");
  const { catalog, repos, select } = useAtlas();
  const agent = catalog.agents.find((a) => a.id === id);
  const tabs = (["overview", ...(hasWorkReport(id) ? ["work"] : []), "output", ...(hasIntelligence(id) ? ["intelligence"] : []), ...(agent && isAiAgent(agent) ? ["workday"] : [])] as const) as readonly ("overview" | "work" | "output" | "intelligence" | "workday")[];
  const history = useMemo(() => activityFeed(catalog, repos, { agent: id }), [catalog, repos, id]);
  if (!agent) return <Head eyebrow="Agent" title="Not found" />;
  const itemLabel = isAiAgent(agent) ? "Agent" : "Automation";
  const project = catalog.projects.find((p) => p.id === agent.projectId);
  const snap = repoData(repos[agent.repository]);
  const last = effectiveLastRun(agent, snap);
  const run = observedRun(agent, snap);
  const source = githubFileUrl(agent, snap?.defaultBranch);

  return (
    <>
      <Head eyebrow={`${itemLabel} · ${project?.name ?? agent.projectId}`} title={agent.name} onClose={onClose}>
        <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap" }}>
          <StatusPill status={agent.status} />
          <span className="chip">{agent.framework}</span>
          <span style={{ marginLeft: "auto" }}><RunButton agent={agent} /></span>
        </div>
      </Head>
      <div className="panel-tabs" role="tablist" aria-label={`${itemLabel} sections`}>
        {tabs.map((name, i) => <button key={name} id={`agent-${id}-${name}-tab`} role="tab" aria-selected={tab === name} aria-controls={`agent-${id}-panel`} tabIndex={tab === name ? 0 : -1} className={tab === name ? "on" : ""} onClick={() => setTab(name)} onKeyDown={event => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const next = event.key === "Home" ? tabs[0] : event.key === "End" ? tabs[tabs.length - 1] : tabs[(i + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
          setTab(next);
          document.getElementById(`agent-${id}-${next}-tab`)?.focus();
        }}>{name === "overview" ? "Overview" : name === "work" ? "Intelligence Report" : name === "output" ? "Output" : name === "workday" ? "Workday" : "Capabilities"}</button>)}
      </div>
      <div className="panel-body selectable" id={`agent-${id}-panel`} role="tabpanel" aria-labelledby={`agent-${id}-${tab}-tab`}>
        {tab === "work" ? <WorkReport agentId={agent.id} agentName={identityFor(agent.id, catalog.agents).name} /> : tab === "workday" ? <><RoutinePanel agentId={agent.id}/><AgentPresence agentId={agent.id}/></> : tab === "intelligence" ? <IntelligenceTab agentId={agent.id}/> : tab === "output" ? <AgentOutput agent={agent}/> : <>
        <p style={{ margin: 0, fontSize: 14 }}>{agent.purpose}</p>
        <ClaudeReviewHandoff agent={agent}/>
        <BuildingTasks agentId={agent.id}/>
        <NinaDashboard agentId={agent.id}/>
        <YusufDashboard agentId={agent.id}/>
        <dl className="kv">
          <dt>Project</dt>
          <dd>{project?.name}</dd>
          <AgentOrganizationRows id={agent.id} />
          <dt>Repository</dt>
          <dd>
            <button className="text-btn" style={{ padding: 0 }} onClick={() => select({ kind: "repo", id: agent.repository })}>
              {agent.repository}
            </button>
          </dd>
          {agent.model && (
            <>
              <dt>Model</dt>
              <dd>{agent.model}</dd>
            </>
          )}
          {agent.runtime && (
            <>
              <dt>Runtime</dt>
              <dd>{agent.runtime}</dd>
            </>
          )}
          {agent.trigger && (
            <>
              <dt>Trigger</dt>
              <dd>{agent.trigger}</dd>
            </>
          )}
          {agent.source && (
            <>
              <dt>Source</dt>
              <dd className="mono">
                <CopyValue value={agent.source} title="Copy source path" />
              </dd>
            </>
          )}
          <dt>Last run</dt>
          <dd>
            {last ? `${formatDate(last)} (${relative(last)})` : <span className="muted">Not recorded in the manifest</span>}
            {run && <div className="muted small">From GitHub Actions: {run.conclusion ?? run.status}</div>}
          </dd>
        </dl>
        <div>
          <div className="section-title">Links</div>
          <div className="links">
            {source && (
              <ExternalLink href={source}>
                <Icon name="external" size={14} /> Source on GitHub
              </ExternalLink>
            )}
            <ExternalLink href={`https://github.com/${agent.repository}`}>
              <Icon name="external" size={14} /> Repository
            </ExternalLink>
            {agent.links.map((l) => (
              <ExternalLink key={l.url} href={l.url}>
                <Icon name="external" size={14} /> {l.label}
              </ExternalLink>
            ))}
          </div>
        </div>
        <div>
          <div className="section-title">Activity history</div>
          {history.length === 0 ? (
            <div className="muted small">No history recorded yet. Live run history arrives with the n8n and local adapters in the next phase.</div>
          ) : (
            <ul className="timeline">
              {history.map((h) => (
                <li key={h.id} className={`k-${h.kind}`}>
                  <div className="small">{h.url ? <ExternalLink href={h.url}>{h.title}</ExternalLink> : h.title}</div>
                  <div className="muted small">
                    {formatDate(h.at)} · {h.subtitle}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
        <AgentMemoryPanel agentId={agent.id} />
        </>}
      </div>
    </>
  );
}
