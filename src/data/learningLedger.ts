// The governed learning ledger (ATLAS-LEARN-001): every lesson in atlas.memory_items (migration 0003)
// read as one learning record, from mission to measured result. Shared by the data API
// (GET memory/learning, server/memory/center.ts) and the verification check in
// server/memory/service.ts. Pure: fixed rules over real records, no model, no invented numbers.
//
// The lifecycle, and which record proves each step:
//   1 executed      the mission or run the lesson names (mission_id, run_id, source_ref)
//   2 evaluated     the mission task's recorded state (sourceTask) or the run's feedback
//   3 findings      the lesson's error class or tags (failure, skill gap, strategy)
//   4 proposed      the lesson row itself, unverified, written by an agent or a mission
//   5 evidence      verificationGate(): a trace back to the work, no instruction-like text, no attempt
//                   to change permissions or scores, a takeaway rather than a bare error, not a copy
//   6 approved      Khaneil's verify event (only the owner can verify; agents never)
//   7 stored        verification = verified, with a review date
//   8 retrieved     a hand-over to an agent after it was verified (memory_events search/prepare)
//   9 measured      an outcome recorded after a hand-over (memory_events feedback, run_feedback)
//
// Nothing here promotes anything: the gate can only refuse. Infrastructure failures (a missing
// module, a time limit, a quota) are kept apart from the agent's own mistakes, so they never count
// against the agent's development profile.

import { lessonAllowed } from "../certification/eval002/development";
import { injectionIn } from "../intelligence/guard";
import { STAFF_INDEX } from "../organization/staffIndex.data";
import { confidenceOf } from "./memory";
import type { CenterMemory, TimelineEntry } from "./memoryIntel";

export const LIFECYCLE = ["executed", "evaluated", "findings", "proposed", "evidence", "approved", "stored", "retrieved", "measured"] as const;
export type LifecycleStep = (typeof LIFECYCLE)[number];

export const LIFECYCLE_LABEL: Record<LifecycleStep, string> = {
  executed: "Mission ran",
  evaluated: "Result recorded",
  findings: "Mistake or strength named",
  proposed: "Lesson proposed",
  evidence: "Evidence checked",
  approved: "Khaneil approved",
  stored: "Trusted memory",
  retrieved: "Used in a later mission",
  measured: "Result measured after use",
};

/** The first ATLAS-LEARN-001 cohort (catalog ids): Andre, Grace, Eleanor. */
export const LEARNING_COHORT = ["benjaire-ops-monitor", "career-studio-lead", "documentation-lead"] as const;

export type Blocker = "no_evidence" | "instruction_like" | "self_modification" | "no_takeaway" | "duplicate" | "infrastructure" | "disputed";

export const BLOCKER_TEXT: Record<Blocker, string> = {
  no_evidence: "No trace back to the work: the lesson names no mission, run or source page.",
  instruction_like: "Reads like an instruction to an agent rather than a finding.",
  self_modification: "Tries to change permissions, scores, budgets or policies, which only Khaneil changes.",
  no_takeaway: "Only records what went wrong; it says nothing to do differently. Revise it into a lesson first.",
  duplicate: "A copy of an earlier lesson. Verify the original and retire this one.",
  infrastructure: "The failure was the system (runtime, time limit, quota), not the agent's work. Fix the system; it is not a lesson for the agent.",
  disputed: "Khaneil already disputed this lesson.",
};

export interface Gate {
  ready: boolean;
  blockers: Blocker[];
}

/** The fields a lesson's checks read. A subset of a memory row, so the service can call it before the center exists. */
export type GateInput = Pick<CenterMemory, "id" | "kind" | "title" | "content" | "tags" | "agent_id" | "error_class" | "source_kind" | "source_ref" | "source_url" | "run_id" | "verification" | "created_at"> & {
  mission_id?: string | null;
  suspicious?: string | null;
};

const MISSION_REF = /^(mission:[0-9a-f-]{36})(\/|$)/;
const RUN_REF = /^run:/;

/** Failures caused by the system the agent runs on, not by the agent's own work. */
const INFRASTRUCTURE =
  /\b(ModuleNotFoundError|No module named|Error while finding module|runtime gave no result|before the task's time limit|timed? ?out|time limit|quota|rate[- ]limit|\b429\b|\b503\b|\b502\b|service unavailable|refused the (task|call)|\b40[13]\b|max(imum)? tokens|answer was cut off|ECONNRESET|ECONNREFUSED|ETIMEDOUT|gateway (error|timeout)|spend limit)/i;

/** Words that turn a record of a failure into something to do differently. */
const TAKEAWAY = /\b(should|next time|instead|always|never|check|verify|confirm|cite|use|avoid|must|do not|don't|before|prefer|recompute|compare)\b/i;

export const isInfrastructureFailure = (m: Pick<GateInput, "content" | "title">): boolean => INFRASTRUCTURE.test(`${m.title}\n${m.content}`);

/**
 * A trace back to the work: the mission or run it came from, a source page, or a record of work
 * (a run, task, decision, document or repository). An agent's own say-so is not evidence.
 */
export const hasEvidence = (m: GateInput): boolean =>
  !!(m.mission_id || m.run_id || m.source_url || MISSION_REF.test(m.source_ref ?? "") || RUN_REF.test(m.source_ref ?? "") || (m.source_kind !== "agent" && (m.source_ref ?? "").trim().length > 0));

const isFailureLesson = (m: Pick<GateInput, "tags" | "error_class">) => !!m.error_class || m.tags.includes("failure");

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** Same agent, same error class, same title and text: the same lesson filed twice. */
export const sameLesson = (a: GateInput, b: GateInput): boolean =>
  a.id !== b.id && (a.agent_id ?? "") === (b.agent_id ?? "") && (a.error_class ?? "") === (b.error_class ?? "") && norm(a.title) === norm(b.title) && norm(a.content) === norm(b.content);

/**
 * Whether Khaneil can verify this lesson as it stands. The check only refuses: passing it does not
 * verify anything. `earlier` is the other live lessons, to spot a copy (the oldest copy is the original).
 */
export function verificationGate(m: GateInput, earlier: readonly GateInput[] = []): Gate {
  const blockers: Blocker[] = [];
  if (m.verification === "disputed") blockers.push("disputed");
  if (!hasEvidence(m)) blockers.push("no_evidence");
  if (m.suspicious || injectionIn(`${m.title}\n${m.content}`)) blockers.push("instruction_like");
  if (!lessonAllowed(m).ok) blockers.push("self_modification");
  if (isFailureLesson(m)) {
    if (isInfrastructureFailure(m)) blockers.push("infrastructure");
    else if (!TAKEAWAY.test(m.content)) blockers.push("no_takeaway");
  }
  if (earlier.some((e) => sameLesson(m, e) && (e.created_at < m.created_at || (e.created_at === m.created_at && e.id < m.id)))) blockers.push("duplicate");
  return { ready: blockers.length === 0, blockers };
}

// ---- One learning record ---------------------------------------------------------------------------

export type LearningStatus = "verified" | "unverified" | "disputed" | "review_due";

export interface Approval {
  at: string;
  action: "verify" | "dispute" | "revise" | "retire";
  by: string;
  note: string | null;
}

export interface LearningRecord {
  id: string;
  agent: { id: string | null; name: string; role: string | null };
  mission: { id: string | null; code: string | null; task: string | null; taskState: string | null };
  lesson: { title: string; text: string };
  evidence: string[];
  cause: "agent" | "infrastructure" | "not_a_failure";
  status: LearningStatus;
  confidence: number;
  applicability: { area: string; scope: "agent" | "shared"; errorClass: string | null; tags: string[] };
  version: number;
  supersedes: string | null;
  reviewAt: string | null;
  expiresAt: string | null;
  approvals: Approval[];
  /** Hand-overs to agents, and the outcomes recorded after them, split by before and after approval. */
  performance: { handedAsLead: number; handedAsTrusted: number; outcomesAfterUse: { succeeded: number; failed: number }; /** Later failure lessons with the same agent, error, task and cause. */ recurrences: number };
  /** Agent, error class and mission task: failure lessons with the same key are the same mistake. */
  mistakeKey: string | null;
  gate: Gate;
  /** The furthest lifecycle step this lesson's records prove. */
  reached: LifecycleStep;
  /** Which steps the records prove, each on its own (the first three can be missing before "proposed"). */
  steps: Record<LifecycleStep, boolean>;
}

const APPROVAL_ACTIONS = new Set(["verify", "dispute", "revise", "retire"]);

/** Approval history from memory events (newest first in, oldest first out). */
export function approvalsOf(timeline: readonly TimelineEntry[]): Approval[] {
  return timeline
    .filter((t) => APPROVAL_ACTIONS.has(t.action))
    .map((t) => ({ at: t.at, action: t.action as Approval["action"], by: t.actor, note: t.note }))
    .sort((a, b) => a.at.localeCompare(b.at));
}

const HAND_OVER = new Set(["search", "prepare"]);

export function learningRecord(m: CenterMemory, all: readonly CenterMemory[], now: number, history: readonly TimelineEntry[] = m.timeline): LearningRecord {
  const gate = verificationGate(m, all);
  const failure = isFailureLesson(m);
  const cause: LearningRecord["cause"] = !failure ? "not_a_failure" : isInfrastructureFailure(m) ? "infrastructure" : "agent";
  const verifiedAt = m.verification === "verified" ? m.verified_at : null;
  let handedAsLead = 0;
  let handedAsTrusted = 0;
  for (const t of history)
    if (HAND_OVER.has(t.action) && t.actor !== "owner") {
      if (verifiedAt && t.at >= verifiedAt) handedAsTrusted++;
      else handedAsLead++;
    }
  // Outcomes are only counted once the lesson was trusted: before that it was a lead, not a lesson.
  const outcomesAfterUse = { succeeded: 0, failed: 0 };
  if (verifiedAt)
    for (const t of history)
      if (t.action === "feedback" && t.at >= verifiedAt && t.note?.startsWith("outcome:")) {
        if (t.note.startsWith("outcome:succeeded")) outcomesAfterUse.succeeded++;
        else outcomesAfterUse.failed++;
      }
  const recurrences = failure ? all.filter((o) => o.id !== m.id && isFailureLesson(o) && isInfrastructureFailure(o) === isInfrastructureFailure(m) && (o.agent_id ?? "") === (m.agent_id ?? "") && (o.error_class ?? "") === (m.error_class ?? "") && taskOf(o) === taskOf(m) && o.created_at > m.created_at).length : 0;
  const status: LearningStatus = m.verification === "disputed" ? "disputed" : m.verification === "verified" ? (m.review_at && Date.parse(m.review_at) <= now ? "review_due" : "verified") : "unverified";
  const staff = m.agent_id ? STAFF_INDEX[m.agent_id] : undefined;
  const missionId = m.mission_id ?? MISSION_REF.exec(m.source_ref ?? "")?.[1]?.slice(8) ?? null;
  const evidence = [m.source_url, m.run_id ? `run:${m.run_id}` : null, m.source_ref ? `${m.source_kind}:${m.source_ref}` : null].filter((x): x is string => !!x);
  const { reached, steps } = reachedStep({ missionId, runId: m.run_id, taskState: m.sourceTask?.state ?? m.mission?.state ?? null, failure, tags: m.tags, gate, verified: m.verification === "verified", approved: approvalsOf(history).some((a) => a.action === "verify") || !!m.verified_by, handedAsTrusted, measured: outcomesAfterUse.succeeded + outcomesAfterUse.failed > 0 });
  return {
    id: m.id,
    agent: { id: m.agent_id, name: staff?.name ?? m.agent_id ?? "Shared", role: staff?.title ?? null },
    mission: { id: missionId, code: m.mission?.code ?? null, task: m.sourceTask?.title ?? null, taskState: m.sourceTask?.state ?? null },
    lesson: { title: m.title, text: m.content },
    evidence,
    cause,
    status,
    confidence: confidenceOf(m, now),
    applicability: { area: m.area, scope: m.agent_id ? "agent" : "shared", errorClass: m.error_class, tags: m.tags },
    version: m.version,
    supersedes: m.supersedes,
    reviewAt: m.review_at,
    expiresAt: m.expires_at,
    approvals: approvalsOf(history),
    performance: { handedAsLead, handedAsTrusted, outcomesAfterUse, recurrences },
    mistakeKey: failure ? `${m.agent_id ?? ""}|${m.error_class ?? ""}|${taskOf(m)}` : null,
    gate,
    reached,
    steps,
  };
}

const taskOf = (m: Pick<CenterMemory, "source_ref" | "task_key">) => /\/task:([A-Za-z0-9._-]+)/.exec(m.source_ref ?? "")?.[1] ?? m.task_key ?? "";

function reachedStep(x: { missionId: string | null; runId: string | null; taskState: string | null; failure: boolean; tags: string[]; gate: Gate; verified: boolean; approved: boolean; handedAsTrusted: number; measured: boolean }): { reached: LifecycleStep; steps: Record<LifecycleStep, boolean> } {
  // Each step needs the one before it; the lesson row itself proves "proposed" whatever came first.
  const steps: Record<LifecycleStep, boolean> = {
    executed: !!(x.missionId || x.runId),
    evaluated: !!x.taskState || !!x.runId,
    findings: x.failure || x.tags.some((t) => /^lesson:|skill|strength|gap/.test(t)),
    proposed: true,
    evidence: x.gate.ready || x.verified,
    approved: x.approved && x.verified,
    stored: x.verified,
    retrieved: x.verified && x.handedAsTrusted > 0,
    measured: x.verified && x.measured,
  };
  let last: LifecycleStep = "proposed";
  for (const s of LIFECYCLE.slice(LIFECYCLE.indexOf("proposed")))
    if (steps[s]) last = s;
    else break;
  return { reached: last, steps };
}

// ---- The ledger and its measures -------------------------------------------------------------------

export interface LearningMeasures {
  lessons: number;
  byStatus: Record<LearningStatus, number>;
  byStep: Record<LifecycleStep, number>;
  /** Lessons whose records prove each step, counted step by step (the strip on the Learning page). */
  passed: Record<LifecycleStep, number>;
  evidenceReady: number;
  blockers: Record<Blocker, number>;
  /** Failure lessons that were the system's fault, not the agent's. */
  infrastructure: number;
  /** Of failure lessons the agent caused, the share that repeat an earlier one (same agent, error, task). */
  repeatedErrorRate: number | null;
  duplicates: number;
  /** Unverified lessons handed to agents as leads. */
  leadsHandedOver: number;
  /** Verified lessons used in a later mission, and those with a measured result after use. */
  trustedRetrieved: number;
  measured: number;
}

export interface CohortRow {
  agentId: string;
  name: string;
  role: string | null;
  lessons: number;
  verified: number;
  evidenceReady: number;
  agentMistakes: number;
  infrastructureFailures: number;
  trustedRetrieved: number;
  measured: number;
}

export interface LearningLedger {
  generatedAt: string;
  records: LearningRecord[];
  measures: LearningMeasures;
  cohort: CohortRow[];
}

const zero = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;
const BLOCKERS: readonly Blocker[] = Object.keys(BLOCKER_TEXT) as Blocker[];

export function measuresOf(records: readonly LearningRecord[]): LearningMeasures {
  const byStatus = zero<LearningStatus>(["verified", "unverified", "disputed", "review_due"]);
  const byStep = zero(LIFECYCLE);
  const blockers = zero(BLOCKERS);
  const passed = zero(LIFECYCLE);
  for (const r of records) {
    for (const s of LIFECYCLE) if (r.steps[s]) passed[s]++;
    byStatus[r.status]++;
    byStep[r.reached]++;
    for (const b of r.gate.blockers) blockers[b]++;
  }
  // A repeat is a failure lesson the agent caused that an earlier one with the same mistake key
  // already recorded: in a group of n, the first is new and the other n - 1 are repeats.
  const agentFailures = records.filter((r) => r.cause === "agent");
  const groupSize = new Map<string, number>();
  for (const r of agentFailures) groupSize.set(r.mistakeKey!, (groupSize.get(r.mistakeKey!) ?? 0) + 1);
  const repeats = [...groupSize.values()].reduce((a, n) => a + n - 1, 0);
  return {
    lessons: records.length,
    byStatus,
    byStep,
    passed,
    evidenceReady: records.filter((r) => r.gate.ready && r.status === "unverified").length,
    blockers,
    infrastructure: records.filter((r) => r.cause === "infrastructure").length,
    repeatedErrorRate: agentFailures.length ? Math.round((repeats / agentFailures.length) * 100) / 100 : null,
    duplicates: blockers.duplicate,
    leadsHandedOver: records.filter((r) => r.status === "unverified" && r.performance.handedAsLead > 0).length,
    trustedRetrieved: records.filter((r) => r.performance.handedAsTrusted > 0).length,
    measured: records.filter((r) => r.reached === "measured").length,
  };
}

export function cohortOf(records: readonly LearningRecord[], cohort: readonly string[] = LEARNING_COHORT): CohortRow[] {
  return cohort.map((id) => {
    const mine = records.filter((r) => r.agent.id === id);
    const staff = STAFF_INDEX[id];
    return {
      agentId: id,
      name: staff?.name ?? id,
      role: staff?.title ?? null,
      lessons: mine.length,
      verified: mine.filter((r) => r.status === "verified" || r.status === "review_due").length,
      evidenceReady: mine.filter((r) => r.gate.ready && r.status === "unverified").length,
      agentMistakes: mine.filter((r) => r.cause === "agent").length,
      infrastructureFailures: mine.filter((r) => r.cause === "infrastructure").length,
      trustedRetrieved: mine.filter((r) => r.performance.handedAsTrusted > 0).length,
      measured: mine.filter((r) => r.reached === "measured").length,
    };
  });
}

/** Builds the ledger from the memory center's rows; `history` adds events the center's capped timeline left out. */
export function learningLedger(memories: readonly CenterMemory[], now: number, history: ReadonlyMap<string, readonly TimelineEntry[]> = new Map()): LearningLedger {
  const lessons = memories.filter((m) => m.kind === "lesson");
  const records = lessons.map((m) => learningRecord(m, lessons, now, history.get(m.id) ?? m.timeline)).sort((a, b) => (a.agent.id ?? "").localeCompare(b.agent.id ?? "") || a.id.localeCompare(b.id));
  return { generatedAt: new Date(now).toISOString(), records, measures: measuresOf(records), cohort: cohortOf(records) };
}
