// A repository's detail panel (overview, pull requests, agents, activity, insights). Moved out of DetailPanel.tsx.
import { RepositoryNotice } from "./RepositoryNotice";
import { isAiAgent, residentsLabel } from "../catalog/roles";
import { projectRepositories } from "../catalog/projects";
import { useMemo, useState } from "react";
import { Icon } from "./Icon";
import { CopyValue, ExternalLink, HealthBadge, Indicator, LANG_COLORS, StatusPill } from "./bits";
import { activityFeed, attentionItems, ciSuccess, latestPerWorkflow, overallHealth, repoData, repoHealth, type Health } from "../lib/derive";
import { frameworkColor } from "../views/mapLayout";
import { formatDate, relative } from "../lib/time";
import { useAtlas } from "../state";
import { IntelPanel } from "./IntelPanel";
import { RerunButton } from "./RerunButton";
import { PullRequests } from "./PullRequests";
import { GroupedAgents, ProjectOrganization } from "./Organization";
import { formatDateTime } from "../lib/timezone";
import { Head } from "./DetailHead";

const CONCLUSION_HEALTH: Record<string, Health> = { success: "good", failure: "bad", timed_out: "bad", cancelled: "warn", action_required: "warn" };

type RepoTab = "overview" | "pulls" | "agents" | "activity" | "insights";
const REPO_TABS: { id: RepoTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "pulls", label: "PRs" },
  { id: "agents", label: "Agents & automations" },
  { id: "activity", label: "Activity" },
  { id: "insights", label: "Insights" },
];

export function RepoDetail({ name }: { name: string }) {
  const { catalog, repos, refreshing, select, setView, setFilters, clearFilters } = useAtlas();
  const [more, setMore] = useState(false);
  const [tab, setTab] = useState<RepoTab>("overview");
  const state = repos[name];
  const snap = repoData(state);
  const project = catalog.projects.find((p) => projectRepositories(p, catalog.agents).includes(name));
  const agents = catalog.agents.filter((a) => a.repository === name);
  const history = useMemo(() => activityFeed(catalog, repos, { repo: name }), [catalog, repos, name]);
  const indicators = repoHealth(snap, agents.length);
  const workflows = snap ? latestPerWorkflow(snap.runs) : [];
  const languages = snap ? Object.entries(snap.languages).sort((a, b) => b[1] - a[1]) : [];
  const total = languages.reduce((s, [, v]) => s + v, 0);
  const frameworks = [...new Set(agents.map((a) => a.framework))];
  const models = [...new Set(agents.flatMap((a) => (a.model ? [a.model] : [])))];

  return (
    <>
      <Head eyebrow={project ? "Repository · Project resource" : "Repository · Not in the catalog yet"} title={name.split("/")[1]}>
        <div className="mono muted" style={{ marginTop: 4 }}>
          <CopyValue value={name} title="Copy repository name" />
        </div>
        <div className="chips" style={{ marginTop: 10 }}>
          {project && <StatusPill status={project.status} />}
          <HealthBadge health={snap ? overallHealth(indicators) : "unknown"} />
          {snap && <span className="chip">{snap.visibility}</span>}
          {snap?.archived && <span className="chip">Archived</span>}
        </div>
        {project && <button className="ghost-btn" style={{ marginTop: 12 }} onClick={() => select({ kind: "project", id: project.id })}><Icon name="map" size={15} /> Back to {project.name}</button>}
      </Head>
      <div className="panel-tabs" role="tablist" aria-label="Inspector sections">
        {REPO_TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "on" : ""} onClick={() => setTab(t.id)}>
            {t.label}
            {t.id === "agents" && agents.length > 0 && <span className="count">{agents.length}</span>}
          </button>
        ))}
      </div>
      <div className="panel-body selectable" role="tabpanel">
        {tab === "overview" && (
          <>
          {state?.kind === "error" && (
            <RepositoryNotice message={state.message}/>
          )}
          {!snap && state?.kind !== "error" && (refreshing ? <p className="muted small">Checking GitHub…</p> : <RepositoryNotice message="No repository snapshot"/>)}
          {(snap?.description ?? project?.summary) && <p style={{ margin: 0, fontSize: 14 }}>{snap?.description ?? project?.summary}</p>}

          {project && <ProjectOrganization project={project} agents={agents} latest={history[0]} />}

          <section>
            <div className="section-head">
              <div className="section-title">Verified health</div>
              <span className="source">{snap ? `GitHub · synced ${relative(snap.fetchedAt)}` : "Not synced yet"}</span>
            </div>
            <div className="health-grid">
              {indicators.map((i) => (
                <Indicator key={i.key} ind={i} />
              ))}
            </div>
            {workflows.length > 0 && (
              <ul className="runs">
                {workflows.map((r) => (
                  <li key={r.name}>
                    <i className={`h-${r.status !== "completed" ? "unknown" : (CONCLUSION_HEALTH[r.conclusion ?? ""] ?? "unknown")}`} />
                    <span className="grow">
                      <ExternalLink href={r.url}>{r.name}</ExternalLink>
                      <span className="muted"> · {r.status !== "completed" ? r.status.replace("_", " ") : r.conclusion}</span>
                    </span>
                    <span className="muted small" title={formatDateTime(r.createdAt)}>
                      {relative(r.createdAt)}
                    </span>
                    <RerunButton repo={name} run={r} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <div className="section-title">Tech stack</div>
            {total > 0 ? (
              <>
                <div className="lang-bar" role="img" aria-label={languages.map(([l, v]) => `${l} ${Math.round((v / total) * 100)}%`).join(", ")}>
                  {languages.map(([l, v]) => (
                    <i key={l} style={{ flexGrow: v, background: LANG_COLORS[l] ?? "var(--sage-400)" }} />
                  ))}
                </div>
                <div className="lang-legend">
                  {languages.slice(0, 5).map(([l, v]) => (
                    <span key={l} className="health">
                      <i className="lang-dot" style={{ background: LANG_COLORS[l] ?? "var(--sage-400)" }} />
                      {l} <span className="muted">{Math.round((v / total) * 100)}%</span>
                    </span>
                  ))}
                </div>
              </>
            ) : (
              <div className="muted small">{snap ? "GitHub reports no languages for this repository." : "Languages appear after the first sync."}</div>
            )}
            {(frameworks.length > 0 || models.length > 0 || (project?.tags.length ?? 0) > 0) && (
              <div className="chips" style={{ marginTop: 10 }}>
                {frameworks.map((f) => (
                  <span key={f} className="chip">
                    <i className="swatch" style={{ background: frameworkColor(f) }} />
                    {f}
                  </span>
                ))}
                {models.map((m) => (
                  <span key={m} className="chip">
                    {m}
                  </span>
                ))}
                {project?.tags.map((t) => (
                  <span key={t} className="chip muted-chip">
                    #{t}
                  </span>
                ))}
              </div>
            )}
          </section>

          <dl className="kv">
            <dt>Default branch</dt>
            <dd className="mono">{snap?.defaultBranch ?? "–"}</dd>
            <dt>Last push</dt>
            <dd>{snap?.pushedAt ? `${formatDate(snap.pushedAt)} (${relative(snap.pushedAt)})` : "–"}</dd>
            <dt>Stars</dt>
            <dd>{snap ? snap.stars : "–"}</dd>
            <dt>License</dt>
            <dd>{snap ? (snap.license ?? "None") : "–"}</dd>
          </dl>
          <div>
            <div className="section-title">Links</div>
            <div className="links">
              <ExternalLink href={`https://github.com/${name}`}>
                <Icon name="external" size={14} /> Open on GitHub
              </ExternalLink>
              {snap?.homepage && (
                <ExternalLink href={snap.homepage}>
                  <Icon name="external" size={14} /> {snap.homepage.replace(/^https?:\/\//, "")}
                </ExternalLink>
              )}
              {project?.links.map((l) => (
                <ExternalLink key={l.url} href={l.url}>
                  <Icon name="external" size={14} /> {l.label}
                </ExternalLink>
              ))}
              {project && agents.length > 0 && (
                <button
                  className="text-btn link-row"
                  onClick={() => {
                    clearFilters();
                    setFilters({ project: project.id });
                    setView("agents");
                  }}
                >
                  <Icon name="agents" size={14} /> List these agents
                </button>
              )}
              <button className="text-btn link-row" onClick={() => setView("repos")}>
                <Icon name="repos" size={14} /> All repositories
              </button>
            </div>
          </div>
          </>
        )}
        {tab === "agents" && (
          <>
            {agents.length === 0 ? (
              <section>
                <div className="section-title">Agents (0)</div>
                <div className="muted small">{project ? "No agents are registered for this project." : "Add a manifest in catalog/ to register this repository's agents."}</div>
              </section>
            ) : (
              <GroupedAgents agents={agents} onPick={(id) => select({ kind: "agent", id })} />
            )}
          </>
        )}
        {tab === "activity" && (
          <>
          <div>
            <div className="section-title">Recent activity</div>
            {history.length === 0 ? (
              <div className="muted small">{snap ? "No commits or workflow runs in the synced window." : "Activity appears after the first sync."}</div>
            ) : (
              <>
                <ul className="timeline">
                  {history.slice(0, more ? 20 : 6).map((h) => (
                    <li key={h.id} className={`k-${h.kind}`}>
                      <div className="small">{h.url ? <ExternalLink href={h.url}>{h.title}</ExternalLink> : h.title}</div>
                      <div className="muted small" title={formatDateTime(h.at)}>
                        {relative(h.at)} · {h.subtitle}
                      </div>
                    </li>
                  ))}
                </ul>
                {history.length > 6 && (
                  <button className="text-btn small" onClick={() => setMore((m) => !m)}>
                    {more ? "Show less" : `Show ${Math.min(20, history.length) - 6} more`}
                  </button>
                )}
              </>
            )}
          </div>
          </>
        )}
        {tab === "pulls" && <PullRequests repo={name} />}
        {tab === "insights" && <RepoInsights name={name} />}
      </div>
      <div className="panel-foot">
        <ExternalLink href={`https://github.com/${name}`} className="btn primary">
          <Icon name="external" size={14} /> Open repository
        </ExternalLink>
        {project && agents.length > 0 ? (
          <button className="btn" onClick={() => {
    if (!project) return;
    clearFilters();
    setFilters({ project: project.id });
    setView("agents");
  }}>
            <Icon name="agents" size={14} /> View agents & automations
          </button>
        ) : (
          <button className="btn" onClick={() => setView("repos")}>
            <Icon name="repos" size={14} /> All repositories
          </button>
        )}
      </div>
    </>
  );
}

/** Facts computed from what Atlas has synced for one repository; nothing here is estimated. */
function RepoInsights({ name }: { name: string }) {
  const { catalog, repos, uncataloged, select } = useAtlas();
  const snap = repoData(repos[name]);
  const agents = catalog.agents.filter((a) => a.repository === name);
  const flags = useMemo(
    () => attentionItems(catalog, repos, [], Date.now(), uncataloged).filter((i) => i.target && (i.target.id === name || agents.some((a) => a.id === i.target!.id))),
    [catalog, repos, uncataloged, name, agents],
  );
  if (!snap)
    return (
      <>
        <div className="muted small">Insights appear after the first sync with GitHub.</div>
        <IntelPanel repo={name} />
      </>
    );
  const ci = ciSuccess(snap.runs);
  const branch = snap.defaultBranch ?? "the default branch";
  const ciNote = ci.counted
    ? `${ci.ok} of ${ci.counted} finished runs on ${branch}${ci.ignored ? ` · ${ci.ignored} skipped or cancelled, not counted` : ""}`
    : ci.ignored
      ? `Only skipped or cancelled runs on ${branch}`
      : `No finished runs on ${branch} synced`;
  const since = Date.now() - 14 * 86_400_000;
  const recentCommits = snap.commits.filter((c) => Date.parse(c.date) >= since).length;
  const authors = new Set(snap.commits.map((c) => c.author)).size;
  const tiles = [
    { label: "CI success", value: ci.counted ? `${Math.round((ci.ok / ci.counted) * 100)}%` : "Unknown", note: ciNote },
    { label: "Commits, 14 days", value: snap.commits.length ? String(recentCommits) : "Unknown", note: snap.commits.length ? `of the latest ${snap.commits.length} synced` : "No commits synced" },
    { label: "Last push", value: snap.pushedAt ? relative(snap.pushedAt) : "Unknown", note: snap.pushedAt ? formatDate(snap.pushedAt) : "GitHub didn't report it" },
    { label: "Contributors", value: snap.commits.length ? String(authors) : "Unknown", note: snap.commits.length ? "in the synced commits" : "No commits synced" },
    { label: "Open issues + PRs", value: String(snap.openIssues), note: "Reported by GitHub" },
    { label: "Agents & automations", value: String(agents.length), note: residentsLabel(agents.filter(isAiAgent).length, agents.filter(a => !isAiAgent(a)).length) },
  ];
  return (
    <>
      <section>
        <div className="section-head">
          <div className="section-title">At a glance</div>
          <span className="source">GitHub · synced {relative(snap.fetchedAt)}</span>
        </div>
        <div className="insight-grid">
          {tiles.map((t) => (
            <div key={t.label} className="insight">
              <div className="label">{t.label}</div>
              <div className="value">{t.value}</div>
              <div className="note">{t.note}</div>
            </div>
          ))}
        </div>
      </section>
      <section>
        <div className="section-title">Worth a look</div>
        {flags.length === 0 ? (
          <div className="muted small">Nothing flagged for this repository or its agents.</div>
        ) : (
          <ul className="list" style={{ padding: 0 }}>
            {flags.map((f) => (
              <li key={f.id}>
                <button className="list-row" onClick={() => f.target && select(f.target)}>
                  <i className={`sev ${f.severity}`} />
                  <span className="grow">
                    <div className="title">{f.title}</div>
                    <div className="meta">{f.detail}</div>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <IntelPanel repo={name} />
    </>
  );
}
