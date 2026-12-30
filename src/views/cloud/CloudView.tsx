import { useMemo, useState } from "react";
import "../../styles/cloud.css";
import { catalog } from "../../catalog";
import { AgentAvatar } from "../../components/AgentIdentity";
import { cloudPage } from "../../infra/cloudDetail";
import { ORACLE_LINKS, useCloudWorker } from "../../infra/cloudWorker";
import { openLibrary } from "../../library/client";
import { identityFor } from "../../registry/identity";
import { useAtlas } from "../../state";
import { useTimeZone } from "../../lib/timezone";
import { ceilingFor } from "../../intelligence/agentConfig";
import { AgentConfigDrawer } from "./AgentConfigDrawer";

/**
 * Intel → Cloud (Khaneil picked "New Cloud tab in Intel", 2026-12-21): the Oracle Cloud worker in detail.
 * The Cloud worker card stays in the Infrastructure Control Tower; this page reads the same route, which also
 * sends the heartbeat history, recent jobs, agents, AI spend and the emergency stop.
 */
export function CloudView() {
  useTimeZone();
  const { setView } = useAtlas();
  const { data, refresh } = useCloudWorker(true);
  const nameOf = (id: string) => identityFor(id, catalog.agents).name;
  const page = useMemo(() => (data.state === "ready" ? cloudPage(data.value, nameOf) : null), [data]);
  const [configuring, setConfiguring] = useState<string | null>(null);

  return (
    <div className="page cloud-page">
      {configuring ? <AgentConfigDrawer agent={configuring} onClose={() => setConfiguring(null)} /> : null}
      <div className="page-head">
        <div className="grow">
          <div className="eyebrow">Intel · Cloud</div>
          <h1>Oracle Cloud worker</h1>
          <p className="lede">The free Oracle machine that runs Atlas agents without your Macs. Every figure is the worker's own heartbeat (every 5 minutes) or a job record.</p>
        </div>
        {page ? <span className="cloud-badge" data-health={page.health}>{page.badge}</span> : null}
        <button className="text-btn small" onClick={refresh}>Refresh</button>
      </div>

      {!page ? (
        <section className="card card-pad"><p className="muted">{data.state === "loading" ? "Loading the cloud worker…" : data.state === "ready" ? "" : data.message}</p></section>
      ) : (
        <>
          <div className="cloud-answers cloud-answers-4" aria-label="Four answers">
            {page.answers.map((a) => (
              <div key={a.question}>
                <span className="muted small">{a.question}</span>
                <strong>{a.answer}</strong>
                <span className="muted small">{a.detail}</span>
              </div>
            ))}
          </div>

          <div className="cloud-grid">
            <section className="card" aria-labelledby="cloud-vitals">
              <div className="card-head"><h2 className="grow" id="cloud-vitals">Vitals</h2><span className="muted small">from the last heartbeat</span></div>
              <div className="card-foot">
                {page.bars.length ? (
                  <div className="cloud-bars">
                    {page.bars.map((b) => (
                      <div key={b.label}>
                        <span className="small">{b.label}</span>
                        <span className="cloud-bar" role="meter" aria-label={b.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(b.share * 100)}><i style={{ width: `${Math.max(2, b.share * 100)}%` }} /></span>
                        <span className="small">{b.text}</span>
                      </div>
                    ))}
                  </div>
                ) : <p className="muted small">No measurements yet.</p>}
                <h3 className="cloud-sub">CPU, last 24 hours</h3>
                {page.chart.empty ? <p className="muted small cloud-empty">{page.chart.empty}</p> : null}
                {page.chart.bars.length ? (
                  <div className="cloud-chart" role="img" aria-label="CPU each hour for the last 24 hours">
                    {page.chart.bars.map((b, i) => (
                      <span key={b.hour} title={b.title} data-gap={b.height == null ? "" : undefined}>
                        <i style={{ height: b.height == null ? undefined : `${Math.round(b.height * 100)}%` }} />
                        {i % 6 === 0 ? <em>{b.label}</em> : null}
                      </span>
                    ))}
                  </div>
                ) : null}
                <p className={`small ${page.chart.idleRisk ? "run-failure" : "muted"}`}>Oracle's idle test: {page.chart.idle}</p>
                <p className="muted small">Oracle reclaims a free machine when CPU, network and memory all stay under 20% for 7 days. Atlas shows this and never makes fake load.</p>
              </div>
            </section>

            <div className="cloud-stack-col">
            <section className="card cloud-dispatcher" aria-labelledby="cloud-dispatcher">
              {(() => {
                const y = identityFor(page.dispatcher.agentId, catalog.agents);
                return (
                  <>
                    <div className="card-head"><h2 className="grow cloud-agent" id="cloud-dispatcher"><AgentAvatar identity={y} size={24} />Dispatched by {y.name}</h2><span className="muted small">{y.role} · no AI</span></div>
                    <div className="card-foot">
                    <p className="muted small">{page.dispatcher.note}</p>
                    {page.dispatcher.stats.length ? (
                      <div className="cloud-dispatch-stats">
                        {page.dispatcher.stats.map((s) => <div key={s.label}><strong className={s.tone === "bad" ? "run-failure" : undefined}>{s.value}</strong><span className="muted small">{s.label}</span></div>)}
                      </div>
                    ) : null}
                    </div>
                  </>
                );
              })()}
            </section>
            <section className="card" aria-labelledby="cloud-agents">
              <div className="card-head"><h2 className="grow" id="cloud-agents">Agents that run here</h2><span className="muted small">{page.agents.length}</span></div>
              <table className="table cloud-table cloud-stack">
                <thead><tr><th>Agent</th><th>Work</th><th>Last run</th><th>AI</th><th><span className="sr-only">Settings</span></th></tr></thead>
                <tbody>
                  {page.agents.map((a) => {
                    const id = identityFor(a.agentId, catalog.agents);
                    return (
                      <tr key={`${a.agentId}|${a.work}`}>
                        <td><span className="cloud-agent"><AgentAvatar identity={id} size={22} />{id.name}</span></td>
                        <td data-label="Work"><span>{a.work}{a.role === "Crew member" ? <span className="muted small"> · crew member</span> : null}</span></td>
                        <td data-label="Last run">{a.lastRun}</td>
                        <td data-label="AI"><span>{a.ai}{a.spend ? <span className="muted small"> · {a.spend} this month</span> : null}</span></td>
                        <td>{ceilingFor(a.agentId) ? <button className="btn small" aria-label={`Configure ${id.name}`} onClick={() => setConfiguring(a.agentId)}>Configure</button> : null}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
            </div>
          </div>

          <section className="card" aria-labelledby="cloud-jobs">
            <div className="card-head"><h2 className="grow" id="cloud-jobs">Recent jobs</h2><span className="muted small">newest 20</span></div>
            {page.jobs.length ? (
              <div className="cloud-scroll">
                <table className="table cloud-table cloud-stack">
                  <thead><tr><th>Mission</th><th>Agent</th><th>Work</th><th>Result</th><th>Waited</th><th>Ran</th><th>Memory after</th><th>AI used</th><th>When</th><th>Report</th></tr></thead>
                  <tbody>
                    {page.jobs.map((j) => (
                      <tr key={j.id}>
                        <td>{j.mission}</td>
                        <td data-label="Agent">{nameOf(j.agentId).split(" ")[0]}</td>
                        <td data-label="Work">{j.work}</td>
                        <td data-label="Result"><span><span className="cloud-state" data-tone={j.tone}>{j.stateLabel}</span>{j.error ? <span className="muted small cloud-error">{j.error}</span> : null}</span></td>
                        <td data-label="Waited">{j.waited}</td>
                        <td data-label="Ran">{j.ran}</td>
                        <td data-label="Memory after">{j.memory}</td>
                        <td data-label="AI used">{j.ai}</td>
                        <td data-label="When">{j.when}</td>
                        <td data-label="Report">{j.report ? <button className="text-btn small" onClick={() => { setView("map"); requestAnimationFrame(() => openLibrary({ agent: j.agentId })); }}>Open in Library</button> : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="muted small card-foot">{page.jobsNote}</p>}
            <p className="muted small card-foot">Failed and expired jobs show their reason. Nothing ever moves to your Macs.</p>
          </section>

          <div className="cloud-grid">
            <section className="card" aria-labelledby="cloud-machine">
              <div className="card-head"><h2 className="grow" id="cloud-machine">Machine</h2></div>
              <ul className="cloud-facts">{page.machine.map((f) => <li key={f.label}><span className="muted">{f.label}</span><span>{f.value}</span></li>)}</ul>
              <p className="muted small card-foot">Manage in Oracle: {ORACLE_LINKS.map((l, i) => <span key={l.url}>{i ? " · " : ""}<a href={l.url} target="_blank" rel="noreferrer">{l.label}</a></span>)}</p>
            </section>
            <section className="card" aria-labelledby="cloud-safety">
              <div className="card-head"><h2 className="grow" id="cloud-safety">Safety</h2></div>
              <ul className="cloud-facts">{page.safety.map((f) => <li key={f.label}><span className="muted">{f.label}</span><span>{f.value}</span></li>)}</ul>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
