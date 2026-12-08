import { AGENT_GRANTS } from "../intelligence/capabilities";
import { DEPARTMENTS, WORK_KINDS, type WorkKind } from "../missions/departments";
import { agentReadiness, mayTakeWork } from "../missions/agentReadiness";
import { fingerprintOf, type AgentFact } from "./goalEngine";

// Atlas Intelligence 2.0, Phase 4: work kind versions and team selection across a department.
//
// These are the work kinds the planner already knows (src/missions/departments.ts WORK_KINDS); there is
// no second list. They are not skills: agent skills live in the skill registry (catalog/skills,
// src/skills/registry.ts, #669). Each work kind gets a version: a fingerprint of what defines it (tools,
// autonomy level, evidence rule, local or not), so a change to any of those shows as a new version and a
// saved plan can tell it was made against an older one.
//
// teamFor() ranks who could do a work kind: its lead and the department's other leads, plus any agent
// granted every tool the work kind needs. Only agents that may take work (agentReadiness) and
// hold every tool are eligible. The planner still assigns the lead; this explains the alternatives
// and is what a contract-aware preference (agent mission contracts) plugs into later via `prefer`.

export interface WorkKindVersion {
  id: string;
  label: string;
  department: string;
  tools: readonly string[];
  level: number;
  evidence: boolean;
  local: boolean;
  version: string;
}

const versionOf = (w: WorkKind) => fingerprintOf(JSON.stringify([[...w.tools].sort(), w.level, w.evidence, !!w.local]));

export const WORK_KIND_VERSIONS: readonly WorkKindVersion[] = WORK_KINDS.map((w) => ({
  id: w.id,
  label: w.label,
  department: DEPARTMENTS.find((d) => d.id === w.department)?.name ?? w.department,
  tools: w.tools,
  level: w.level,
  evidence: w.evidence,
  local: !!w.local,
  version: versionOf(w),
}));

export const workKindVersionById = (id: string) => WORK_KIND_VERSIONS.find((s) => s.id === id);

/** Work kinds whose definition changed since a plan was made (by id → version). */
export const changedWorkKinds = (saved: Readonly<Record<string, string>>): string[] =>
  Object.entries(saved).filter(([id, v]) => workKindVersionById(id) && workKindVersionById(id)!.version !== v).map(([id]) => id);

export interface Candidate {
  agentId: string;
  person: string;
  role: "lead" | "department" | "granted";
  eligible: boolean;
  missing: string[];
  readiness: string;
  why: string;
}

/**
 * Who could do this work kind, best first. `prefer` lists agent ids to rank first among the eligible
 * (an agent mission contract that serves the objective's goal, once those exist).
 */
export function teamFor(workKindId: string, agents: readonly AgentFact[], prefer: readonly string[] = []): Candidate[] {
  const w = WORK_KINDS.find((k) => k.id === workKindId);
  if (!w || w.local) return [];
  const dept = DEPARTMENTS.find((d) => d.id === w.department);
  const ids = new Map<string, Candidate["role"]>([[w.lead, "lead"]]);
  for (const l of dept?.leads ?? []) if (!ids.has(l.agentId)) ids.set(l.agentId, "department");
  for (const [id, granted] of Object.entries(AGENT_GRANTS)) if (!ids.has(id) && w.tools.every((t) => granted.includes(t))) ids.set(id, "granted");
  const facts = new Map(agents.map((a) => [a.id, a]));
  const rows = [...ids].map(([agentId, role]): Candidate => {
    const f = facts.get(agentId);
    const granted = new Set(AGENT_GRANTS[agentId] ?? []);
    const missing = w.tools.filter((t) => !granted.has(t));
    const r = agentReadiness({ catalogStatus: f?.status, trigger: f?.trigger, observed: f?.observed });
    const ready = !!f && mayTakeWork(r.status);
    const eligible = ready && !missing.length;
    const person = f?.person ?? dept?.leads.find((l) => l.agentId === agentId)?.person ?? f?.name ?? agentId;
    const why = !f
      ? "Not in the catalog on this device."
      : !ready
        ? r.reason
        : missing.length
          ? `Missing ${missing.length} of ${w.tools.length} tools.`
          : role === "lead"
            ? `Leads ${w.label} for ${dept?.name ?? w.department}.`
            : role === "department"
              ? `Also leads in ${dept?.name ?? w.department} and holds every tool.`
              : "Holds every tool this needs.";
    return { agentId, person, role, eligible, missing, readiness: r.status, why };
  });
  const rank = (c: Candidate) => (c.eligible ? 0 : 1) * 10 + (prefer.includes(c.agentId) ? 0 : 1) * 3 + (c.role === "lead" ? 0 : c.role === "department" ? 1 : 2);
  return rows.sort((a, b) => rank(a) - rank(b) || a.person.localeCompare(b.person));
}
