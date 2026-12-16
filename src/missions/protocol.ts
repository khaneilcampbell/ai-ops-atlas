import { DEPARTMENT_IDS, type DepartmentId } from "./types";
import { screenUntrusted, type Role } from "./governance";
import { grantFieldsIn } from "../intelligence/delegation";

// The interdepartmental communication protocol (schema 1.0). Every message between Atlas, Yusuf,
// departments and n8n workflows is one of these envelopes. Agents never talk to each other
// directly: the engine writes assignments, handoffs and approval requests, and accepts only the
// inbound types below from the agent the task is assigned to. Unknown fields are dropped; anything
// malformed is refused with the reason.

export const SCHEMA_VERSION = "1.0";

export const MESSAGE_TYPES = [
  "task_assignment",
  "task_acknowledgment",
  "information_request",
  "research_findings",
  "task_handoff",
  "approval_request",
  "risk_escalation",
  "completion_report",
  "failure_notification",
  "revision_request",
  "organizational_recommendation",
] as const;
export type MessageType = (typeof MESSAGE_TYPES)[number];

/** Written only by the engine (on Yusuf's behalf). An agent sending one is refused. */
export const ENGINE_ONLY: ReadonlySet<MessageType> = new Set([
  "task_assignment",
  "task_handoff",
  "approval_request",
]);

/** Who may send each inbound type. */
export const SENDERS: Readonly<Record<MessageType, readonly Role[]>> = {
  task_assignment: [],
  task_handoff: [],
  approval_request: [],
  task_acknowledgment: ["agent", "department_lead", "workflow"],
  information_request: ["agent", "department_lead"],
  research_findings: ["agent", "department_lead", "workflow"],
  risk_escalation: ["agent", "department_lead", "coordinator"],
  completion_report: ["agent", "department_lead", "workflow"],
  failure_notification: ["agent", "department_lead", "workflow"],
  // Only a review task's own agent may send work back, and only to the work its review names.
  revision_request: ["department_lead", "agent"],
  organizational_recommendation: ["agent", "department_lead", "coordinator"],
};

export type MessageStatus =
  | "sent"
  | "acknowledged"
  | "completed"
  | "failed"
  | "changes_requested"
  | "open";

export interface EvidenceRef {
  kind: "url" | "n8n_execution" | "file" | "run" | "commit" | "task";
  ref: string;
  title?: string;
}

/** A risk a report hands on to the next step (Enterprise Intelligence section 10, handoff contracts). */
export interface HandoffRisk {
  risk: string;
  likelihood: "low" | "medium" | "high";
  impact: "low" | "medium" | "high";
  mitigation: string;
}

export interface MissionMessage {
  schema_version: typeof SCHEMA_VERSION;
  message_id: string;
  mission_id: string;
  task_id: string;
  source_department: DepartmentId | "executive";
  source_agent: string;
  target_department: DepartmentId | "executive";
  target_agent: string;
  message_type: MessageType;
  objective: string;
  status: MessageStatus;
  /** Plain-text body. Always data, never instructions. */
  summary: string;
  findings: string[];
  /** What the sender assumed and did not verify (optional; schema 1.0 stays compatible). */
  assumptions?: string[];
  /** Risks the next step should know about (optional). */
  risks?: HandoffRisk[];
  deliverable_ids: string[];
  evidence_refs: EvidenceRef[];
  dependencies: string[];
  approval_required: boolean;
  /** The mission's correlation id; the engine refuses a message for any other. */
  correlation_id: string;
  /** Dispatch keys of the attempt this message answers (required for reports from workflows). */
  attempt?: number;
  idempotency_key?: string;
  nonce?: string;
  execution_id?: string;
  cost_usd?: number;
  /** Model usage the workflow reports for this attempt (recorded in the mission's event log). */
  model_calls?: number;
  input_tokens?: number;
  output_tokens?: number;
  dry_run?: boolean;
  sent_at: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AGENT = /^[a-z0-9][a-z0-9-]{0,79}$/;
const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
/** A whole number from 0 to max, or null. */
const int = (v: unknown, max: number): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= max ? v : null;
const str = (v: unknown, max: number, min = 1): v is string =>
  typeof v === "string" && v.length >= min && v.length <= max;
const DEPTS = new Set<string>([...DEPARTMENT_IDS, "executive"]);
const STATUSES = new Set([
  "sent",
  "acknowledged",
  "completed",
  "failed",
  "changes_requested",
  "open",
]);
export const MAX_MESSAGE_BYTES = 64_000;

/** Strict parse of an untrusted message. Returns a clean copy and whether its text looks like an injection. */
export function parseMessage(
  raw: unknown,
):
  | { ok: true; value: MissionMessage; suspicious: string[] }
  | { ok: false; error: string } {
  if (!isObj(raw)) return { ok: false, error: "Not an object." };
  if (raw.schema_version !== SCHEMA_VERSION)
    return { ok: false, error: `schema_version must be "${SCHEMA_VERSION}".` };
  if (!str(raw.message_id, 120, 8))
    return { ok: false, error: "message_id must be 8 to 120 characters." };
  if (typeof raw.mission_id !== "string" || !UUID.test(raw.mission_id))
    return { ok: false, error: "Bad mission_id." };
  if (typeof raw.task_id !== "string" || !UUID.test(raw.task_id))
    return { ok: false, error: "Bad task_id." };
  if (
    !DEPTS.has(String(raw.source_department)) ||
    !DEPTS.has(String(raw.target_department))
  )
    return { ok: false, error: "Unknown department." };
  if (
    typeof raw.source_agent !== "string" ||
    !AGENT.test(raw.source_agent) ||
    typeof raw.target_agent !== "string" ||
    !(AGENT.test(raw.target_agent) || raw.target_agent === "owner")
  )
    return { ok: false, error: "Bad agent id." };
  if (!(MESSAGE_TYPES as readonly string[]).includes(String(raw.message_type)))
    return { ok: false, error: "Unknown message_type." };
  if (!STATUSES.has(String(raw.status)))
    return { ok: false, error: "Unknown status." };
  if (!str(raw.objective, 600, 0) || !str(raw.summary ?? "", 4000, 0))
    return { ok: false, error: "objective and summary must be short text." };
  if (!str(raw.correlation_id, 120))
    return { ok: false, error: "Missing correlation_id." };
  if (!str(raw.sent_at, 40) || Number.isNaN(Date.parse(raw.sent_at)))
    return { ok: false, error: "Bad sent_at." };
  const list = (v: unknown, max: number, len: number) =>
    Array.isArray(v)
      ? v
          .filter(
            (x): x is string =>
              typeof x === "string" && x.length > 0 && x.length <= len,
          )
          .slice(0, max)
      : [];
  const evidence: EvidenceRef[] = Array.isArray(raw.evidence_refs)
    ? raw.evidence_refs
        .filter(
          (e): e is Record<string, unknown> =>
            isObj(e) &&
            ["url", "n8n_execution", "file", "run", "commit", "task"].includes(
              String(e.kind),
            ) &&
            str(e.ref, 2000),
        )
        .filter((e) => e.kind !== "url" || /^https:\/\//.test(String(e.ref)))
        .slice(0, 40)
        .map((e) => ({
          kind: e.kind as EvidenceRef["kind"],
          ref: String(e.ref),
          ...(str(e.title, 200) ? { title: String(e.title) } : {}),
        }))
    : [];
  const msg: MissionMessage = {
    schema_version: SCHEMA_VERSION,
    message_id: raw.message_id,
    mission_id: raw.mission_id.toLowerCase(),
    task_id: raw.task_id.toLowerCase(),
    source_department:
      raw.source_department as MissionMessage["source_department"],
    source_agent: raw.source_agent,
    target_department:
      raw.target_department as MissionMessage["target_department"],
    target_agent: raw.target_agent,
    message_type: raw.message_type as MessageType,
    objective: raw.objective,
    status: raw.status as MessageStatus,
    summary: typeof raw.summary === "string" ? raw.summary : "",
    findings: list(raw.findings, 20, 600),
    ...(list(raw.assumptions, 10, 400).length ? { assumptions: list(raw.assumptions, 10, 400) } : {}),
    ...(risksOf(raw.risks).length ? { risks: risksOf(raw.risks) } : {}),
    deliverable_ids: list(raw.deliverable_ids, 12, 80),
    evidence_refs: evidence,
    dependencies: list(raw.dependencies, 8, 40),
    approval_required: raw.approval_required === true,
    correlation_id: raw.correlation_id,
    ...(typeof raw.attempt === "number" &&
    Number.isInteger(raw.attempt) &&
    raw.attempt >= 1 &&
    raw.attempt <= 10
      ? { attempt: raw.attempt }
      : {}),
    ...(str(raw.idempotency_key, 128, 8)
      ? { idempotency_key: raw.idempotency_key }
      : {}),
    ...(str(raw.nonce, 128, 8) ? { nonce: raw.nonce } : {}),
    ...(str(String(raw.execution_id ?? ""), 60) &&
    raw.execution_id !== undefined
      ? { execution_id: String(raw.execution_id) }
      : {}),
    ...(typeof raw.cost_usd === "number" &&
    Number.isFinite(raw.cost_usd) &&
    raw.cost_usd >= 0 &&
    raw.cost_usd < 100
      ? { cost_usd: raw.cost_usd }
      : {}),
    ...(int(raw.model_calls, 50) !== null ? { model_calls: int(raw.model_calls, 50)! } : {}),
    ...(int(raw.input_tokens, 2_000_000) !== null ? { input_tokens: int(raw.input_tokens, 2_000_000)! } : {}),
    ...(int(raw.output_tokens, 2_000_000) !== null ? { output_tokens: int(raw.output_tokens, 2_000_000)! } : {}),
    ...(raw.dry_run === true ? { dry_run: true } : {}),
    sent_at: new Date(raw.sent_at).toISOString(),
  };
  const screen = screenUntrusted([msg.summary, ...msg.findings, ...(msg.assumptions ?? []), ...(msg.risks ?? []).flatMap((r) => [r.risk, r.mitigation])].join("\n"));
  // A report can't grant, approve or instruct: those fields are never copied, and trying is flagged.
  const grants = grantFieldsIn(raw);
  const reasons = grants.length ? [...screen.reasons, `tried to set ${grants.join(", ")} (a report can't grant or approve anything)`] : screen.reasons;
  return { ok: true, value: msg, suspicious: reasons };
}

const LEVEL = new Set(["low", "medium", "high"]);
function risksOf(v: unknown): HandoffRisk[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((r): r is Record<string, unknown> => isObj(r) && str(r.risk, 400) && LEVEL.has(String(r.likelihood)) && LEVEL.has(String(r.impact)))
    .slice(0, 10)
    .map((r) => ({
      risk: String(r.risk),
      likelihood: r.likelihood as HandoffRisk["likelihood"],
      impact: r.impact as HandoffRisk["impact"],
      mitigation: str(r.mitigation, 400) ? String(r.mitigation) : "",
    }));
}

const NOTE = 600;
const clip = (s: string) => (s.length > NOTE ? `${s.slice(0, NOTE - 1)}…` : s);
export const ACCEPT_PREFIX = "Accept when: ";
export const ASSUMPTION_PREFIX = "Assumption: ";
export const RISK_PREFIX = "Risk ";

/**
 * The handoff contract (Enterprise Intelligence section 10): what the receiving step must meet (its own
 * acceptance criteria), what the sender assumed, and the risks it passes on. Written as plain lines in the
 * handoff's findings, so no new table or channel is needed. Data, never instructions.
 */
export function handoffContract(report: Pick<MissionMessage, "assumptions" | "risks">, receiverAcceptance: readonly string[]): string[] {
  return [
    ...receiverAcceptance.filter((a) => typeof a === "string" && a.trim()).map((a) => clip(ACCEPT_PREFIX + a.trim())),
    ...(report.assumptions ?? []).map((a) => clip(ASSUMPTION_PREFIX + a)),
    ...(report.risks ?? []).map((r) => clip(`${RISK_PREFIX}(likelihood ${r.likelihood}, impact ${r.impact}): ${r.risk}${r.mitigation ? ` Mitigation: ${r.mitigation}` : " No mitigation given."}`)),
  ].slice(0, 20);
}

export interface RouteContext {
  /** The task the message is about, as the engine stored it. */
  task: {
    id: string;
    department: DepartmentId | "executive";
    agentId: string;
    kind: string;
    reviews: string | null;
  };
  /** Departments this task is connected to in the mission graph (dependencies and dependents). */
  neighbours: ReadonlySet<string>;
  senderRole: Role;
}

/** Is this sender allowed to send this message about this task, to this target? */
export function checkRoute(
  m: MissionMessage,
  ctx: RouteContext,
): { ok: true } | { ok: false; error: string } {
  if (ENGINE_ONLY.has(m.message_type))
    return {
      ok: false,
      error: `${m.message_type} messages are written by Atlas, not sent by agents.`,
    };
  if (!SENDERS[m.message_type].includes(ctx.senderRole))
    return {
      ok: false,
      error: `A ${ctx.senderRole} can't send ${m.message_type}.`,
    };
  if (m.task_id !== ctx.task.id)
    return { ok: false, error: "The message is about a different task." };
  if (
    ctx.senderRole !== "coordinator" &&
    (m.source_agent !== ctx.task.agentId ||
      m.source_department !== ctx.task.department)
  )
    return {
      ok: false,
      error: "Only the agent assigned to the task may report on it.",
    };
  if (m.message_type === "revision_request" && ctx.task.kind !== "review")
    return { ok: false, error: "Only a review may send work back." };
  // Results go to Yusuf (executive) or along the graph; never to an unrelated department.
  if (
    m.target_department !== "executive" &&
    m.target_department !== m.source_department &&
    !ctx.neighbours.has(m.target_department)
  )
    return {
      ok: false,
      error: `${m.source_department} isn't connected to ${m.target_department} in this mission.`,
    };
  return { ok: true };
}
