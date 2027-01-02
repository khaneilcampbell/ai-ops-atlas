import { useMemo } from "react";
import { FixWithClaude } from "../../components/FixWithClaude";
import {
  checkConsistency,
  consistencySummary,
  viewLabel,
  type Finding,
} from "../../consistency/monitor";
import { useLastChange } from "../../entities/changes";
import { staticEntities } from "../../entities/static";
import type { IntelGraph } from "../../intelGraph";
import { FIX_QUEUE_REPO } from "../../lib/fixWithClaude";
import { relative } from "../../lib/time";
import { formatTime } from "../../lib/timezone";
import { POLL_MS, useLiveStatus } from "../../live/feed";
import { useN8nRuns } from "../../n8n/runs";
import { useAtlas } from "../../state";

const SYNC: Record<string, { label: string; dot: string }> = {
  live: { label: "Live", dot: "connected" },
  connecting: { label: "Connecting", dot: "loading" },
  error: { label: "Feed error", dot: "error" },
  off: { label: "Feed off here", dot: "not-connected" },
};

/**
 * AGDC-001 "Is Atlas in step?" (Journey layout, option A picked 2026-12-09): three plain answers,
 * then numbered things out of step with the views each one affects and one button. "Read again"
 * only re-reads; record changes go through Fix with Claude (a draft pull request Khaneil merges);
 * permission findings are described, never fixed from here. Checks run when the graph rebuilds or a
 * change notice arrives; there's no loop of its own and no model call.
 */
export function ConsistencyBlock({
  graph,
  refresh,
}: {
  graph: IntelGraph;
  refresh: () => void;
}) {
  const { catalog } = useAtlas();
  const n8n = useN8nRuns();
  const live = useLiveStatus();
  const last = useLastChange();
  const entities = useMemo(() => staticEntities(catalog), [catalog]);
  const findings = useMemo(
    () =>
      checkConsistency({
        catalog,
        n8n: n8n.value,
        sources: graph.sources,
        entities,
        lastChange: last,
        now: Date.parse(graph.builtAt),
      }),
    [catalog, n8n.value, graph, entities, last],
  );
  const sum = consistencySummary(findings, graph.sources);
  const records = findings.filter((f) => f.fix);
  const sync = SYNC[live.state] ?? SYNC.off;

  return (
    <div className="ix-sync" aria-label="Is Atlas in step?">
      <div className="eyebrow">Is Atlas in step?</div>
      <div className="ix-answers">
        <div className="card ix-answer">
          <div className="eyebrow">Sync</div>
          <div className="num">
            <i className={`ix-dot s-${sync.dot}`} /> {sync.label}
          </div>
          <div className="sub">
            {last
              ? `Last change notice ${relative(new Date(last.at).toISOString())}`
              : "No change notice yet"}
            {live.state === "live"
              ? ` · feed reading every ${POLL_MS / 1000} s`
              : live.state === "off"
                ? " · views re-read on their own timers"
                : live.message
                  ? ` · ${live.message}`
                  : ""}
          </div>
        </div>
        <div className={`card ix-answer${sum.needsYou ? " attention" : ""}`}>
          <div className="eyebrow">Out of step</div>
          <div className="num">
            {sum.outOfStep
              ? `${sum.outOfStep} ${sum.outOfStep === 1 ? "thing" : "things"}`
              : "Nothing"}
          </div>
          <div className="sub">
            {sum.outOfStep
              ? `${sum.needsYou} need${sum.needsYou === 1 ? "s" : ""} you · ${sum.readAgain} fixed by reading again`
              : sum.unchecked.length ? "Nothing found in the sources that answered." : "Every source agrees."}
          </div>
        </div>
        <div className="card ix-answer">
          <div className="eyebrow">Last full check</div>
          <div className="num">
            {formatTime(graph.builtAt, { hour: "numeric", minute: "2-digit" })}
          </div>
          <div className="sub">
            {sum.unchecked.length
              ? `Not checked: ${sum.unchecked.join(", ")}`
              : "Every source answered."}
          </div>
        </div>
      </div>

      {findings.length > 0 && (
        <ol className="ix-sync-steps">
          {findings.map((f) => (
            <li key={f.id}>
              <div className="ix-sync-step">
                <div className="grow">
                  <b>{f.title}</b>
                  <p className="muted">
                    {f.detail}
                    {f.record ? ` · ${f.record}` : ""}
                  </p>
                  <div className="ix-gap-items">
                    {f.views.map((v) => (
                      <span key={v} className="ix-chip">
                        {viewLabel(v)}
                      </span>
                    ))}
                  </div>
                </div>
                <FindingAction f={f} refresh={refresh} />
              </div>
            </li>
          ))}
        </ol>
      )}
      {records.length > 0 && (
        <details className="ix-sync-fixes">
          <summary>Fixes that change a record · {records.length}</summary>
          <ul>
            {records.map((f) => (
              <li key={f.id}>{f.fix}</li>
            ))}
          </ul>
          <p className="muted">
            Fix with Claude hands the fix to Claude Code after you confirm. The fix
            arrives as a draft pull request, and nothing changes until you merge it.
          </p>
        </details>
      )}
    </div>
  );
}

function FindingAction({ f, refresh }: { f: Finding; refresh: () => void }) {
  if (f.action === "read-again")
    return (
      <button type="button" className="btn small" onClick={refresh}>
        Read again
      </button>
    );
  if (f.action === "describe")
    return (
      <span className="muted ix-sync-note">Review in capabilities.ts</span>
    );
  return (
    <FixWithClaude
      request={{
        kind: "Out of step (AGDC-001)",
        title: f.title,
        detail: `${f.detail}${f.record ? ` Record: ${f.record}.` : ""} Fix: ${f.fix ?? ""} Views affected: ${f.views.map(viewLabel).join(", ")}.`,
        repo: FIX_QUEUE_REPO,
      }}
    />
  );
}
