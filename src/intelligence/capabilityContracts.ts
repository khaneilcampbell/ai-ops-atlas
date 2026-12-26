// Capability contracts and the workforce capability matrix (ATLAS-FACTORY-002). Derived, never stored:
// every field comes from the source that already owns it, so this adds no registry.
//
//   purpose, inputs, outputs, handler, retry, side effect   CAPABILITIES (capabilities.ts)
//   authorized agents                                       AGENT_GRANTS and MEMORY_GRANTS (capabilities.ts)
//   cost limits                                             CALL_CAP_USD (providers.ts), EXECUTION_TOOLS (realWorld/tools.ts)
//   competency tests                                        TOOL_LICENSES (certification/framework.ts)
//   skills that depend on it                                catalog/skills/skills.yaml
//   domain                                                  DOMAIN_OF below: the only new data, one line per capability
//
// "Verified" needs a recorded run: VERIFIED_BY lists only runs that were checked, so everything else
// reads "configured" (it has a handler) or "no handler".

import { TOOL_LICENSES } from "../certification/framework";
import { EXECUTION_TOOLS } from "../realWorld/tools";
import { SKILL_REGISTRY } from "../skills/registry";
import type { SkillRegistry } from "../skills/types";
import { AGENT_GRANTS, CAPABILITIES, MEMORY_GRANTS, type Capability } from "./capabilities";
import { CALL_CAP_USD } from "./providers";

/** The nine shared domains of the FACTORY-002 brief. */
export const DOMAINS = {
  research: "Research and information gathering",
  verification: "Source verification and fact-checking",
  analysis: "Data analysis and visualization",
  engineering: "Software engineering and cybersecurity",
  business: "Business and market intelligence",
  creation: "Document and digital product creation",
  knowledge: "Knowledge retrieval and contextual reasoning",
  execution: "Authorized workflow and API execution",
  deliverables: "Deliverable verification",
} as const;
export type Domain = keyof typeof DOMAINS;

/** Each capability's domain. A test fails when a capability has none. */
export const DOMAIN_OF: Readonly<Record<string, Domain>> = {
  "memory.retrieve": "knowledge",
  "memory.write_working": "knowledge",
  "memory.propose_operational": "knowledge",
  "design.render": "creation",
  "research.web_search": "research",
  "research.opportunity_report": "business",
  "research.public_sources": "research",
  "executive.verify": "deliverables",
  "engineering.implement_fix": "engineering",
  "qa.verify_change": "deliverables",
  "engineering.deliver_pr": "engineering",
  "model.light": "analysis",
  "model.advanced": "analysis",
  "intelligence.reason": "knowledge",
  "intelligence.research": "research",
  "intelligence.validate": "verification",
  "intelligence.collaborate": "knowledge",
  "intelligence.gemini_free": "analysis",
  "web.extract": "research",
  "browser.verify": "verification",
  "handoff.report": "deliverables",
  "decision.record": "business",
  "career.assess": "business",
  "improvement.propose": "knowledge",
  "tasks.delegate": "execution",
  "status.read": "engineering",
  "github.run_workflow": "execution",
  "shop.publish": "execution",
};

/** Capabilities with a checked live run, and the run. Add one only after reading the run's record. */
export const VERIFIED_BY: Readonly<Record<string, string>> = {
  "intelligence.gemini_free": "EVAL-002 pilot, n8n exec 3737 (2026-12-25): 7 of 7 Gemini calls answered, $0",
  "career.assess": "Career · Assessment & Roadmap, n8n exec 3762 (2026-12-26): success, all checks passed, $0.023, filed in the Library",
};

export type Risk = "low" | "medium" | "high" | "blocked";
export type ExecState = "verified" | "configured" | "no_handler";

export interface CapabilityContract {
  id: string;
  name: string;
  domain: Domain;
  purpose: string;
  inputs: Record<string, string>;
  outputs: Record<string, string>;
  handler: Capability["adapter"];
  state: ExecState;
  evidence: string | null;
  authorizedAgents: string[];
  dependencies: string[];
  costLimit: string;
  risk: Risk;
  approval: string[];
  competencyTests: string[];
  skills: string[];
}

const SLOT: Partial<Record<string, keyof typeof CALL_CAP_USD>> = { "model.light": "light", "model.advanced": "advanced" };

function riskOf(c: Capability): Risk {
  if (c.neverFromAtlas) return "blocked";
  if (c.sideEffect === "publish" || c.sideEffect === "external_write") return "high";
  if (c.sideEffect === "spend") return "medium";
  return "low";
}

function costOf(c: Capability): string {
  const exec = EXECUTION_TOOLS.find((t) => t.id === c.id);
  if (exec) return `$${exec.maxUsd.toFixed(2)} a run (free tier, fails closed)`;
  const slot = SLOT[c.id];
  if (slot) return `$${CALL_CAP_USD[slot].toFixed(2)} a call (gateway cap) and each task's cost cap`;
  if (c.adapter === "n8n-intelligence-gateway") return "The agent's monthly provider budget (providers.ts)";
  if (c.sideEffect === "spend") return "The task's cost cap";
  return "$0";
}

export function capabilityContracts(reg: SkillRegistry = SKILL_REGISTRY): CapabilityContract[] {
  return CAPABILITIES.map((c) => {
    const exec = EXECUTION_TOOLS.find((t) => t.id === c.id);
    const agents = [...new Set([...Object.entries(AGENT_GRANTS), ...Object.entries(MEMORY_GRANTS)].filter(([, g]) => g.includes(c.id)).map(([a]) => a))].sort();
    return {
      id: c.id,
      name: c.name,
      domain: DOMAIN_OF[c.id],
      purpose: c.description,
      inputs: c.input,
      outputs: c.output,
      handler: c.adapter,
      state: c.adapter === "none" ? "no_handler" : VERIFIED_BY[c.id] ? "verified" : "configured",
      evidence: VERIFIED_BY[c.id] ?? null,
      authorizedAgents: agents,
      dependencies: [...c.permissions, ...(exec ? [`Switch ${exec.enabledBy}=on`] : [])],
      costLimit: costOf(c),
      risk: riskOf(c),
      approval: [...(c.approval ?? [])],
      competencyTests: TOOL_LICENSES.filter((l) => l.capabilities.includes(c.id)).map((l) => l.id),
      skills: reg.skills.filter((s) => s.tools.includes(c.id)).map((s) => s.id),
    };
  });
}

/** Skills by what actually runs them: code, a model following the SKILL.md, or nothing yet. */
export type SkillExecution = "code_runner" | "model_instructions" | "instructions_only" | "planned";
export const CODE_RUNNERS = ["knowledge-synthesis", "profitability-modeling"] as const;

export function skillExecution(reg: SkillRegistry = SKILL_REGISTRY, assigned: Readonly<Record<string, readonly string[]>> = {}): { id: string; status: string; execution: SkillExecution; runnableBy: string[] }[] {
  return reg.skills.map((s) => {
    const runnableBy = Object.entries(assigned).filter(([a, ids]) => ids.includes(s.id) && s.tools.every((t) => (AGENT_GRANTS[a] ?? []).includes(t) || (MEMORY_GRANTS[a] ?? []).includes(t))).map(([a]) => a).sort();
    const execution: SkillExecution = s.status === "planned" ? "planned" : (CODE_RUNNERS as readonly string[]).includes(s.id) ? "code_runner" : runnableBy.length ? "model_instructions" : "instructions_only";
    return { id: s.id, status: s.status, execution, runnableBy };
  });
}

/** Agent × domain: how many capabilities each agent holds in each domain. */
export function workforceMatrix(agentIds: readonly string[], contracts: readonly CapabilityContract[] = capabilityContracts()): { agent: string; byDomain: Record<Domain, string[]> }[] {
  return agentIds.map((agent) => {
    const byDomain = Object.fromEntries((Object.keys(DOMAINS) as Domain[]).map((d) => [d, [] as string[]])) as Record<Domain, string[]>;
    for (const c of contracts) if (c.authorizedAgents.includes(agent)) byDomain[c.domain].push(c.id);
    return { agent, byDomain };
  });
}
