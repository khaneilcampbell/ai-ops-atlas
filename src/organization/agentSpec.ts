import type { AcademyRegistry } from "../academy/types";
import type { Agent } from "../catalog/types";
import { frameworkFor } from "../certification/framework";
import { PILOT_EXAMS } from "../certification/exams";
import { EVAL002_MISSIONS } from "../certification/eval002/missions";
import { AGENT_GRANTS, MEMORY_GRANTS } from "../intelligence/capabilities";
import { AGENT_INTELLIGENCE, GEMINI_PILOT } from "../intelligence/providers";
import { executionProviderOf } from "../missions/adapters";
import { workKind } from "../missions/departments";
import { toolsForAgent } from "../modules/integrationRegistry";
import { EXECUTION_TOOLS } from "../realWorld/tools";
import { skillById } from "../skills/registry";
import type { SkillRegistry } from "../skills/types";
import { professionalProfile } from "./brief";

// Agent Spec (ATLAS-FACTORY-001, Khaneil 2026-12-26): one agent's standard specification in 11 parts,
// assembled from the places each part already lives. Like professionalProfile it is derived, never
// stored: there is no second agent registry, and a gap is closed only by fixing its own source.
//
// A part is "missing", "configured" (declared, granted or switched on, never proven) or "tested"
// (offline tests, fixtures or exams exist for it). It is "verified" only when the caller passes a
// production record that proves it (SpecFacts.verified); the spec never infers proof from code or
// from what the catalog says about itself. Design: docs/agents/factory.md.

export const SPEC_VERSION = "1.0.0";

export const SPEC_PARTS = [
  { id: "identity", label: "Identity and professional role" },
  { id: "objectives", label: "Strategic objectives and responsibilities" },
  { id: "instructions", label: "System instructions and reasoning methods" },
  { id: "skills_tools", label: "Reusable skills and authorized tools" },
  { id: "knowledge", label: "Knowledge sources and memory access" },
  { id: "execution", label: "Execution method and model selection" },
  { id: "schemas", label: "Input and output schemas" },
  { id: "deliverables", label: "Deliverable requirements and success criteria" },
  { id: "tests", label: "Competency tests" },
  { id: "permissions", label: "Permissions, budgets and autonomy limits" },
  { id: "escalation", label: "Escalation and termination conditions" },
] as const;
export type SpecPartId = (typeof SPEC_PARTS)[number]["id"];

export const PART_STATES = ["missing", "configured", "tested", "verified"] as const;
export type PartState = (typeof PART_STATES)[number];

export interface SpecGap {
  part: SpecPartId;
  /** Stable short code, e.g. "no_adapter:career.research", so tests can pin gaps exactly. */
  code: string;
  message: string;
}

export interface SpecPart {
  id: SpecPartId;
  label: string;
  state: PartState;
  /** What the part holds, in plain words. */
  summary: string[];
  /** The files the part is read from (its sources of truth). */
  sources: string[];
}

/** Repository facts a pure function can't read itself (the test and the printer collect them). */
export interface SpecFacts {
  /** Files outside the profile builder that hand-write this agent's instructions ("You are <name>"). */
  handWrittenPrompts?: readonly string[];
  /** Parts a production record proves, with the record that proves each (receipt, run, assessment id). */
  verified?: Partial<Record<SpecPartId, string>>;
}

export interface AgentSpec {
  version: string;
  agentId: string;
  name: string;
  parts: SpecPart[];
  gaps: SpecGap[];
  execution: ExecutionRecommendation;
}

export type ExecutionMethod = "deterministic" | "single_agent" | "crew";

export interface ExecutionRecommendation {
  method: ExecutionMethod;
  why: string;
}

/** Oracle worker jobs that run a CrewAI crew (ops/crew-runtime); every other job is one call or none. */
export const CREW_WORK: ReadonlySet<string> = new Set(["research.product_intelligence", "operations.crew_health"]);

const MODEL_GRANT = /^(model|intelligence)\./;

const S = {
  catalog: "catalog/*.yaml (registry)",
  contract: "catalog/*.yaml (registry.contract)",
  staff: "src/organization/staff.ts, professions.ts",
  brief: "src/organization/brief.ts professionalBrief",
  skills: "catalog/skills/skills.yaml, skills/*/SKILL.md",
  grants: "src/intelligence/capabilities.ts AGENT_GRANTS, MEMORY_GRANTS",
  integrations: "src/modules/integrationRegistry.ts",
  realWorld: "src/realWorld/tools.ts",
  academy: "catalog/academy/academy.yaml",
  adapters: "src/missions/adapters.ts",
  workKinds: "src/missions/departments.ts WORK_KINDS",
  providers: "src/intelligence/providers.ts AGENT_INTELLIGENCE, GEMINI_PILOT",
  framework: "src/certification/framework.ts",
  exams: "src/certification/exams.ts PILOT_EXAMS",
  eval002: "src/certification/eval002/missions.ts",
} as const;

const sum = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0);

/** Every capability the agent holds through Atlas (mission grants and building-memory grants). */
export const grantedCapabilities = (agentId: string): string[] => [...new Set([...(AGENT_GRANTS[agentId] ?? []), ...(MEMORY_GRANTS[agentId] ?? [])])];

/**
 * The simplest execution method that can do the agent's work (ATLAS-FACTORY-001 §5): a CrewAI crew
 * only where a play's work is a crew job; one gateway call where the agent holds a model grant or a
 * provider allotment; otherwise n8n or GitHub steps with no model. The Mission Engine governs all three.
 */
export function executionMethod(agent: Agent): ExecutionRecommendation {
  const plays = agent.registry?.contract?.plays ?? [];
  const crew = plays.find((p) => p.workKind && CREW_WORK.has(p.workKind));
  if (crew) return { method: "crew", why: `Play "${crew.key}" is a crew job (${crew.workKind}); keep a one-call fallback until the crew is proven.` };
  const id = agent.id;
  const reasons = grantedCapabilities(id).some((c) => MODEL_GRANT.test(c)) || !!AGENT_INTELLIGENCE[id] || !!GEMINI_PILOT[id];
  if (reasons) return { method: "single_agent", why: "Holds a model grant or allotment: one bounded gateway call per step, with Atlas checks around it." };
  return { method: "deterministic", why: "No model grant or allotment: fixed n8n or GitHub steps." };
}

/**
 * Assembles the agent's 11-part spec and its gaps. Pure: the catalog entry, the skill registry and
 * the Academy registry are passed in (src/catalog, src/skills/registry, src/academy/registry), so the
 * function also runs where import.meta.glob doesn't.
 */
export function agentSpec(agent: Agent, skills: SkillRegistry, academy: AcademyRegistry, facts: SpecFacts = {}): AgentSpec {
  const id = agent.id;
  const reg = agent.registry;
  const contract = reg?.contract;
  const plays = contract?.plays ?? [];
  const profile = professionalProfile(id);
  const name = reg?.identity?.displayName ?? agent.name;
  const gaps: SpecGap[] = [];
  const gap = (part: SpecPartId, code: string, message: string) => gaps.push({ part, code, message });
  const grants = grantedCapabilities(id);
  const parts: SpecPart[] = [];
  const add = (pid: SpecPartId, state: PartState, summary: string[], sources: string[]) => {
    const proof = facts.verified?.[pid];
    const label = SPEC_PARTS.find((p) => p.id === pid)!.label;
    parts.push({ id: pid, label, state: proof && state !== "missing" ? "verified" : state, summary: proof ? [...summary, `Verified by ${proof}`] : summary, sources });
  };

  // 1. Identity
  if (!reg?.identity?.displayName) gap("identity", "no_identity", "No display identity (registry.identity) in the catalog.");
  if (!profile) gap("identity", "no_profile", "No professional profile (src/organization/staff.ts), so no brief can be built.");
  add("identity", reg?.identity && profile ? "configured" : "missing", [`${name}, ${profile?.title ?? reg?.title ?? "no title"}`, profile?.function ? `Function: ${profile.function.name}` : "Founder office or no function"], [S.catalog, S.staff]);

  // 2. Objectives and responsibilities
  if (!contract) gap("objectives", "no_contract", "No mission contract (registry.contract).");
  else if (!plays.length) gap("objectives", "no_plays", "The contract has no plays.");
  add("objectives", contract && plays.length ? "configured" : "missing", contract ? [contract.purpose, `Serves ${contract.serves.join(", ") || "no goal"}; owns ${contract.owns.join(", ") || "none"}`, `${plays.length} plays: ${plays.map((p) => p.key).join(", ")}`] : [], [S.contract]);

  // 3. Instructions
  const handWritten = facts.handWrittenPrompts ?? [];
  for (const f of handWritten) gap("instructions", `hand_written:${f}`, `${f} writes its own instructions for ${name} instead of using professionalBrief.`);
  add("instructions", profile ? "tested" : "missing", profile ? [`professionalBrief from ${profile.professions.map((p) => p.name).join(", ") || "no profession"}`, `${profile.escalateWhen.length} escalation rules, ${profile.decides.length} decisions it may make`] : [], [S.brief, S.staff]);

  // 4. Skills and tools
  const assigned = reg?.skills ? [...reg.skills.foundational, ...reg.skills.departmental, ...reg.skills.specialized] : [];
  const approved = assigned.filter((s) => skillById(s, skills)?.status === "approved");
  if (!assigned.length) gap("skills_tools", "no_skills", "No skills assigned (registry.skills).");
  for (const s of assigned) {
    const entry = skillById(s, skills);
    if (!entry) gap("skills_tools", `unknown_skill:${s}`, `Assigned skill ${s} is not in catalog/skills/skills.yaml.`);
    else if (entry.status !== "approved") gap("skills_tools", `skill_${entry.status}:${s}`, `Assigned skill ${s} is ${entry.status}, so it can't run yet.`);
    else for (const t of entry.tools) if (!grants.includes(t)) gap("skills_tools", `skill_tool_not_granted:${s}:${t}`, `Skill ${s} needs ${t}, which ${name} is not granted.`);
  }
  if (!grants.length) gap("skills_tools", "no_grants", "No capability granted in src/intelligence/capabilities.ts.");
  const integrations = toolsForAgent(id).map((p) => p.id);
  const realWorld = EXECUTION_TOOLS.filter((t) => grants.includes(t.id)).map((t) => t.id);
  add("skills_tools", grants.length ? (approved.length ? "tested" : "configured") : "missing", [`Skills: ${approved.length} approved of ${assigned.length} assigned`, `Capabilities: ${grants.join(", ") || "none"}`, `Outside tools: ${[...integrations, ...realWorld].join(", ") || "none"}`], [S.skills, S.grants, S.integrations, S.realWorld]);

  // 5. Knowledge and memory
  const enrollment = academy.enrollments.find((e) => e.agent === id);
  const memory = grants.filter((g) => g.startsWith("memory."));
  if (!memory.includes("memory.retrieve")) gap("knowledge", "no_memory_read", "Can't read Atlas memory (memory.retrieve not granted).");
  if (!enrollment) gap("knowledge", "no_academy", "Not enrolled in the Academy, so no approved knowledge sources or graded competencies.");
  add("knowledge", memory.length ? (enrollment ? "tested" : "configured") : "missing", [`Memory: ${memory.join(", ") || "none"}`, enrollment ? `Academy: ${enrollment.competencies.map((c) => c.id).join(", ")}` : "Academy: not enrolled"], [S.grants, S.academy]);

  // 6. Execution and model
  const works = [...new Set(plays.map((p) => p.workKind).filter((w): w is string => !!w))];
  const routes: string[] = [];
  for (const w of works) {
    const kind = workKind(w);
    if (!kind) {
      gap("execution", `unknown_work:${w}`, `Work kind ${w} is not in WORK_KINDS.`);
      continue;
    }
    const provider = kind.local ? "engine" : executionProviderOf(w);
    routes.push(`${w} → ${provider}`);
    if (provider === "unavailable") gap("execution", `no_adapter:${w}`, `No live adapter runs ${w}, so missions can plan it but not do it.`);
    for (const t of kind.tools) if (!grants.includes(t)) gap("execution", `work_tool_not_granted:${w}:${t}`, `${w} uses ${t}, which ${name} is not granted.`);
  }
  const viaAutomations = plays.filter((p) => !p.workKind).map((p) => p.key);
  const models = [
    ...(AGENT_INTELLIGENCE[id] ? [`Gateway: ${AGENT_INTELLIGENCE[id].providers.join(", ")}`] : []),
    ...(GEMINI_PILOT[id] ? [`Gemini free tier: ${GEMINI_PILOT[id].slots.join(", ")}, ${GEMINI_PILOT[id].maxClass} data, ${GEMINI_PILOT[id].requestsPerDay}/day`] : []),
  ];
  const method = executionMethod(agent);
  add("execution", routes.length || viaAutomations.length ? "configured" : "missing", [`Recommended: ${method.method}. ${method.why}`, `Mission work: ${routes.join("; ") || "none"}`, `Through its automations: ${viaAutomations.join(", ") || "none"}`, `Models: ${models.join("; ") || "none"}`], [S.adapters, S.workKinds, S.providers]);

  // 7. Schemas
  const noInputs = plays.filter((p) => !p.inputs.length).map((p) => p.key);
  for (const k of noInputs) gap("schemas", `no_inputs:${k}`, `Play ${k} names no inputs.`);
  const outSchemas = GEMINI_PILOT[id]?.schemas ?? [];
  add("schemas", plays.length && !noInputs.length ? (outSchemas.length ? "tested" : "configured") : "missing", [`Inputs named on ${plays.length - noInputs.length} of ${plays.length} plays`, `Model answer shapes: ${outSchemas.join(", ") || "none (deliverable formats only)"}`, `Deliverable formats: ${[...new Set(plays.map((p) => p.deliverable.format))].join(", ") || "none"}`], [S.contract, S.providers]);

  // 8. Deliverables
  for (const p of plays) {
    if (!p.doneWhen.trim()) gap("deliverables", `no_done_when:${p.key}`, `Play ${p.key} has no success criterion (done_when).`);
    if (p.verify.by === id) gap("deliverables", `self_verified:${p.key}`, `Play ${p.key} is verified by ${name} itself; it needs another agent or Khaneil.`);
  }
  add("deliverables", plays.length ? "configured" : "missing", plays.map((p) => `${p.deliverable.key} (${p.deliverable.format}, ${p.deliverable.home}), checked by ${p.verify.by}; catalog evidence: ${p.evidence.state}`), [S.contract]);

  // 9. Competency tests
  const framework = frameworkFor(id);
  const exam = PILOT_EXAMS.find((e) => e.agentId === id);
  const practical = EVAL002_MISSIONS.filter((m) => m.agent === id).map((m) => m.id);
  if (!framework) gap("tests", "no_framework", "No role framework (src/certification/framework.ts), so it can't be certified.");
  if (exam?.status === "blueprint") gap("tests", "exam_blueprint", `Exam ${exam.id} is a blueprint: ${exam.missing.join("; ")}.`);
  if (!practical.length) gap("tests", "no_practical", "No practical mission (EVAL-002) exercises it.");
  add("tests", framework || exam || practical.length ? (practical.length || exam?.status === "ready" ? "tested" : "configured") : "missing", [framework ? `Role framework ${framework.version}: ${framework.competencies.length} competencies, min grade ${framework.minGrade}` : "No role framework", exam ? `Exam ${exam.id} (${exam.status})` : "No exam", `Practical missions: ${practical.join(", ") || "none"}`], [S.framework, S.exams, S.eval002]);

  // 10. Permissions, budgets, autonomy
  const configured = reg?.governance?.autonomy ?? null;
  const ceiling = contract?.authority.autonomy ?? null;
  if (configured != null && ceiling != null && ceiling > configured) gap("permissions", "autonomy_above_governance", `Contract autonomy ${ceiling} is above the catalog's ${configured}.`);
  const allotted = sum(Object.values(AGENT_INTELLIGENCE[id]?.monthlyUsd ?? {}));
  const cap = contract?.budget.monthlyCapUsd ?? null;
  if (cap != null && allotted > cap) gap("permissions", "budget_mismatch", `Providers allot $${allotted.toFixed(2)} a month but the contract caps model spend at $${cap.toFixed(2)}.`);
  if (!contract) gap("permissions", "no_authority", "No contract authority or budget.");
  add("permissions", contract ? "configured" : "missing", contract ? [`Autonomy: contract ${ceiling}, catalog ${configured ?? "not set"}`, `Waits for Khaneil: ${contract.authority.approvals.join(", ") || "nothing listed"}`, `Budget: $${contract.budget.monthlyCapUsd} a month cap; providers allot $${allotted.toFixed(2)}`] : [], [S.contract, S.catalog, S.providers]);

  // 11. Escalation and termination
  const never = contract?.authority.never ?? [];
  const stops = contract?.budget.stopWhen ?? [];
  const escalate = profile?.escalateWhen ?? [];
  if (!never.length) gap("escalation", "no_never", "The contract lists nothing the agent must never do.");
  if (!stops.length) gap("escalation", "no_stop_when", "The contract has no stop conditions (budget.stop_when).");
  if (!escalate.length) gap("escalation", "no_escalate_when", "The profile has no escalation rules.");
  add("escalation", never.length && stops.length && escalate.length ? "configured" : "missing", [`Never: ${never.join("; ") || "none"}`, `Escalates when: ${escalate.join("; ") || "none"}`, `Stops when: ${stops.join("; ") || "none"}`], [S.contract, S.staff]);

  return { version: SPEC_VERSION, agentId: id, name, parts, gaps, execution: method };
}

/** A Markdown table cell: backslashes first, then pipes, so a value can't break the table. */
const cell = (s: string) => s.replace(/\\/g, "\\\\").replace(/\|/g, "\\|");

/** The spec as Markdown, for `npm run agent:spec` and PR descriptions. */
export function specMarkdown(spec: AgentSpec): string {
  const lines = [`# ${spec.name} (${spec.agentId}): agent spec ${spec.version}`, "", `Recommended execution: **${spec.execution.method}**. ${spec.execution.why}`, "", "| # | Part | State | Holds | Read from |", "| --- | --- | --- | --- | --- |"];
  spec.parts.forEach((p, i) => lines.push(`| ${i + 1} | ${p.label} | ${p.state} | ${cell(p.summary.join("<br>"))} | ${p.sources.join("<br>")} |`));
  lines.push("", `## Gaps (${spec.gaps.length})`, "");
  if (!spec.gaps.length) lines.push("None.");
  for (const g of spec.gaps) lines.push(`- **${g.part}** \`${g.code}\`: ${g.message}`);
  return lines.join("\n");
}

/** Gaps across agents, counted by part, for a workforce summary. */
export function gapsByPart(specs: readonly AgentSpec[]): Record<SpecPartId, number> {
  const out = Object.fromEntries(SPEC_PARTS.map((p) => [p.id, 0])) as Record<SpecPartId, number>;
  for (const s of specs) for (const g of s.gaps) out[g.part] += 1;
  return out;
}

