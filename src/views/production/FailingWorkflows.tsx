import { useMemo } from "react";
import { ExternalLink } from "../../components/bits";
import { RerunButton } from "../../components/RerunButton";
import { FixWithClaude } from "../../components/FixWithClaude";
import { workspaceMetrics } from "../../lib/metrics";
import { relative } from "../../lib/time";
import { formatDateTime } from "../../lib/timezone";
import { useAtlas } from "../../state";

const WINDOW = 14;

/** Workflows whose latest default-branch run failed, with Re-run and Fix with Claude. Moved from Mission Control (2026-12-22). */
export function FailingWorkflows() {
  const { catalog, repos, uncataloged, select } = useAtlas();
  const m = useMemo(() => workspaceMetrics(catalog, repos, uncataloged, Date.now(), WINDOW), [catalog, repos, uncataloged]);
  return (
    <div className="mc-failing">
      <section className="card">
        <div className="card-head">
          <h2 className="grow">Workflows failing now</h2>
          <span className="muted small" title="A workflow is failing now when its most recent run on the default branch failed. Failed runs that were later fixed are counted only in the runs chart.">
            {m.failing.length} · latest run failed
          </span>
        </div>
        {m.failing.length === 0 ? (
          <div className="empty">{m.synced ? "No workflow's latest run has failed." : "Refresh to load workflow runs from GitHub."}</div>
        ) : (
          <ul className="list">
            {m.failing.map((f) => (
              <li key={f.run.url}>
                <div className="list-row">
                  <span className="sev high" aria-hidden />
                  <span className="grow">
                    <div className="title">
                      <ExternalLink href={f.run.url}>{f.run.name}</ExternalLink>
                    </div>
                    <div className="meta">
                      <button className="text-btn inline" onClick={() => select({ kind: "repo", id: f.repo })}>
                        {f.project ?? f.repo}
                      </button>{" "}
                      · {f.run.event} on {f.run.branch}
                    </div>
                  </span>
                  <span className="muted small nowrap" title={formatDateTime(f.run.createdAt)}>
                    {relative(f.run.createdAt)}
                  </span>
                  <RerunButton repo={f.repo} run={f.run} />
                  <FixWithClaude
                    request={{
                      kind: "Failing workflow",
                      title: `${f.run.name} is failing`,
                      detail: `Latest ${f.run.event} run on ${f.run.branch} ended ${f.run.conclusion ?? f.run.status} (${formatDateTime(f.run.createdAt)}).`,
                      repo: f.repo,
                      branch: f.run.branch,
                      workflow: f.run.name,
                      runUrl: f.run.url,
                      links: [{ label: "Failed run", url: f.run.url }],
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
