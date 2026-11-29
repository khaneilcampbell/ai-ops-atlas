import { useEffect, useState } from "react";
import "../styles/command-center.css";
import "../styles/career-studio.css";
import { ExternalLink } from "../components/bits";
import { Icon } from "../components/Icon";
import { fetchOutputs, fetchTextPreview, fileUrl, libraryAvailability, openLibrary, openOnMac } from "../library/client";
import { safeFilename, type OutputSummary } from "../library/model";
import { isTauri } from "../lib/env";
import { relative } from "../lib/time";
import { useN8nRuns } from "../n8n/runs";
import { useAtlas } from "../state";
import {
  deliverables,
  DELIVERABLE_STATE_LABEL,
  parseCareerRun,
  RUN_OUTPUT_KEY,
  RUN_STATUS_LABEL,
  STAGE_STATE_LABEL,
  stageStates,
  STAGES,
  STUDIO,
  studioStatus,
  WORKFLOW_STATE_LABEL,
  type CareerRun,
  type LibraryLoad,
  type RunStatus,
} from "../career/studio";

// Career Studio: the Career Opportunity Research & Resume Studio workflow, its stages, the ranked
// shortlist and the files it saved. Read only: every state comes from n8n and the Output Library.

const TONE: Record<RunStatus, string> = { "waiting-profile": "muted", searching: "live", reviewing: "live", "shortlist-ready": "good", "waiting-selection": "warn", "drafts-ready": "good", "needs-review": "warn", "source-unavailable": "bad" };
const JOB_STATUS = { open: "Open", closed: "Closed", unverified: "Status unverified" } as const;
const NL = "Not listed";

function useStudioLibrary(): { lib: LibraryLoad; run: CareerRun | null } {
  const [lib, setLib] = useState<LibraryLoad>({ kind: "loading" });
  const [run, setRun] = useState<CareerRun | null>(null);
  useEffect(() => {
    const can = libraryAvailability();
    if (!can.ok) {
      setLib({ kind: "unavailable", message: can.message });
      return;
    }
    const ctl = new AbortController();
    (async () => {
      try {
        const page = await fetchOutputs({ agent: STUDIO.owner }, ctl.signal);
        setLib({ kind: "ok", outputs: page.outputs, storageConnected: page.storageConnected });
        const rec = page.outputs.find((o) => o.outputKey === RUN_OUTPUT_KEY);
        if (rec && rec.latest.storage === "saved") {
          const { text } = await fetchTextPreview(rec.id, rec.latest.version, ctl.signal);
          setRun(parseCareerRun(text));
        }
      } catch (e) {
        if (!ctl.signal.aborted) setLib({ kind: "error", message: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => ctl.abort();
  }, []);
  return { lib, run };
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

export function CareerStudioView() {
  const { setView } = useAtlas();
  const n8n = useN8nRuns();
  const { lib, run } = useStudioLibrary();
  const s = studioStatus(n8n, lib, run);
  const running = s.status === "searching";
  const stages = stageStates(run, running);
  const files = deliverables(lib, run);
  const lastRun = s.runs?.runs.find((r) => r.stoppedAt) ?? null;

  return (
    <div className="cc cs">
      <header className="cc-head">
        <h1>Career Studio</h1>
        <p>Opportunity research · Ranked shortlist · Resume reference</p>
      </header>

      <div className="cs-grid">
        <section className="cc-card cs-run" aria-label="Run status">
          <div className="cc-card-title">
            <span className="cc-eyebrow">Run status</span>
            {s.status ? <span className={`cc-pill ${TONE[s.status]}`}>{RUN_STATUS_LABEL[s.status]}</span> : <span className="cc-pill muted">Checking</span>}
          </div>
          <h2>{STUDIO.name}</h2>
          <p className="cc-goal">{STUDIO.goal}</p>
          {s.detail ? <p className="cc-meta selectable">{s.detail}</p> : null}
          <p className="cc-meta">
            {WORKFLOW_STATE_LABEL[s.workflow]}
            {s.workflow === "draft" ? ", waiting for Khaneil to publish it" : ""}. {lastRun ? `Last n8n run ${relative(lastRun.stoppedAt!)} (${lastRun.status}).` : ""}
            {run ? ` Run ${run.runId}, saved ${relative(run.finishedAt)}.` : ""}
          </p>
          {run ? (
            <ul className="cs-counts">
              <li><b>{run.counts.checked}</b> links checked</li>
              <li><b>{run.counts.open}</b> open</li>
              <li><b>{run.counts.closed}</b> closed</li>
              <li><b>{run.counts.unverified}</b> status unverified</li>
              <li><b>{run.counts.duplicates}</b> duplicates</li>
              <li><b>{run.counts.shortlisted}</b> shortlisted</li>
            </ul>
          ) : null}
          <div className="cc-flow-foot">
            <ExternalLink href={STUDIO.n8nUrl} className="cc-link">
              Open in n8n <Icon name="external" size={12} />
            </ExternalLink>
            <span>{STUDIO.trigger}. It never applies, messages recruiters or changes your profile.</span>
          </div>
        </section>

        <section className="cc-card cs-stages" aria-label="Stages">
          <div className="cc-card-title">
            <span className="cc-eyebrow">
              <Icon name="flow" size={14} /> n8n · Career Studio stages
            </span>
          </div>
          <ol className="cs-stage-list">
            {STAGES.map((st, i) => {
              const v = stages[st.id];
              return (
                <li key={st.id} className={`st-${v.state}`}>
                  <span className="cc-step-n">{i + 1}</span>
                  <b>{st.label}</b>
                  <span className="cc-step-state">{STAGE_STATE_LABEL[v.state]}</span>
                  {v.state !== "no-run" && v.state !== "running" ? <small className="selectable">{v.detail}</small> : null}
                </li>
              );
            })}
          </ol>
        </section>
      </div>

      <section className="cc-card cs-shortlist" aria-label="Shortlist">
        <div className="cc-card-title">
          <span className="cc-eyebrow">Shortlist</span>
          <span className="cc-count">{run ? `${run.shortlist.length} of up to 10` : "No run yet"}</span>
        </div>
        {run && run.shortlist.length ? (
          <ol className="cs-jobs">
            {run.shortlist.map((j) => (
              <li key={j.jobId} className={`st-${j.status}`}>
                <span className="cs-rank">{j.rank}</span>
                <span className="cs-score" title="Match score out of 100">{j.score}</span>
                <div className="cs-job">
                  <ExternalLink href={j.sourceUrl} className="cs-job-title">
                    {j.title ?? NL}
                  </ExternalLink>
                  <span className="selectable">
                    {j.company ?? NL} · {j.location ?? NL} · {j.workMode ? j.workMode[0].toUpperCase() + j.workMode.slice(1) : NL}
                  </span>
                  <small className="selectable">
                    {j.salary ?? `Salary ${NL.toLowerCase()}`} · Posted {j.datePosted ?? NL.toLowerCase()} · {JOB_STATUS[j.status]}, checked {j.checkedAt.slice(0, 10)}
                    {j.requisitionId ? ` · Req ${j.requisitionId}` : ""}
                  </small>
                  <p className="selectable">{j.why}</p>
                  {j.gaps.length ? <p className="cs-gaps selectable">Gaps: {j.gaps.join("; ")}</p> : null}
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="cc-note">{run ? "No listing qualified this run. The spreadsheet's Not shortlisted sheet says why for each link." : "The ranked shortlist appears here after the first run."}</p>
        )}
        <p className="cc-note">
          Choosing a job and the tailored resume and cover letter drafts come in the next update. Until then, pick a role from the spreadsheet; nothing is sent or submitted for you.
        </p>
      </section>

      <div className="cs-grid cs-bottom">
        <section className="cc-card cc-outputs" aria-label="Files">
          <div className="cc-card-title">
            <span className="cc-eyebrow">Files</span>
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
                  {f.output && f.state !== "failed" && f.state !== "saving" ? <FileLink output={f.output} title={f.title} /> : f.title}
                  <small>
                    {f.kind} · <em>{DELIVERABLE_STATE_LABEL[f.state]}</em>
                    {f.stale ? " · from an earlier run" : ""}
                  </small>
                </span>
              </li>
            ))}
          </ul>
          <p className="cc-note">Earlier runs stay in the Library as older versions. Removing files from the Library is not built yet.</p>
        </section>

        <section className="cc-card cs-review" aria-label="Needs your review">
          <div className="cc-card-title">
            <span className="cc-eyebrow">Needs your review</span>
            <span className="cc-count">{run ? run.review.length + run.counts.placeholders : 0}</span>
          </div>
          {run && (run.review.length || run.warnings.length || run.counts.placeholders) ? (
            <ul className="cs-review-list">
              {run.counts.placeholders ? <li>The resume reference has {run.counts.placeholders} "Review required" placeholders to fill in yourself.</li> : null}
              {run.review.map((r, i) => (
                <li key={`r${i}`} className="selectable">{r.detail}</li>
              ))}
              {run.warnings.map((w, i) => (
                <li key={`w${i}`} className="selectable muted">{w}</li>
              ))}
            </ul>
          ) : (
            <p className="cc-note">{run ? "Nothing to review." : "Conflicts between your sources and missing details show here after a run."}</p>
          )}
        </section>
      </div>
    </div>
  );
}
