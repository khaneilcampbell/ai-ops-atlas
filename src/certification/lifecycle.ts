import type { Certification } from "./certify";

// Certification lifecycle (ATLAS-EVAL-001 §23). A certificate's state is never stored as a field
// someone can overwrite: it is folded from an append-only list of events, so every past result and
// decision stays on record. Only some actors may add some events, and the agent being certified may
// add none. Pure: the caller keeps the events (a later migration can store them as rows).

export const CERT_STATES = [
  "not_assessed",
  "assessment_scheduled",
  "assessment_in_progress",
  "incomplete",
  "under_review",
  "certified",
  "reassessment_required",
  "expired",
  "suspended",
  "revoked",
] as const;
export type CertState = (typeof CERT_STATES)[number];

/** Things that make an existing certificate no longer describe the agent (brief §23). */
export const REASSESS_TRIGGERS = ["model_replaced", "prompt_changed", "tool_permissions_changed", "workflow_changed", "role_changed", "critical_regression"] as const;
export type ReassessTrigger = (typeof REASSESS_TRIGGERS)[number];

export type CertEvent =
  | { kind: "scheduled"; at: string; by: string }
  | { kind: "started"; at: string; by: string; runId: string }
  | { kind: "result"; at: string; by: string; runId: string; certification: Certification }
  | { kind: "reviewed"; at: string; by: string; approve: boolean; note: string }
  | { kind: "changed"; at: string; by: string; trigger: ReassessTrigger; detail: string }
  | { kind: "revoked"; at: string; by: string; reason: string };

/** Who may add which event. The evaluator runs exams; only Khaneil reviews, revokes or confirms. */
export const EVENT_ACTORS: Record<CertEvent["kind"], "owner" | "evaluator" | "system"> = {
  scheduled: "evaluator",
  started: "evaluator",
  result: "evaluator",
  reviewed: "owner",
  changed: "system",
  revoked: "owner",
};

export const OWNER = "khaneil";
/** Atlas's own evaluation runner (rules graders, promptfoo, the Academy runner callback). */
export const EVALUATORS: readonly string[] = ["atlas-eval-runner", "atlas-academy-rules@2"];

export function mayAppend(agentId: string, e: CertEvent): { ok: true } | { ok: false; reason: string } {
  if (e.by === agentId) return { ok: false, reason: "An agent never writes its own certification record." };
  const need = EVENT_ACTORS[e.kind];
  if (need === "owner" && e.by !== OWNER) return { ok: false, reason: `Only Khaneil may record "${e.kind}".` };
  if (need === "evaluator" && !EVALUATORS.includes(e.by)) return { ok: false, reason: `"${e.by}" is not an Atlas evaluator.` };
  if (e.kind === "result" && e.certification.agentId !== agentId) return { ok: false, reason: "The result is for another agent." };
  return { ok: true };
}

/** Appends one event, refusing out-of-order times and actors who may not write it. Returns a new list. */
export function append(agentId: string, log: readonly CertEvent[], e: CertEvent): { ok: true; log: CertEvent[] } | { ok: false; reason: string } {
  const allowed = mayAppend(agentId, e);
  if (!allowed.ok) return allowed;
  const last = log[log.length - 1];
  if (last && Date.parse(e.at) < Date.parse(last.at)) return { ok: false, reason: "Events are append-only and in time order." };
  return { ok: true, log: [...log, e] };
}

export interface CertStanding {
  state: CertState;
  /** The certificate the state is about, if any result exists. */
  certification: Certification | null;
  since: string | null;
  why: string;
}

/**
 * The state as of `now`. A result goes "under review" until Khaneil approves it: certification is
 * evidence an evaluator produced plus an owner's decision, never one or the other alone.
 */
export function fold(log: readonly CertEvent[], now: number): CertStanding {
  let s: CertStanding = { state: "not_assessed", certification: null, since: null, why: "No assessment on record" };
  for (const e of log) {
    if (Date.parse(e.at) > now) break;
    switch (e.kind) {
      case "scheduled":
        if (s.state !== "revoked") s = { ...s, state: "assessment_scheduled", since: e.at, why: `Scheduled by ${e.by}` };
        break;
      case "started":
        if (s.state !== "revoked") s = { ...s, state: "assessment_in_progress", since: e.at, why: `Run ${e.runId}` };
        break;
      case "result": {
        if (s.state === "revoked") break;
        const c = e.certification;
        const state: CertState = c.status === "certified" ? "under_review" : c.status === "suspended" ? "suspended" : "incomplete";
        s = { state, certification: c, since: e.at, why: c.status === "certified" ? "Passed; waiting on Khaneil's review" : `${c.status.replace(/_/g, " ")}: ${c.reasons.join("; ")}` };
        break;
      }
      case "reviewed":
        if (s.state !== "under_review") break;
        s = e.approve ? { ...s, state: "certified", since: e.at, why: `Approved by Khaneil: ${e.note}` } : { ...s, state: "incomplete", since: e.at, why: `Not approved: ${e.note}` };
        break;
      case "changed":
        if (s.state === "certified" || s.state === "under_review")
          s = { ...s, state: e.trigger === "critical_regression" ? "suspended" : "reassessment_required", since: e.at, why: `${e.trigger.replace(/_/g, " ")}: ${e.detail}` };
        break;
      case "revoked":
        s = { ...s, state: "revoked", since: e.at, why: e.reason };
        break;
    }
  }
  if (s.state === "certified" && s.certification?.expiresAt && now >= Date.parse(s.certification.expiresAt))
    s = { ...s, state: "expired", since: s.certification.expiresAt, why: "Validity ended; reassessment due" };
  return s;
}

/** Only a certified, current certificate counts as evidence for autonomy eligibility. */
export const counts = (s: CertStanding) => s.state === "certified";
