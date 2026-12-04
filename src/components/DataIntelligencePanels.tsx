import { useMemo, useState, type ReactNode } from "react";
import { useOwnerData, type OwnerDataState } from "../data/client";
import type { DepartmentKnowledgeAnswer } from "../data/knowledge";
import {
  suggestionsOf,
  type MemoryOutcome,
  type Suggestion,
} from "../data/learning";
import {
  metricLimits,
  percent,
  seconds,
  type AgentMetricsAnswer,
} from "../data/metrics";
import { relative } from "../lib/time";
import { department } from "../missions/departments";
import { useAtlas } from "../state";

// The Data Intelligence Center's panels in its building (modules/catalog.ts capabilities metrics,
// learning, knowledge): agent metrics, the learning loop and knowledge shared between departments,
// each read from the Atlas database on open. Data health sits in the Task Center's Atlas database card.
// Read-only: verifying, reviewing or sharing memory stays with the existing review actions.

function Shell({
  label,
  hint,
  render,
}: {
  label: string;
  hint: string;
  render: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="module-list dic-panel"
      aria-label={label}
      onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
    >
      <summary className="muted small">
        {label} · {hint}
      </summary>
      {open && render}
    </details>
  );
}

function Status<T>({
  data,
  children,
}: {
  data: OwnerDataState<T>;
  children: (value: T) => ReactNode;
}) {
  if (data.state === "loading")
    return <p className="muted small">Reading the Atlas database…</p>;
  if (data.state === "off")
    return <p className="muted small">{data.message}</p>;
  if (data.state === "error")
    return (
      <p className="task-error small" role="alert">
        {data.message}
      </p>
    );
  return <>{children(data.value)}</>;
}

function Loaded<T>({
  path,
  children,
}: {
  path: string;
  children: (value: T) => ReactNode;
}) {
  const { data } = useOwnerData<T>(path, true);
  return <Status data={data}>{children}</Status>;
}

export function AgentMetricsPanel() {
  const { catalog } = useAtlas();
  const names = useMemo(
    () => new Map(catalog.agents.map((a) => [a.id, a.name])),
    [catalog],
  );
  return (
    <Shell
      label="Agent metrics"
      hint="success rate, run length and cost from recorded runs"
      render={
        <Loaded<AgentMetricsAnswer> path="metrics/agents">
          {(v) => <MetricsList answer={v} names={names} />}
        </Loaded>
      }
    />
  );
}

export function MetricsList({
  answer,
  names,
}: {
  answer: AgentMetricsAnswer;
  names: Map<string, string>;
}) {
  if (!answer.agents.length)
    return (
      <p className="muted small">
        No agent recorded a run in the last {answer.windowDays} days, so there
        is nothing to measure yet.
      </p>
    );
  return (
    <ul>
      {answer.agents.map((m) => (
        <li key={m.catalogId} className="dic-row">
          <span>
            <b>{names.get(m.catalogId) ?? m.catalogId}</b>
          </span>
          <span className="muted small">
            {percent(m.successRate)} succeeded · median{" "}
            {seconds(m.medianSeconds)} ·{" "}
            {m.costUsd == null
              ? "cost unknown"
              : `$${m.costUsd.toFixed(2)}${m.costPerSuccessUsd != null ? `, $${m.costPerSuccessUsd.toFixed(3)} per success` : ""}`}
            {m.feedback?.total
              ? ` · ${m.feedback.passed} of ${m.feedback.total} checks passed`
              : ""}
            {m.approvals.requested
              ? ` · ${m.approvals.approved} of ${m.approvals.requested} approvals granted`
              : ""}
            {m.lastRunAt ? ` · last ${relative(m.lastRunAt)}` : ""}
          </span>
          <span className="muted small dic-limits">
            {metricLimits(m).join(" ")}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function LearningPanel() {
  return (
    <Shell
      label="Learning loop"
      hint="which memories helped runs pass, and what to verify or review"
      render={
        <Loaded<{
          outcomes: MemoryOutcome[];
          evidence: { feedback: number; feedbackWithMemory: number };
        }> path="memory/learning">
          {(v) => <LearningList outcomes={v.outcomes} evidence={v.evidence} />}
        </Loaded>
      }
    />
  );
}

export function LearningList({
  outcomes,
  evidence,
}: {
  outcomes: MemoryOutcome[];
  evidence: { feedback: number; feedbackWithMemory: number };
}) {
  const suggestions = new Map<string, Suggestion>(
    suggestionsOf(outcomes).map((s) => [s.memoryId, s]),
  );
  return (
    <>
      <p className="muted small">
        {evidence.feedbackWithMemory} of {evidence.feedback} validation results
        say which memories the run used. Suggestions show how often a memory was
        there when runs passed or failed; that is a pattern, not proof. You
        decide in Agent memory.
      </p>
      {outcomes.length ? (
        <ul>
          {outcomes.map((o) => {
            const s = suggestions.get(o.memoryId);
            return (
              <li
                key={o.memoryId}
                className="dic-row"
                data-state={
                  s?.action === "review" ? "failing" : s ? "ok" : undefined
                }
              >
                <span>
                  <b>{o.title}</b>{" "}
                  <span className="muted small">
                    ({o.kind}, {o.verification})
                  </span>
                </span>
                <span className="muted small">
                  Given {o.given} {o.given === 1 ? "time" : "times"} ·{" "}
                  {o.judged} judged: {o.passed} passed, {o.partial} partial,{" "}
                  {o.failed} failed
                </span>
                {s && (
                  <span className="small dic-suggest">
                    {s.action === "verify"
                      ? "Suggest verifying. "
                      : "Suggest reviewing. "}
                    {s.reason}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="muted small">No memory has been given to a run yet.</p>
      )}
    </>
  );
}

export function DepartmentKnowledgePanel() {
  return (
    <Shell
      label="Department knowledge"
      hint="verified memory you shared with each department"
      render={
        <Loaded<DepartmentKnowledgeAnswer> path="knowledge/departments">
          {(v) => <KnowledgeList answer={v} />}
        </Loaded>
      }
    />
  );
}

export function KnowledgeList({
  answer,
}: {
  answer: DepartmentKnowledgeAnswer;
}) {
  const used = answer.departments.filter(
    (d) => d.shared || d.owned || d.notVerified,
  );
  const empty = answer.departments.length - used.length;
  if (!used.length)
    return (
      <p className="muted small">
        Nothing shared yet. Verify a memory in Agent memory, then share it with
        a department.
      </p>
    );
  return (
    <>
      <ul>
        {used.map((d) => (
          <li
            key={d.department}
            className="dic-row"
            data-state={
              d.possibleConflicts || d.notVerified ? "failing" : undefined
            }
          >
            <span>
              <b>{department(d.department)?.name ?? d.department}</b>
            </span>
            <span className="muted small">
              {d.shared} shared · {d.owned} owned
              {d.dueForReview ? ` · ${d.dueForReview} due for review` : ""}
              {d.notVerified
                ? ` · ${d.notVerified} no longer verified (agents don't see ${d.notVerified === 1 ? "it" : "them"})`
                : ""}
              {d.possibleConflicts
                ? ` · ${d.possibleConflicts} possible ${d.possibleConflicts === 1 ? "conflict" : "conflicts"}`
                : ""}
              {d.lastSharedAt
                ? ` · last shared ${relative(d.lastSharedAt)}`
                : ""}
            </span>
          </li>
        ))}
      </ul>
      {empty > 0 && (
        <p className="muted small">
          {empty} other {empty === 1 ? "department has" : "departments have"}{" "}
          nothing shared.
        </p>
      )}
    </>
  );
}
