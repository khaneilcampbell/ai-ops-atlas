import { useMemo, useState } from "react";
import { useIntel } from "../../intelligence/app";
import { propose, reviewProposal, rollback, suggest } from "../../intelligence/improvement";
import { PROPOSAL_LABEL } from "../../intelligence/types";
import {
  evaluateMissions,
  improvementLoop,
  measureVersion,
  missionSuggestions,
  organizationalReview,
  REVIEW_CADENCES,
  reviewDue,
  reviewMarkdown,
  scored,
  selfAssessmentMemory,
  selfAssessmentOf,
  type Cadence,
  type OrgReview,
  type Verdict,
} from "../../intelligenceCore/learning";
import type { OperationalState } from "../../intelligenceCore/types";
import { formatDateTime } from "../../lib/timezone";
import type { MissionsState } from "../../missions/client";
import { markdownPdf, savePdf } from "../../reports/pdf";
import { useAtlas } from "../../state";
import { ATLAS, KHANEIL } from "../../tasks/types";

// Organizational learning in the Intelligence Core: how agents are doing, measured from Atlas records;
// what should change and why; whether a change that was applied actually helped; and a periodic review.
// Proposals and versions live in the existing agent-intelligence store. Atlas never applies a change.

const VERDICT_LABEL: Record<Verdict, string> = { supported: "Supported by evidence", worse: "Worse than before", "no-difference": "No clear difference", "not-enough": "Not enough runs yet" };
const CADENCE_KEY = "atlas:review-cadence";
const LAST_KEY = "atlas:review-last";

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private window: the review still works, it just isn't remembered */
  }
}

export function LearningConsole({ missions, state }: { missions: MissionsState; state: OperationalState }) {
  const { catalog } = useAtlas();
  const { store, file } = useIntel(catalog);
  const [note, setNote] = useState<string | null>(null);
  const [cadence, setCadenceState] = useState<Cadence>(() => (read(CADENCE_KEY) as Cadence) in REVIEW_CADENCES ? (read(CADENCE_KEY) as Cadence) : "weekly");
  const [lastAt, setLastAt] = useState<string | null>(() => read(LAST_KEY));
  const [review, setReview] = useState<OrgReview | null>(null);
  const list = useMemo(() => (missions.state === "ready" ? missions.value.missions : []), [missions]);
  const mev = useMemo(() => evaluateMissions(list, file.feedback), [list, file.feedback]);
  const all = useMemo(() => scored(file.evaluations, mev), [file.evaluations, mev]);
  const suggestions = useMemo(() => [...suggest(file.evaluations, file.feedback), ...missionSuggestions(mev)], [file.evaluations, file.feedback, mev]);
  const measurements = useMemo(() => file.versions.map((v) => measureVersion(v, all)), [file.versions, all]);
  const loop = improvementLoop({ device: file.evaluations, missions: mev, suggestions, proposals: file.proposals, measurements, feedback: file.feedback });
  const name = (id: string) => catalog.agents.find((a) => a.id === id)?.name ?? id;
  const waiting = file.proposals.filter((p) => p.state === "proposed");
  const assessments = useMemo(
    () =>
      list
        .filter((m) => m.mode !== "dry_run")
        .flatMap((m) => m.tasks.filter((t) => t.state === "completed").map((t) => ({ m, t, sa: selfAssessmentOf(t) })))
        .filter((x) => x.sa && !file.memory.some((r) => r.source.kind === "task" && r.source.ref === x.t.id))
        .slice(0, 4),
    [list, file.memory],
  );
  const agentsSummary = useMemo(() => organizationalReview({ now: Date.now(), periodDays: 30, missions: list, missionEvals: mev, device: file.evaluations, feedback: file.feedback, unverifiedMemory: 0, state: null }).agents.slice(0, 6), [list, mev, file.evaluations, file.feedback]);
  const due = reviewDue(lastAt, cadence, Date.now());

  const say = (r: { ok: boolean; error?: string }, ok: string) => setNote(r.ok ? ok : (r as { error: string }).error);
  const setCadence = (c: Cadence) => {
    setCadenceState(c);
    write(CADENCE_KEY, c);
  };
  const prepare = () => {
    const r = organizationalReview({ now: Date.now(), periodDays: REVIEW_CADENCES[cadence], missions: list, missionEvals: mev, device: file.evaluations, feedback: file.feedback, unverifiedMemory: file.memory.filter((m) => !m.retiredAt && m.verification === "unverified").length, state });
    setReview(r);
    setLastAt(r.at);
    write(LAST_KEY, r.at);
  };
  const savePdfReview = async () => {
    if (!review) return;
    try {
      const ok = await savePdf(`Atlas organizational review ${review.at.slice(0, 10)}.pdf`, markdownPdf(reviewMarkdown(review, name, formatDateTime(review.at)), "Atlas organizational review"));
      setNote(ok ? "Review saved as a PDF." : "Not saved.");
    } catch (e) {
      setNote(`Couldn't save the review: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <section className="icore-card wide icore-exec icore-learn" aria-label="Organizational Learning">
      <header>
        <h3>Organizational Learning</h3>
        <span className="icore-fresh f-cached">{missions.state === "ready" ? "Missions read" : "Device records only"}</span>
      </header>
      <ol className="icore-learn-loop" aria-label="Improvement loop">
        {loop.map((l) => (
          <li key={l.stage} className={l.count ? "has" : ""}>
            <b>{l.count}</b>
            <span>{l.stage[0].toUpperCase() + l.stage.slice(1)}</span>
            <small>{l.line}</small>
          </li>
        ))}
      </ol>

      <h4 className="icore-meet-sub">How agents are doing (30 days)</h4>
      {agentsSummary.length ? (
        <ul className="icore-learn-agents">
          {agentsSummary.map((a) => (
            <li key={a.key}>
              <b>{name(a.key)}</b>
              <span>
                {a.count} evaluated · score {a.avgScore === null ? "not measured" : Math.round(a.avgScore)} · {a.completionRate === null ? "completion not measured" : `${Math.round(a.completionRate * 100)}% finished`}
                {a.policyBreaches ? ` · ${a.policyBreaches} breach${a.policyBreaches === 1 ? "" : "es"}` : ""}
                {a.humanCount ? ` · your rating ${a.humanAvg}` : ""}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="icore-exec-meta">No finished work has been evaluated yet. Evaluations come from Task Center runs and live missions; dry runs are not scored.</p>
      )}

      <h4 className="icore-meet-sub">Recommended changes</h4>
      {suggestions.length || waiting.length ? (
        <ul className="icore-learn-list">
          {suggestions.slice(0, 4).map((s) => (
            <li key={`${s.agentId}:${s.title}`}>
              <b>
                {name(s.agentId)}: {s.title}
              </b>
              <span>{s.rationale}</span>
              <button type="button" className="ghost" onClick={() => say(propose(store, s, ATLAS), "Proposed. It waits for your review below.")}>
                Propose ({PROPOSAL_LABEL[s.kind]})
              </button>
            </li>
          ))}
          {waiting.slice(0, 4).map((p) => (
            <li key={p.id}>
              <b>
                Waiting: {name(p.agentId)}, {p.title}
              </b>
              <span>
                {p.rationale} · {p.evidenceIds.length} piece{p.evidenceIds.length === 1 ? "" : "s"} of evidence
              </span>
              <span className="icore-learn-btns">
                <button type="button" onClick={() => say(reviewProposal(store, p.id, KHANEIL, "approved"), "Approved. Make the change where it lives, then record it in the Task Center's intelligence panel.")}>
                  Approve
                </button>
                <button type="button" className="ghost" onClick={() => say(reviewProposal(store, p.id, KHANEIL, "rejected"), "Rejected.")}>
                  Reject
                </button>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="icore-exec-meta">Nothing crosses a threshold. Suggestions appear after repeated schema failures, missing sources, work sent back by review, retries or low ratings from you.</p>
      )}

      <h4 className="icore-meet-sub">Changes in force, measured</h4>
      {measurements.length ? (
        <ul className="icore-learn-list">
          {measurements.slice(-4).map((m) => (
            <li key={m.version.id} className={`v-${m.verdict}`}>
              <b>
                {name(m.version.agentId)} v{m.version.version} ({PROPOSAL_LABEL[m.version.kind]}){m.version.rolledBackAt ? " · rolled back" : ""}
              </b>
              <span>
                {VERDICT_LABEL[m.verdict]}. {m.why} Applied in {m.version.appliedIn}.
              </span>
              {!m.version.rolledBackAt && (
                <button type="button" className="ghost" onClick={() => say(rollback(store, m.version.id, KHANEIL), "Marked rolled back. Revert it where it was applied.")}>
                  Roll back
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="icore-exec-meta">No change has been applied yet. Each applied change is a numbered version, measured against the runs before it and kept only when the evidence supports it.</p>
      )}

      <h4 className="icore-meet-sub">Agents' self-assessments</h4>
      {assessments.length ? (
        <ul className="icore-learn-list">
          {assessments.map(({ m, t, sa }) => (
            <li key={t.id}>
              <b>
                {t.agentName}: {t.title} ({m.code})
              </b>
              <span className="selectable">{[...sa!.lessons, ...sa!.improvements].slice(0, 2).join(" · ") || sa!.worked[0] || sa!.challenges[0]}</span>
              <button
                type="button"
                className="ghost"
                onClick={() => {
                  const agent = catalog.agents.find((a) => a.id === t.agentId);
                  if (!agent) return setNote("This agent isn't in the catalog any more.");
                  const r = selfAssessmentMemory(sa!, t, m.code, agent.projectId);
                  if (!r.ok) return setNote(r.error);
                  say(store.write(r.input, { kind: "agent", id: agent.id, name: agent.name }), "Kept as an unverified observation. Verify it in the agent's memory to make it a lesson.");
                }}
              >
                Keep as observation
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="icore-exec-meta">No self-assessment handed in yet. Agents write them as "Lesson:", "Worked:", "Challenge:" or "Improvement:" lines in their findings; each is kept unverified until you verify it.</p>
      )}

      <h4 className="icore-meet-sub">Organizational review</h4>
      <div className="icore-learn-review">
        <label className="icore-meet-pick">
          <span>Every</span>
          <select value={cadence} onChange={(e) => setCadence(e.target.value as Cadence)} aria-label="Review cadence">
            {Object.keys(REVIEW_CADENCES).map((c) => (
              <option key={c} value={c}>
                {c === "weekly" ? "week" : c === "fortnightly" ? "two weeks" : "month"}
              </option>
            ))}
          </select>
        </label>
        <span className="icore-exec-meta">{lastAt ? `Last prepared ${formatDateTime(lastAt)}${due ? " · due now" : ""}` : "Never prepared · due now"}</span>
        <button type="button" onClick={prepare}>
          Prepare review
        </button>
        {review && (
          <button type="button" className="ghost" onClick={savePdfReview}>
            Save as PDF
          </button>
        )}
      </div>
      {review && (
        <dl className="icore-meet-facts" aria-label="Organizational review">
          <dt>Agents</dt>
          <dd>{review.agents.length ? `${review.agents.length} evaluated; lowest average score ${Math.round(review.agents.filter((a) => a.avgScore !== null).sort((a, b) => a.avgScore! - b.avgScore!)[0]?.avgScore ?? NaN) || "not measured"}` : "Nothing evaluated in this period"}</dd>
          <dt>Workflows</dt>
          <dd>{review.workflows ? `${review.workflows.published} published, ${review.workflows.failures24h} failed runs in 24 h` : "n8n not read here"}{review.reliability[0]?.failed ? ` · least reliable: ${review.reliability[0].label}` : ""}</dd>
          <dt>Bottlenecks</dt>
          <dd>{review.bottlenecks.join("; ") || "None found"}</dd>
          <dt>Costs</dt>
          <dd>
            Missions ${review.costs.missionsUsd.toFixed(2)} · Task Center ${review.costs.tasksUsd.toFixed(2)}
          </dd>
          <dt>Knowledge gaps</dt>
          <dd>{review.knowledgeGaps.join("; ") || "None found"}</dd>
          <dt>Opportunities</dt>
          <dd>{review.opportunities.join("; ") || "No opportunity report filed in this period"}</dd>
          <dt>Improvements</dt>
          <dd>{review.recommendations.length ? review.recommendations.map((s) => `${name(s.agentId)}: ${s.title}`).join("; ") : "Nothing crosses a threshold"}</dd>
        </dl>
      )}
      {note && (
        <p className="icore-exec-meta" role="status">
          {note}
        </p>
      )}
    </section>
  );
}
