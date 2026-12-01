import { AGENT_GRANTS } from "../intelligence/capabilities";
import { DEPARTMENTS, WORK_KINDS } from "./departments";

// Operational readiness: how far each department lead really is from running mission work. The
// levels are cumulative and each one needs evidence, never a status word:
//
//   agent_configured     the agent is in the Agent Registry on main and not retired
//   workflow_configured  the catalog links at least one n8n workflow it runs (its own or an automation it owns)
//   workflow_published   n8n reports that workflow published (active version set)
//   workflow_executable  published with a trigger Atlas can start, or a schedule that fires
//   workflow_verified    a successful execution in the last 14 days
//   operationally_ready  verified, and the agent holds the Atlas tool grants its mission work needs
//
// Drift is reported too: the catalog calling a workflow a draft while n8n has it published (or the
// reverse) breaks the standing rule that the catalog matches what is live.

export const READINESS_LEVELS = [
  "not_registered",
  "agent_configured",
  "workflow_configured",
  "workflow_published",
  "workflow_executable",
  "workflow_verified",
  "operationally_ready",
] as const;
export type ReadinessLevel = (typeof READINESS_LEVELS)[number];

export const READINESS_LABEL: Record<ReadinessLevel, string> = {
  not_registered: "Not in the registry",
  agent_configured: "Agent configured",
  workflow_configured: "Workflow configured",
  workflow_published: "Workflow published",
  workflow_executable: "Workflow executable",
  workflow_verified: "Workflow verified",
  operationally_ready: "Operationally ready",
};

export interface CatalogAgentFacts {
  id: string;
  status: string;
  ownedBy?: string;
  /** n8n workflow ids from the agent's catalog links. */
  n8nWorkflowIds: string[];
  /** The catalog's own words about the workflow (trigger/status), to spot drift. */
  saysDraft: boolean;
}

export interface N8nWorkflowFacts {
  id: string;
  name: string;
  published: boolean;
  trigger: "webhook" | "schedule" | "form" | "manual" | "error" | "none";
  lastSuccessAt: string | null;
  /** n8n doesn't keep successful runs for this workflow, so silence proves nothing. */
  savesSuccess: boolean;
}

export interface LeadReadiness {
  department: string;
  agentId: string;
  person: string;
  level: ReadinessLevel;
  workflows: {
    id: string;
    name: string;
    published: boolean;
    verified: boolean;
  }[];
  missingGrants: string[];
  blockers: string[];
  drift: string[];
}

const DAY = 86_400_000;

export function assessLead(
  dep: string,
  lead: { agentId: string; person: string },
  agents: readonly CatalogAgentFacts[],
  n8n: ReadonlyMap<string, N8nWorkflowFacts>,
  now: number,
): LeadReadiness {
  const me = agents.find((a) => a.id === lead.agentId);
  const out: LeadReadiness = {
    department: dep,
    agentId: lead.agentId,
    person: lead.person,
    level: "not_registered",
    workflows: [],
    missingGrants: [],
    blockers: [],
    drift: [],
  };
  if (!me || me.status === "retired") {
    out.blockers.push("Not an active entry in the Agent Registry.");
    return out;
  }
  out.level = "agent_configured";
  const mine = agents.filter(
    (a) => a.id === lead.agentId || a.ownedBy === lead.agentId,
  );
  const ids = [...new Set(mine.flatMap((a) => a.n8nWorkflowIds))];
  for (const a of mine)
    for (const id of a.n8nWorkflowIds) {
      const w = n8n.get(id);
      if (w && a.saysDraft && w.published)
        out.drift.push(
          `Catalog calls ${a.id} a draft, but n8n has "${w.name}" published.`,
        );
      if (w && !a.saysDraft && a.status === "active" && !w.published)
        out.drift.push(
          `Catalog calls ${a.id} active, but n8n has "${w.name}" unpublished.`,
        );
    }
  const facts = ids
    .map((id) => n8n.get(id))
    .filter((w): w is N8nWorkflowFacts => !!w);
  out.workflows = facts.map((w) => ({
    id: w.id,
    name: w.name,
    published: w.published,
    verified:
      !!w.lastSuccessAt && now - Date.parse(w.lastSuccessAt) <= 14 * DAY,
  }));
  const needed = new Set(
    WORK_KINDS.filter((w) => w.lead === lead.agentId && !w.local).flatMap(
      (w) => w.tools,
    ),
  );
  const granted = new Set(AGENT_GRANTS[lead.agentId] ?? []);
  out.missingGrants = [...needed].filter((t) => !granted.has(t)).sort();
  if (!ids.length) {
    out.blockers.push(
      "No n8n workflow linked in the catalog for this agent or the automations it owns.",
    );
  } else {
    out.level = "workflow_configured";
    if (facts.some((w) => w.published)) out.level = "workflow_published";
    else out.blockers.push("None of its n8n workflows is published.");
    if (
      facts.some(
        (w) =>
          w.published && ["webhook", "schedule", "form"].includes(w.trigger),
      )
    )
      out.level = "workflow_executable";
    else if (out.level === "workflow_published")
      out.blockers.push(
        "No published workflow with a trigger Atlas or a schedule can start.",
      );
    if (
      out.level === "workflow_executable" &&
      out.workflows.some((w) => w.verified)
    )
      out.level = "workflow_verified";
    else if (out.level === "workflow_executable")
      out.blockers.push(
        facts.some((w) => !w.savesSuccess)
          ? "No recorded successful run in 14 days (n8n is set not to save successful runs, so it can't be verified)."
          : "No successful run in the last 14 days.",
      );
  }
  if (out.missingGrants.length)
    out.blockers.push(
      `Mission tools not granted in Atlas: ${out.missingGrants.join(", ")} (Khaneil approves grants).`,
    );
  else if (out.level === "workflow_verified") out.level = "operationally_ready";
  // Mission work for this lead has no mission adapter yet in Phase 1: say so plainly.
  if (WORK_KINDS.some((w) => w.lead === lead.agentId && !w.local))
    out.blockers.push(
      "No mission adapter workflow yet (Phase 2: Atlas | <department> adapters).",
    );
  return out;
}

export function assessOrganization(
  agents: readonly CatalogAgentFacts[],
  n8n: ReadonlyMap<string, N8nWorkflowFacts>,
  now: number,
): LeadReadiness[] {
  return DEPARTMENTS.flatMap((d) =>
    d.leads.map((l) => assessLead(d.name, l, agents, n8n, now)),
  );
}
