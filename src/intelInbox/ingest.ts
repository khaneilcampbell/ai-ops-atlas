// Shared Intelligence Inbox: what recording a validated packet in Atlas would write. No new table:
// a packet becomes one atlas.department_handoffs row (0005) and one atlas.decisions row (0001 + 0010
// journal columns) per recommended decision, proposed by an agent and never confirmed by Khaneil.
//
// This module only plans rows. It holds no database client, so nothing here can write; the dry run in
// scripts/intel-validate.mjs prints the plan. Recording packets for real is a later step that needs
// Khaneil's approval (and, once #696 merges, goes through its decision proposal engine instead).

import { arr, isObj, pick, text, type Json, type Packet } from "./checks";

export const SOURCE_DEPARTMENT = "external_intelligence";
export const SOURCE_AGENT = "claude_duet";

/** message_type values atlas.department_handoffs accepts (0005_missions.sql). */
export const HANDOFF_MESSAGE_TYPES = [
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

/** Packet type -> handoff message type, when the packet's atlas_mapping doesn't name one. */
const TYPE_MAP: Record<string, string> = {
  research_findings: "research_findings",
  organizational_recommendation: "organizational_recommendation",
  engineering_requirements: "task_handoff",
  architecture_assessment: "research_findings",
  security_assessment: "risk_escalation",
  outcome_evaluation: "completion_report",
};

const AREAS = ["business", "projects", "career", "life", "finance"] as const;
/** Same limit as the column check: pg_column_size(findings|evidence) <= 16384. JSON bytes stand in for it. */
export const MAX_JSONB_BYTES = 16_384;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;

export interface HandoffRow {
  mission_id: string;
  message_id: string;
  from_task_id: null;
  to_task_id: null;
  source_department: string;
  target_department: string;
  source_agent: string;
  target_agent: string;
  message_type: string;
  status: string;
  summary: string | null;
  findings: string[];
  deliverable_ids: string[];
  evidence: { kind: "url" | "file"; ref: string; title?: string }[];
  suspicious: string | null;
  correlation_id: string;
  dry_run: false;
}

export interface DecisionOption {
  label: string;
  cost_usd?: number;
  risk?: string;
  evidence?: string;
}

/** decided_on is left to its column default; the row stays a proposal until Khaneil confirms it. */
export interface DecisionRow {
  decision: string;
  rationale: string | null;
  area: (typeof AREAS)[number];
  project_id: null;
  goal_id: null;
  origin: "agent";
  created_by: string;
  updated_by: string;
  owner_confirmed_at: null;
  options: DecisionOption[] | null;
  chosen_option: null;
  recommendation: string | null;
  expected_outcome: string | null;
}

export type IngestPlan =
  | { handoffId: string; state: "ready"; handoff: HandoffRow; decisions: DecisionRow[]; notes: string[] }
  | { handoffId: string; state: "waiting"; reason: string }
  | { handoffId: string; state: "refused"; reason: string };

/** The packet's Atlas mission row id, or null while the mission has no row (the packet waits). */
export function missionRowId(p: Packet, missions: ReadonlyMap<string, string> = new Map()): string | null {
  const m = pick(p, ["mission"]);
  const direct = text(pick(m, ["atlas_mission_id", "atlas_id", "atlas_row_id", "mission_id"]));
  if (direct && UUID.test(direct)) return direct.toLowerCase();
  const code = text(pick(m, ["code", "mission_code"]));
  const known = code ? missions.get(code) : undefined;
  return known && UUID.test(known) ? known.toLowerCase() : null;
}

function findingLine(f: Json): string | null {
  if (typeof f === "string") return f;
  if (!isObj(f)) return null;
  const statement = text(pick(f, ["statement", "text", "finding", "summary"]));
  if (!statement) return null;
  const label = text(pick(f, ["label", "kind", "type", "classification"]));
  const ids = arr(pick(f, ["evidence_ids", "evidence_refs", "evidence"])).filter((x): x is string => typeof x === "string");
  return cut(`${label ? `[${label}] ` : ""}${statement}${ids.length ? ` (evidence ${ids.join(", ")})` : ""}`, 600);
}

function evidenceRef(e: Json): HandoffRow["evidence"][number] | null {
  const ref = text(pick(e, ["reference", "ref", "url", "source"]));
  if (!ref) return null;
  const id = text(pick(e, ["id", "evidence_id"]));
  const title = text(pick(e, ["title", "description", "label"]));
  const verified = pick(e, ["verified"]);
  const date = text(pick(e, ["date", "accessed", "retrieved_on"]));
  const meta = [id, title, date, verified === true ? "verified" : verified === false ? "unverified" : null].filter(Boolean).join(" · ");
  return { kind: /^https:\/\//.test(ref) ? "url" : "file", ref: cut(ref, 2000), ...(meta ? { title: cut(meta, 200) } : {}) };
}

function optionOf(o: Json): DecisionOption | null {
  if (typeof o === "string") return { label: cut(o, 200) };
  if (!isObj(o)) return null;
  const label = text(pick(o, ["label", "option", "title", "name", "id"]));
  if (!label) return null;
  const cost = pick(o, ["cost_usd"]);
  const risk = text(pick(o, ["risk"]));
  const evidence = text(pick(o, ["evidence"]));
  return { label: cut(label, 200), ...(typeof cost === "number" ? { cost_usd: cost } : {}), ...(risk ? { risk: cut(risk, 300) } : {}), ...(evidence ? { evidence: cut(evidence, 300) } : {}) };
}

/** One proposed decision row per recommended decision. Khaneil decides; chosen_option stays empty. */
export function decisionRows(p: Packet, notes: string[]): DecisionRow[] {
  const areaRaw = text(pick(pick(p, ["mission"]), ["area"])) ?? text(pick(pick(p, ["business_impact"]), ["area"]));
  const area = (AREAS as readonly string[]).includes(areaRaw ?? "") ? (areaRaw as DecisionRow["area"]) : "business";
  const id = text(p.handoff_id) ?? "packet";
  return arr(pick(p, ["recommended_decisions", "decisions"])).flatMap((d, i) => {
    const title = text(pick(d, ["decision", "title", "question", "summary"]));
    if (!title) {
      notes.push(`recommended_decisions[${i}] has no title; skipped.`);
      return [];
    }
    const options = arr(pick(d, ["options"])).map(optionOf).filter((o): o is DecisionOption => !!o);
    if (options.length === 1 || options.length > 6) notes.push(`recommended_decisions[${i}] has ${options.length} options; the journal keeps 2 to 6, so options are left out.`);
    const did = text(pick(d, ["id", "decision_id"]));
    return [
      {
        decision: cut(`${did ? `${did}: ` : ""}${title}`, 500),
        rationale: (() => {
          const r = text(pick(d, ["rationale", "why"]));
          return cut(`${r ?? ""}${r ? "\n\n" : ""}Proposed by Claude Duet in ${id}.`, 4000);
        })(),
        area,
        project_id: null,
        // Goal codes (e.g. LS-004) need a lookup in atlas.goals; the live path resolves them.
        goal_id: null,
        origin: "agent",
        created_by: SOURCE_AGENT,
        updated_by: SOURCE_AGENT,
        owner_confirmed_at: null,
        options: options.length >= 2 && options.length <= 6 ? options : null,
        chosen_option: null,
        recommendation: (() => {
          const r = text(pick(d, ["recommendation", "recommended_option"]));
          return r ? cut(r, 2000) : null;
        })(),
        expected_outcome: (() => {
          const r = text(pick(d, ["expected_outcome", "expected_effect"]));
          return r ? cut(r, 2000) : null;
        })(),
      },
    ];
  });
}

/**
 * The rows recording a validated packet would write. Packets whose mission has no Atlas row wait in
 * the inbox (department_handoffs.mission_id is required). Never call this on a packet that failed
 * validation; the caller enforces that.
 */
export function planIngest(p: Packet, opts: { missions?: ReadonlyMap<string, string>; suspicious?: string[] } = {}): IngestPlan {
  const handoffId = text(p.handoff_id) ?? "(no id)";
  const missionId = missionRowId(p, opts.missions);
  const code = text(pick(pick(p, ["mission"]), ["code", "mission_code"])) ?? "its mission";
  if (!missionId) return { handoffId, state: "waiting", reason: `${code} has no row in atlas.missions yet, so the packet waits in the inbox.` };

  const source = pick(p, ["source"]);
  const mapping = pick(p, ["atlas_mapping"]);
  const type = text(pick(mapping, ["message_type"])) ?? TYPE_MAP[text(p.handoff_type) ?? ""] ?? "task_handoff";
  if (!(HANDOFF_MESSAGE_TYPES as readonly string[]).includes(type))
    return { handoffId, state: "refused", reason: `message_type "${type}" isn't one atlas.department_handoffs accepts.` };

  const notes: string[] = [];
  const findings = arr(p.findings).map(findingLine).filter((x): x is string => !!x);
  const evidence = arr(p.evidence).map(evidenceRef).filter((x): x is NonNullable<typeof x> => !!x);
  if (bytes(findings) > MAX_JSONB_BYTES) return { handoffId, state: "refused", reason: `findings are ${bytes(findings)} bytes; the column holds ${MAX_JSONB_BYTES}. Split the packet.` };
  if (bytes(evidence) > MAX_JSONB_BYTES) return { handoffId, state: "refused", reason: `evidence is ${bytes(evidence)} bytes; the column holds ${MAX_JSONB_BYTES}. Split the packet.` };

  const targetDepartment = cut(text(pick(source, ["target_department", "department"])) ?? "executive", 40);
  const targetAgent = cut(text(pick(source, ["target_agent", "agent"])) ?? "owner", 80);
  const summary = text(pick(p, ["summary", "title"])) ?? text(pick(pick(p, ["mission"]), ["objective"]));
  const state = text(pick(pick(p, ["lifecycle"]), ["state", "status"])) ?? "delivered";

  const handoff: HandoffRow = {
    mission_id: missionId,
    message_id: handoffId,
    from_task_id: null,
    to_task_id: null,
    source_department: SOURCE_DEPARTMENT,
    target_department: targetDepartment,
    source_agent: SOURCE_AGENT,
    target_agent: targetAgent,
    message_type: type,
    status: cut(state, 40),
    summary: summary ? cut(summary, 4000) : null,
    findings,
    deliverable_ids: [],
    evidence,
    suspicious: opts.suspicious?.length ? cut(opts.suspicious.join("; "), 300) : null,
    correlation_id: cut(text(pick(mapping, ["correlation_id"])) ?? handoffId, 120),
    dry_run: false,
  };
  return { handoffId, state: "ready", handoff, decisions: decisionRows(p, notes), notes };
}
