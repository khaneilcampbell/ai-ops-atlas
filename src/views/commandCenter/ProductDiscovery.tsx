import { useEffect, useMemo, useState } from "react";
import { AgentAvatar, useAgentIdentity } from "../../components/AgentIdentity";
import { Icon } from "../../components/Icon";
import { useIntel } from "../../intel/state";
import { fetchOutputs, fetchTextPreview, fileUrl, libraryAvailability, openOnMac } from "../../library/client";
import { safeFilename, type OutputSummary } from "../../library/model";
import { isTauri } from "../../lib/env";
import { relative } from "../../lib/time";
import { useN8nRuns } from "../../n8n/runs";
import { agentStatuses, IDENTITY_STATUS_LABEL } from "../../registry/agentStatus";
import { buildRegistry } from "../../registry/registry";
import { useAtlas } from "../../state";
import { decideApproval, requestApproval } from "../../tasks/lifecycle";
import { taskService, useTasks } from "../../tasks/store";
import { KHANEIL } from "../../tasks/types";
import {
  DISCOVERY,
  DISCOVERY_DELIVERABLES,
  DISCOVERY_STATUS_LABEL,
  DISCOVERY_STEPS,
  discoveryFiles,
  discoveryStatus,
  discoveryStepStates,
  GATED_ACTIONS,
  parseDiscoveryRun,
  REVIEW_LABEL,
  reviewState,
  reviewTaskFor,
  reviewTaskInput,
  STEP_VIEW_LABEL,
  type DiscoveryRun,
  type DiscoveryStatus,
  type DiscoveryStepId,
} from "../../commandCenter/discovery";
import { DELIVERABLE_STATE_LABEL, type LibraryLoad } from "../../commandCenter/mission";

// The Benjaire Product Discovery mission: one agent, seven connected steps with named handoffs,
// the selected step's details, execution status, deliverables, the source log and Khaneil's
// approval checkpoint. Everything is read from n8n, the Output Library and the Task Center; with
// no run every step says so and the review stays locked.

const TONE: Record<DiscoveryStatus, string> = { loading: "muted", "not-built": "warn", "not-connected": "muted", missing: "warn", draft: "warn", running: "live", awaiting: "live", approved: "good", rejected: "bad", failed: "bad" };

interface SourceRow {
  id: string;
  title: string;
  url: string;
  retrievedAt: string | null;
  publishedAt: string | null;
}

const RUN_KEY = DISCOVERY_DELIVERABLES.find((d) => d.id === "run")!.outputKey;
const SOURCES_KEY = DISCOVERY_DELIVERABLES.find((d) => d.id === "sources")!.outputKey;

/** The run record, source log and deliverables, from the Output Library. */
function useDiscoveryLibrary(): { lib: LibraryLoad; run: DiscoveryRun | null; sources: SourceRow[] } {
  const [lib, setLib] = useState<LibraryLoad>({ kind: "loading" });
  const [run, setRun] = useState<DiscoveryRun | null>(null);
  const [sources, setSources] = useState<SourceRow[]>([]);
  useEffect(() => {
    const can = libraryAvailability();
    if (!can.ok) {
      setLib({ kind: "unavailable", message: can.message });
      return;
    }
    const ctl = new AbortController();
    const text = async (o: OutputSummary | undefined) => (o && o.latest.storage === "saved" ? (await fetchTextPreview(o.id, o.latest.version, ctl.signal)).text : null);
    (async () => {
      try {
        const page = await fetchOutputs({ q: DISCOVERY.id, agent: DISCOVERY.agent.agentId }, ctl.signal);
        setLib({ kind: "ok", outputs: page.outputs, storageConnected: page.storageConnected });
        const r = await text(page.outputs.find((o) => o.outputKey === RUN_KEY));
        if (r) setRun(parseDiscoveryRun(r));
        const s = await text(page.outputs.find((o) => o.outputKey === SOURCES_KEY));
        if (s) {
          try {
            const list = (JSON.parse(s) as { sources?: SourceRow[] }).sources;
            setSources(Array.isArray(list) ? list.filter((x) => typeof x.url === "string" && /^https:\/\//.test(x.url)) : []);
          } catch {
            setSources([]);
          }
        }
      } catch (e) {
        if (!ctl.signal.aborted) setLib({ kind: "error", message: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => ctl.abort();
  }, []);
  return { lib, run, sources };
}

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

export function ProductDiscoveryMission() {
  const { catalog, repos, setView } = useAtlas();
  const { telemetry: intel } = useIntel();
  const n8n = useN8nRuns();
  const tasks = useTasks();
  const { lib, run, sources } = useDiscoveryLibrary();
  const [selected, setSelected] = useState<DiscoveryStepId>("start");
  const [error, setError] = useState<string | null>(null);
  const who = useAgentIdentity(DISCOVERY.agent.agentId);
  const statuses = useMemo(() => agentStatuses(catalog.agents, new Map(buildRegistry(catalog, repos, intel).map((e) => [e.profile.id, e.telemetry]))), [catalog, repos, intel]);
  const agentStatus = statuses.get(DISCOVERY.agent.agentId)?.status ?? "unknown";

  const files = discoveryFiles(lib);
  const brief = files.find((f) => f.id === "brief")!;
  const task = reviewTaskFor(run, tasks);
  const review = reviewState(run, brief.state === "awaiting" || brief.state === "ready", task);
  const { status } = discoveryStatus(n8n, DISCOVERY.n8nWorkflowId, run, review);
  const steps = discoveryStepStates(run, review);
  const sel = DISCOVERY_STEPS.find((s) => s.id === selected)!;
  const finished = DISCOVERY_STEPS.filter((s) => steps[s.id].state === "done" || steps[s.id].state === "partial").length;
  const progress = Math.round((finished / DISCOVERY_STEPS.length) * 100);
  const building = catalog.agents.find((a) => a.id === DISCOVERY.agent.agentId)?.projectId;

  const act = (fn: () => { ok: boolean; error?: string }) => {
    const r = fn();
    setError(r.ok ? null : (r.error ?? "That didn't work."));
  };
  const sendForReview = () =>
    act(() => {
      if (!run) return { ok: false, error: "No run yet." };
      const s = taskService();
      const made = s.create(reviewTaskInput(run, building), KHANEIL);
      if (!made.ok) return made;
      return s.apply(made.task.id, (t, _all, at) => requestApproval(t, KHANEIL, at));
    });
  const decide = (decision: "granted" | "rejected") => act(() => (task ? taskService().apply(task.id, (t, _all, at) => decideApproval(t, decision, KHANEIL, at)) : { ok: false, error: "Send the brief for review first." }));

  return (
    <div className="cc-grid pd">
      <section className="cc-card cc-mission" aria-label="Mission">
        <div className="cc-card-title">
          <span className="cc-eyebrow">Mission</span>
          <span className={`cc-pill ${TONE[status]}`}>{DISCOVERY_STATUS_LABEL[status]}</span>
        </div>
        <h2>{DISCOVERY.name}</h2>
        <p className="cc-goal">{DISCOVERY.goal}</p>
        <p className="cc-meta">
          Site: {DISCOVERY.site} · {DISCOVERY.trigger} ·{" "}
          {status === "not-built" ? "The n8n workflow is a prepared draft, not imported yet. " : ""}
          {run ? `Last run ${run.runId}, ${relative(run.finishedAt ?? run.startedAt)}.` : "No run yet."}
        </p>
      </section>

      <section className="cc-card cc-team" aria-label="Agent">
        <div className="cc-card-title">
          <span className="cc-eyebrow">Agent</span>
          <span className="cc-count">1 agent</span>
        </div>
        <ul className="pd-agent">
          <li className="cc-member">
            <AgentAvatar identity={who} size={52} status={agentStatus} />
            <div className="cc-member-text">
              <b>{DISCOVERY.agent.role}</b>
              <span className="selectable">{who.name}</span>
              <small>
                <i className={`cc-dot st-${agentStatus}`} aria-hidden /> {IDENTITY_STATUS_LABEL[agentStatus]}
              </small>
            </div>
          </li>
        </ul>
        <p className="cc-note pd-agent-note">Reads the public site only. Calls no model, spends nothing and contacts no one.</p>
      </section>

      <section className="cc-card cc-flow" aria-label="Workflow">
        <div className="cc-card-title">
          <span className="cc-eyebrow">
            <Icon name="flow" size={14} /> n8n · Benjaire Product Discovery
          </span>
          <span className="cc-count">Select a step for details</span>
        </div>
        <ol className="cc-steps pd-steps">
          {DISCOVERY_STEPS.map((s, i) => {
            const st = steps[s.id];
            return (
              <li key={s.id} className={`cc-step pd-step st-${st.state}${s.id === selected ? " selected" : ""}${s.id === "review" ? " pd-checkpoint" : ""}`}>
                <button type="button" onClick={() => setSelected(s.id)} aria-pressed={s.id === selected}>
                  <span className="cc-step-n">{i + 1}</span>
                  <b>{s.label}</b>
                  <span className="cc-step-state">{STEP_VIEW_LABEL[st.state]}</span>
                  <small className="pd-handoff">
                    <span aria-hidden>→</span> {s.output}
                  </small>
                </button>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="cc-card pd-detail" aria-label="Selected step">
        <div className="cc-card-title">
          <span className="cc-eyebrow">Step {DISCOVERY_STEPS.indexOf(sel) + 1} · {sel.label}</span>
          <span className="cc-count">{STEP_VIEW_LABEL[steps[sel.id].state]}</span>
        </div>
        <p className="cc-goal">{sel.does}</p>
        <dl className="pd-facts">
          <div>
            <dt>Hands off</dt>
            <dd>{sel.output}</dd>
          </div>
          <div>
            <dt>Limits</dt>
            <dd>{sel.guard}</dd>
          </div>
          <div>
            <dt>This run</dt>
            <dd className="selectable">{steps[sel.id].detail}</dd>
          </div>
        </dl>
      </section>

      <section className="cc-card cc-status" aria-label="Execution status">
        <div className="cc-card-title">
          <span className="cc-eyebrow">Execution status</span>
          <span className="cc-count">{run ? `Run ${run.runId}` : "No run yet"}</span>
        </div>
        <ul className="cc-checks">
          {[
            ["Pages inventoried", run?.counts ? `${run.counts.pages} of ${run.counts.planned} read, ${run.counts.skipped} skipped` : "No run yet", steps.inventory.state === "done" || steps.inventory.state === "partial"],
            ["Offers mapped", run?.counts ? `${run.counts.offers} ${run.counts.offers === 1 ? "offer" : "offers"}, ${run.counts.doNotDuplicate} features not to duplicate` : "No run yet", steps.positioning.state === "done" || steps.positioning.state === "partial"],
            ["Ideas scored", run?.counts ? `${run.counts.scored} scored, ${run.counts.dropped} dropped as duplicates or conflicts` : "No run yet", steps.score.state === "done"],
            ["Brief drafted", run?.recommendation?.name ? `${run.recommendation.name}, ${run.recommendation.confidence} confidence` : "No brief yet", steps.brief.state === "done"],
            ["Owner decision", REVIEW_LABEL[review], review === "approved" || review === "rejected"],
          ].map(([label, detail, done]) => (
            <li key={label as string} className={done ? "done" : ""}>
              <i aria-hidden>{done ? <Icon name="check" size={12} /> : null}</i>
              <span>
                {label as string}
                <small className="selectable">{detail as string}</small>
              </span>
            </li>
          ))}
        </ul>
        <div className="cc-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-label="Mission progress">
          <span style={{ width: `${progress}%` }} />
        </div>
        <p className="cc-progress-label">
          {progress}% of steps finished{run?.counts && run.counts.research === 0 ? " · No research source: market conclusions are hypotheses" : ""}
        </p>
      </section>

      <section className="cc-card cc-outputs" aria-label="Deliverables">
        <div className="cc-card-title">
          <span className="cc-eyebrow">Deliverables</span>
          <span className="cc-count">Output Library</span>
        </div>
        {lib.kind === "error" || lib.kind === "unavailable" ? <p className="cc-note">{lib.message}</p> : null}
        <ul className="cc-files">
          {files.map((f) => (
            <li key={f.id} className={`st-${f.state}`}>
              <Icon name={f.id === "brief" ? "tasks" : "download"} size={16} />
              <span>
                {f.output && f.state !== "failed" && f.state !== "saving" ? <FileLink output={f.output} title={f.title} /> : f.title}
                <small>
                  {f.kind} · <em>{DELIVERABLE_STATE_LABEL[f.state]}</em>
                </small>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="cc-card pd-sources" aria-label="Source log">
        <div className="cc-card-title">
          <span className="cc-eyebrow">Source log</span>
          <span className="cc-count">{sources.length ? `${sources.length} sources` : ""}</span>
        </div>
        {sources.length ? (
          <ul>
            {sources.map((s) => (
              <li key={s.id}>
                <b>{s.id}</b>
                <a href={s.url} target="_blank" rel="noreferrer noopener">
                  {s.title}
                </a>
                <small>{s.retrievedAt ? `Read ${relative(s.retrievedAt)}` : s.publishedAt ? `Published ${s.publishedAt}` : ""}</small>
              </li>
            ))}
          </ul>
        ) : (
          <p className="cc-note">No sources yet. Each page read and each research source is listed here with its link and date.</p>
        )}
      </section>

      <section className={`cc-card pd-review st-${review}`} aria-label="Owner approval">
        <div className="cc-card-title">
          <span className="cc-eyebrow">
            <Icon name="lock" size={14} /> Owner approval checkpoint
          </span>
          <span className="cc-count">{REVIEW_LABEL[review]}</span>
        </div>
        <p className="cc-note">Needs Khaneil's approval before any of these:</p>
        <ul className="pd-gated">
          {GATED_ACTIONS.map((a) => (
            <li key={a} className={review === "approved" ? "open" : ""}>
              <Icon name={review === "approved" ? "check" : "lock"} size={12} /> {a}
            </li>
          ))}
        </ul>
        {review === "not-sent" && (
          <div className="pd-actions">
            <button type="button" className="btn primary" onClick={sendForReview}>
              Send brief for review
            </button>
          </div>
        )}
        {review === "awaiting" && (
          <div className="pd-actions">
            <button type="button" className="btn primary" onClick={() => decide("granted")}>
              Approve brief
            </button>
            <button type="button" className="btn" onClick={() => decide("rejected")}>
              Reject
            </button>
          </div>
        )}
        {task && (
          <button type="button" className="cc-link" onClick={() => setView("tasks")}>
            Decision history in the Task Center
          </button>
        )}
        {error && <p className="cc-note pd-error">{error}</p>}
      </section>
    </div>
  );
}
