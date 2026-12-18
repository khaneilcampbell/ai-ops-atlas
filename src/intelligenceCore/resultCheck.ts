import { workKind } from "../missions/departments";
import type { MissionDetail } from "../missions/types";

// Validated result for a mission sent from Mission Control. Atlas's code checks what the engine
// recorded; a model's or an agent's own word that the work is done counts for nothing here. A live
// result is "validated" only when every department step really ran in n8n (it has an execution id),
// every deliverable was verified by the engine with evidence, and spend stayed inside the budget.

export type ResultStatus = "pending" | "running" | "validated" | "partial" | "failed" | "simulated";

export interface ResultCheck {
  label: string;
  ok: boolean;
  detail: string;
}

export interface MissionResult {
  status: ResultStatus;
  headline: string;
  checks: ResultCheck[];
  /** n8n execution ids of the steps that ran, for linking to n8n. */
  executions: { task: string; id: string }[];
}

const FAILED = new Set(["FAILED", "CANCELLED"]);
const DONE = new Set(["COMPLETED", "REVIEW"]);

export function checkResult(d: MissionDetail): MissionResult {
  const m = d.mission;
  const work = m.tasks.filter((t) => t.kind !== "approval_gate" && !workKind(t.work)?.local);
  const executions = work.filter((t) => t.externalExecutionId).map((t) => ({ task: t.title, id: t.externalExecutionId! }));
  if (FAILED.has(m.state)) return { status: "failed", headline: `Mission ${m.state.toLowerCase()}${m.stateReason ? `: ${m.stateReason}` : "."}`, checks: [], executions };
  if (!DONE.has(m.state)) {
    const waiting = m.state === "AWAITING_APPROVAL" || m.state === "DRAFT" || m.state === "PLANNING" || m.state === "APPROVED";
    return { status: waiting ? "pending" : "running", headline: waiting ? "Waiting for your approval to start." : `${m.progress.done} of ${m.progress.total} steps done.`, checks: [], executions };
  }

  const checks: ResultCheck[] = [];
  const add = (label: string, ok: boolean, detail: string) => checks.push({ label, ok, detail });
  const unfinished = work.filter((t) => t.state !== "completed" && t.state !== "skipped");
  add("Every step finished", unfinished.length === 0, unfinished.length ? `Not finished: ${unfinished.map((t) => `${t.title} (${t.state})`).join(", ")}.` : `${work.length} department steps completed.`);
  if (m.mode === "live") {
    const noRun = work.filter((t) => t.state === "completed" && !t.externalExecutionId);
    add("Each step ran in n8n", noRun.length === 0, noRun.length ? `No n8n execution recorded for: ${noRun.map((t) => t.title).join(", ")}.` : `${executions.length} n8n executions recorded.`);
  }
  // Department deliverables only: Yusuf's consolidated report is Atlas's own summary, not outside work.
  const workIds = new Set(work.map((t) => t.id));
  const produced = d.deliverables.filter((x) => x.taskId && workIds.has(x.taskId));
  const live = produced.filter((x) => !x.dryRun);
  const unverified = produced.filter((x) => !x.verified);
  add("Deliverables verified by Atlas", produced.length > 0 && unverified.length === 0, !produced.length ? "No deliverables recorded." : unverified.length ? `Not verified: ${unverified.map((x) => x.title).join(", ")}.` : `${produced.length} verified.`);
  if (m.mode === "live") {
    // A source outside Atlas: a task link or an n8n run id proves the work ran, not what it found.
    const noEvidence = live.filter((x) => !x.evidence.some((e) => e.kind !== "task" && e.kind !== "n8n_execution" && e.kind !== "memory"));
    add("Sources attached", live.length > 0 && noEvidence.length === 0, noEvidence.length ? `No sources for: ${noEvidence.map((x) => x.title).join(", ")}.` : `${live.reduce((n, x) => n + x.evidence.length, 0)} evidence links.`);
  }
  add("Within budget", m.spentUsd <= m.budgetUsd + 1e-9, `$${m.spentUsd.toFixed(2)} of $${m.budgetUsd.toFixed(2)}.`);
  const suspicious = d.events.filter((e) => /suspicious|untrusted/i.test(`${e.kind} ${e.detail ?? ""}`));
  add("No suspicious content", suspicious.length === 0, suspicious.length ? `${suspicious.length} records flagged as suspicious and kept out of knowledge.` : "Nothing flagged.");

  const allOk = checks.every((c) => c.ok);
  if (m.mode === "dry_run") return { status: "simulated", headline: "Dry run finished. The results are simulated and never become knowledge.", checks, executions };
  if (allOk && !m.partial) return { status: "validated", headline: "Result validated: every step ran in n8n and every deliverable was checked.", checks, executions };
  return { status: "partial", headline: m.partial ? "Closed with partial results." : "Finished, but some checks didn't pass.", checks, executions };
}
