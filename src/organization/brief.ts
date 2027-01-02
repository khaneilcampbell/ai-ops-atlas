import { reportsTo } from "../catalog/essentialRoles";
import { AGENT_GRANTS, capability } from "../intelligence/capabilities";
import { COMPANY, COMPANY_OBJECTIVES, STRATEGY_VERSION, type CompanyObjective } from "./company";
import { FOUNDER_OFFICE, FUNCTIONS, corporateFunction, type CorporateFunction } from "./functions";
import { EVIDENCE_RULE, profession, type Profession } from "./professions";
import { STAFF, type StaffRecord } from "./staff";
import { STAFF_INDEX, type StaffDigest } from "./staffIndex.data";

// Professional profiles and the briefing every assignment carries (Enterprise Intelligence Framework,
// sections 5, 6 and 9). Server-safe: the mission engine builds the brief when it sends a task, so the
// agent's profession, the company objectives it serves, its authority and the eight pre-execution
// questions travel with the work instead of sitting in a UI. A profile is assembled from the one place
// each part lives; nothing is copied into a second registry.
//
// Layers (directive section 6) this module carries at run time: Foundational (identity, objective),
// Professional (profession knowledge and method), Decision (evidence rule, judgment checks),
// Collaborative (reports to, depends on), Business and Strategic (company objectives).

export const PROFILE_VERSION = "1.0.0";
/** The brief sent with a task stays short: it is part of every model call's input. */
export const MAX_BRIEF_CHARS = 3_500;

export interface ProfessionalProfile {
  version: string;
  agentId: string;
  name: string;
  title: string;
  scope: StaffRecord["scope"];
  function: CorporateFunction | null;
  reportsTo: string | null;
  description: string;
  responsibilities: string[];
  professions: Profession[];
  decides: string[];
  tools: { id: string; name: string }[];
  limits: string[];
  approvals: string[];
  kpis: string[];
  objectives: CompanyObjective[];
  escalateWhen: string[];
  develop: StaffRecord["develop"];
  autonomy: number | null;
}

const nameOf = (id: string | null): string => {
  if (!id) return "nobody on record";
  if (id === "owner") return `${COMPANY.founder.name} (${COMPANY.founder.role})`;
  return STAFF_INDEX[id] ? `${STAFF_INDEX[id].name || id} (${STAFF_INDEX[id].title})` : id;
};

/** Company objectives an agent's function and secondary functions are accountable for. Founder office gets none. */
export function objectivesFor(rec: StaffRecord): CompanyObjective[] {
  if (rec.scope === FOUNDER_OFFICE) return [];
  const ids = new Set([rec.scope, ...(rec.alsoServes ?? [])].flatMap((f) => corporateFunction(f)?.objectives ?? []));
  return COMPANY_OBJECTIVES.filter((o) => ids.has(o.id));
}

export function professionalProfile(agentId: string): ProfessionalProfile | null {
  const rec = STAFF[agentId];
  const d: StaffDigest | undefined = STAFF_INDEX[agentId];
  if (!rec || !d) return null;
  const fn = rec.scope === FOUNDER_OFFICE ? null : (corporateFunction(rec.scope) ?? null);
  const professions = rec.professions.map(profession).filter((p): p is Profession => !!p);
  return {
    version: PROFILE_VERSION,
    agentId,
    name: d.name,
    title: d.title,
    scope: rec.scope,
    function: fn,
    reportsTo: rec.reportsTo ?? reportsTo(agentId),
    description: d.purpose,
    responsibilities: professions[0] ? [professions[0].description, ...(fn ? [`${fn.name}: ${fn.responsibilities.join(", ")}`] : [])] : [],
    professions,
    decides: rec.decides,
    tools: (AGENT_GRANTS[agentId] ?? []).map((id) => ({ id, name: capability(id)?.name ?? id })),
    limits: d.never,
    approvals: d.approvals,
    kpis: d.kpis,
    objectives: objectivesFor(rec),
    escalateWhen: rec.escalateWhen,
    develop: rec.develop,
    autonomy: d.autonomy,
  };
}

// ---- The assignment check (directive section 9: eight questions before execution) ----------------

export interface Assignment {
  agentId: string;
  objective: string;
  title: string;
  work: string;
  deliverables: readonly string[];
  acceptance: readonly string[];
  allowedTools: readonly string[];
  maxCostUsd: number;
  /** The work needs no tool at all (the Oracle infrastructure check, src/missions/departments.ts anyAgent), so none is missing. */
  toolFree?: boolean;
}

export interface ReadinessAnswer {
  question: string;
  answer: string | null;
}

export interface AssignmentReadiness {
  ready: boolean;
  answers: ReadinessAnswer[];
  /** Plain-words reasons the assignment goes back to whoever planned it. */
  missing: string[];
}

export const QUESTIONS = [
  "What is the desired business outcome?",
  "Why does this assignment matter?",
  "What professional knowledge is required?",
  "What information and tools are available?",
  "Who depends on this work?",
  "What actions am I authorized to perform?",
  "What constitutes successful completion?",
  "How will the outcome be independently verified?",
] as const;

const clean = (s: string) => s.trim();
const list = (xs: readonly string[]) => xs.map(clean).filter(Boolean);

/**
 * Answers the eight questions from the assignment and the agent's profile. An assignment with no
 * outcome, no acceptance criteria, no professional profile or no granted tool is not ready: it is
 * escalated to its planner instead of sent, so an agent never guesses what "done" means.
 */
export function assignmentReadiness(a: Assignment, profile: ProfessionalProfile | null = professionalProfile(a.agentId)): AssignmentReadiness {
  const acceptance = list(a.acceptance);
  const deliverables = list(a.deliverables);
  const tools = list(a.allowedTools);
  const why = profile?.objectives.length
    ? profile.objectives.map((o) => `${o.id} ${o.title}`).join("; ")
    : profile?.scope === FOUNDER_OFFICE
      ? "Serves the founder's private objectives (founder office)."
      : null;
  const answers: ReadinessAnswer[] = [
    { question: QUESTIONS[0], answer: clean(a.objective) || null },
    { question: QUESTIONS[1], answer: why },
    { question: QUESTIONS[2], answer: profile?.professions.length ? profile.professions.map((p) => p.name).join(", ") : null },
    { question: QUESTIONS[3], answer: tools.length ? `Tools: ${tools.join(", ")}. Budget $${a.maxCostUsd.toFixed(2)}.` : a.toolFree ? `No tools: the work uses none. Budget $${a.maxCostUsd.toFixed(2)}.` : null },
    { question: QUESTIONS[4], answer: `${nameOf(profile?.reportsTo ?? null)} receives ${deliverables.length ? deliverables.join(", ") : "the report"}; the mission coordinator consolidates it.` },
    { question: QUESTIONS[5], answer: tools.length ? `Only the tools above. Never: ${(profile?.limits ?? []).join("; ") || "anything outside them"}.` : a.toolFree ? `No tool and no model. Never: ${(profile?.limits ?? []).join("; ") || "anything else"}.` : null },
    { question: QUESTIONS[6], answer: acceptance.length ? acceptance.join("; ") : null },
    { question: QUESTIONS[7], answer: acceptance.length ? "Atlas re-checks the report against the acceptance criteria and evidence; a reviewer other than you, or Khaneil, verifies it. Your own claim of success is not verification." : null },
  ];
  const missing: string[] = [];
  if (!answers[0].answer) missing.push("The mission has no stated business outcome.");
  if (!profile) missing.push(`${a.agentId} has no professional profile (src/organization/staff.ts).`);
  if (!tools.length && !a.toolFree) missing.push(`${a.agentId} is granted no tool for "${a.work}".`);
  if (!acceptance.length) missing.push("The task has no acceptance criteria, so success can't be verified.");
  return { ready: missing.length === 0, answers, missing };
}

// ---- The brief -----------------------------------------------------------------------------------

const bullets = (xs: readonly string[], n: number) => xs.slice(0, n).map((x) => `- ${x}`).join("\n");

/**
 * The professional brief sent with a task (envelope.professional_brief). Written by Atlas, so it is
 * trusted instructions, unlike the mission's own text. Bounded to MAX_BRIEF_CHARS.
 */
export function professionalBrief(a: Assignment, profile: ProfessionalProfile | null = professionalProfile(a.agentId)): string | null {
  if (!profile) return null;
  const main = profile.professions[0];
  const parts = [
    `You are ${profile.name}, ${profile.title} at ${COMPANY.name}${profile.function ? `, ${profile.function.name}` : ", founder office (private scope)"}. You report to ${nameOf(profile.reportsTo)}.`,
    `Professional standard: work as a competent ${main?.name.toLowerCase() ?? "professional"} would. ${main?.description ?? ""}`.trim(),
    profile.objectives.length ? `Company objectives this work serves (strategy ${STRATEGY_VERSION}):\n${bullets(profile.objectives.map((o) => `${o.id} ${o.title}`), 4)}` : "",
    main ? `Apply this knowledge where it is relevant:\n${bullets(profile.professions.flatMap((p) => p.knowledge), 6)}` : "",
    main ? `Method:\n${bullets(main.method, 6)}` : "",
    main ? `Before you finish, check:\n${bullets([...main.judgment, EVIDENCE_RULE], 4)}` : "",
    `Decide only: ${profile.decides.join("; ")}. Never: ${profile.limits.join("; ") || "act outside your granted tools"}.`,
    `Stop and escalate instead of acting when:\n${bullets(profile.escalateWhen, 4)}`,
    "A finished task is not a finished business objective: report what changed for the business, what is still unknown, and recommend continuing, changing or stopping when the evidence says so. Optimize for evidence-backed judgment, not for agreement.",
  ].filter(Boolean);
  let text = parts.join("\n\n");
  if (text.length > MAX_BRIEF_CHARS) text = `${text.slice(0, MAX_BRIEF_CHARS - 1)}…`;
  return text;
}

/** Every profile, for views and reports. */
export const allProfiles = (): ProfessionalProfile[] => Object.keys(STAFF).map(professionalProfile).filter((p): p is ProfessionalProfile => !!p);

/** Agents in a function (primary scope). */
export const membersOf = (fnId: string): string[] => Object.entries(STAFF).filter(([, r]) => r.scope === fnId).map(([id]) => id);

export { FUNCTIONS };
