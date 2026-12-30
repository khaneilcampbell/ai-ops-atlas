import type { MissionsState } from "../missions/client";
import { formatDateTime } from "../lib/timezone";
import { MISSION_COORDINATOR, type MissionTaskView, type MissionView } from "../missions/types";

// Yusuf's profile (ATLAS-EXEC-002, YUSUF-001; Khaneil picked layout A, "Journey in Overview", 2026-12-30):
// three plain answers, his latest findings, how an assessment runs, and what he can use. Read only, from the
// shared missions overview (the same answer as Mission Control). Findings are the lines the cloud worker's
// report left on his executive-assessment step (ops/oracle-runtime/worker/jobs/executive-assessment.mjs
// findingLine); nothing here is simulated, and with no run yet the profile says so.

export const YUSUF_ID = MISSION_COORDINATOR;
export const EXEC_ASSESS_WORK = "operations.executive_assessment";
export const EXEC_ASSESS_TEMPLATE = "EXEC-ASSESS-001";

/** The site's read-only tools, by the name server/runtime/executiveAssessment.ts EXEC_TOOLS gives each (a test ties the two). */
export const EXEC_TOOL_LABELS: Readonly<Record<string, string>> = {
  mission_board: "Mission board",
  cloud_runtime: "Cloud worker and jobs",
  engineering_incidents: "Engineering incidents",
  github_ci: "GitHub pull requests and CI",
  n8n_executions: "n8n executions",
  integration_health: "Integration health",
  approvals: "Approvals",
  compass_objectives: "Compass goals (counts only)",
  agent_competency: "Academy assessments",
  operational_memory: "Memory",
  controls: "Emergency stop",
  model_calls: "Model calls",
};

export type Severity = "high" | "medium" | "low";
export interface ExecFinding {
  id: string;
  severity: Severity | null;
  /** null when the line couldn't be read: shown as "Not documented", never as "no approval". */
  needsKhaneil: boolean | null;
  problem: string;
  owner: string | null;
}

const LINE = /^(G-[\w-]+) · (high|medium|low) · (needs Khaneil|no approval): (.+?)(?: \(owner ([\w-]+)\))?$/;

/** One finding line back into its parts; an older or unexpected line is kept as plain text, never dropped. */
export function parseExecFinding(line: string): ExecFinding {
  const m = LINE.exec(line.trim());
  if (!m) return { id: "", severity: null, needsKhaneil: null, problem: line.trim(), owner: null };
  return { id: m[1], severity: m[2] as Severity, needsKhaneil: m[3] === "needs Khaneil", problem: m[4], owner: m[5] ?? null };
}

export type Tone = "good" | "warn" | "bad" | "";
export interface ProfileAnswer {
  label: string;
  big: string;
  why: string;
  tone: Tone;
}

export interface YusufProfile {
  answers: [ProfileAnswer, ProfileAnswer, ProfileAnswer];
  /** The latest finished assessment, or null when none has finished. */
  latest: { at: string | null; missionCode: string; findings: ExecFinding[]; error: string | null; failed: boolean } | null;
  running: { missionCode: string; state: string } | null;
  runs: number;
  spentUsd: number;
  /** Why the records couldn't be read, or null. */
  unreadable: string | null;
}

const RUNNING = new Set(["ready", "dispatching", "running", "retrying", "awaiting_approval"]);
/** The missions overview holds the newest missions only, so counts say so. */
export const OVERVIEW_WINDOW = "in the newest 20 missions";
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const usd = (n: number) => `$${n.toFixed(n > 0 && n < 0.01 ? 4 : 2)}`;

interface Step {
  mission: MissionView;
  task: MissionTaskView;
}

// A dry run never calls the model or reads live records, so it's never shown as an assessment.
function steps(missions: MissionView[]): Step[] {
  return missions.filter((m) => m.mode !== "dry_run").flatMap((m) => m.tasks.filter((t) => t.work === EXEC_ASSESS_WORK && t.agentId === YUSUF_ID).map((task) => ({ mission: m, task })));
}

const when = (s: Step) => s.task.finishedAt ?? s.task.startedAt ?? s.mission.updatedAt;

/** The profile from the shared missions overview; `now` sets the month for his spend. */
export function yusufProfile(data: MissionsState, now = Date.now()): YusufProfile {
  if (data.state !== "ready") {
    const unreadable = data.state === "loading" ? null : data.message;
    const why = data.state === "loading" ? "Reading Atlas's mission records…" : `Couldn't read the mission records: ${data.message}`;
    return {
      answers: [
        { label: "What is he doing", big: "Not known", why, tone: "" },
        { label: "What needs you", big: "Not known", why, tone: "" },
        { label: "Is he safe", big: "Read-only", why: "His only cloud job reads records and writes nothing. Claude Haiku, or Gemini's free tier if Claude can't answer.", tone: "" },
      ],
      latest: null,
      running: null,
      runs: 0,
      spentUsd: 0,
      unreadable,
    };
  }
  const all = steps(data.value.missions).sort((a, b) => Date.parse(when(b)) - Date.parse(when(a)));
  const runningStep = all.find((s) => RUNNING.has(s.task.state));
  const blockedStep = all.find((s) => s.task.state === "blocked");
  const done = all.find((s) => s.task.state === "completed" || s.task.state === "failed");
  const month = new Date(now);
  const monthStart = Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), 1);
  const spentUsd = all.filter((s) => Date.parse(when(s)) >= monthStart).reduce((n, s) => n + (Number.isFinite(s.task.costUsd) ? s.task.costUsd : 0), 0);
  const latest = done
    ? {
        at: done.task.finishedAt,
        missionCode: done.mission.code,
        // The step's own results are in its completion report; mission_tasks.findings holds review findings only.
        findings: done.task.state === "completed" ? (done.task.reportFindings ?? done.task.findings).map(parseExecFinding) : [],
        error: done.task.state === "failed" ? done.task.error ?? done.task.findings[0] ?? "The step failed without a reason." : null,
        failed: done.task.state === "failed",
      }
    : null;
  const needs = latest?.findings.filter((f) => f.needsKhaneil) ?? [];
  const high = latest?.findings.filter((f) => f.severity === "high").length ?? 0;
  const stop = data.value.emergencyStop;

  const doing: ProfileAnswer = runningStep
    ? { label: "What is he doing", big: "Assessing Atlas", why: `${runningStep.mission.code}: his assessment step is ${runningStep.task.state.replace(/_/g, " ")}.`, tone: "good" }
    : blockedStep && (!done || Date.parse(when(blockedStep)) >= Date.parse(when(done)))
      ? { label: "What is he doing", big: "Blocked", why: `${blockedStep.mission.code}: ${blockedStep.task.blockedReason ?? "his assessment step is blocked; Atlas gave no reason."}`, tone: "warn" }
    : latest?.failed
      ? { label: "What is he doing", big: "Last run failed", why: `${latest.missionCode}: ${latest.error}`, tone: "bad" }
      : latest
        ? { label: "What is he doing", big: "Nothing running", why: `Last assessment ${latest.missionCode}${latest.at ? `, finished ${formatDateTime(latest.at)}` : ""}: ${plural(latest.findings.length, "finding")} (${high} high).`, tone: "" }
        : { label: "What is he doing", big: "Nothing running", why: `No assessment yet. He runs only when you start ${EXEC_ASSESS_TEMPLATE}; there is no schedule.`, tone: "" };
  const needsYou: ProfileAnswer = !latest || latest.failed
    ? { label: "What needs you", big: "Nothing yet", why: latest?.failed ? "The last assessment didn't finish, so it has no findings." : "His findings appear here after his first assessment.", tone: "" }
    : needs.length
      ? { label: "What needs you", big: plural(needs.length, "decision"), why: needs.slice(0, 3).map((f) => f.problem).join(" · "), tone: "warn" }
      : { label: "What needs you", big: "Nothing", why: `None of the ${plural(latest.findings.length, "finding")} needs your approval.`, tone: "good" };
  const safe: ProfileAnswer = stop
    ? { label: "Is he safe", big: "Stopped", why: `The emergency stop is on: ${stop}`, tone: "warn" }
    : { label: "Is he safe", big: `Read-only, ${usd(spentUsd)}`, why: "Claude Haiku within his $0.25 a month, Gemini free tier as backup, no writes. Emergency stop off.", tone: "good" };

  return {
    answers: [doing, needsYou, safe],
    latest,
    running: runningStep ? { missionCode: runningStep.mission.code, state: runningStep.task.state } : null,
    runs: all.length,
    spentUsd,
    unreadable: null,
  };
}
