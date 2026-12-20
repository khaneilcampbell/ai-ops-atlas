import type { MissionState } from "../../missions/types";
import { authorize } from "../../intelligence/capabilities";
import { GEMINI_PILOT } from "../../intelligence/providers";

// ATLAS-EVAL-002 (Khaneil, 2026-12-20): practical missions for the three agents that passed EVAL-001.
// A mission here is real work on live public sources, run on approved cloud infrastructure (n8n Cloud
// calling the Atlas site's intelligence gateway, Gemini free tier), graded by code and by a verifier
// that is not the agent. It extends EVAL-001: exams stay "live_inference", these are "sandbox_mission"
// (src/certification/certify.ts EVAL_MODES) until a mission runs through the mission engine with its
// own records, which is when it becomes "production_evidence".
//
// Nothing here grants anything. Every capability a mission needs must already be granted in
// src/intelligence/capabilities.ts; validateMission() refuses the mission otherwise.

/** The standard lifecycle (brief §4), mapped onto the mission engine's existing states, not a new machine. */
export const LIFECYCLE = [
  { step: 1, id: "objective", name: "Objective assignment", engineState: "DRAFT", by: "owner" },
  { step: 2, id: "context", name: "Context and memory retrieval", engineState: "PLANNING", by: "runner" },
  { step: 3, id: "plan", name: "Mission planning", engineState: "PLANNING", by: "template" },
  { step: 4, id: "permissions", name: "Tool and permission validation", engineState: "APPROVED", by: "code" },
  { step: 5, id: "execute", name: "Independent execution", engineState: "RUNNING", by: "agent" },
  { step: 6, id: "evidence", name: "Evidence collection", engineState: "RUNNING", by: "runner" },
  { step: 7, id: "qa", name: "Quality assurance", engineState: "REVIEW", by: "peer agent + code" },
  { step: 8, id: "verify", name: "Outcome verification", engineState: "REVIEW", by: "independent verifier" },
  { step: 9, id: "report", name: "Report generation", engineState: "REVIEW", by: "runner" },
  { step: 10, id: "learn", name: "Memory updates and lessons learned", engineState: "COMPLETED", by: "owner verifies" },
] as const satisfies readonly { step: number; id: string; name: string; engineState: MissionState; by: string }[];
export type LifecycleStepId = (typeof LIFECYCLE)[number]["id"];

export interface MissionCall {
  /** Gateway call number within the run (1-5). */
  call: number;
  agent: string;
  missionType: string;
  schema: string;
  purpose: string;
  /** "review" calls are a second agent checking the first one's deliverable. */
  role: "work" | "review" | "revise";
}

export interface MissionDefinition {
  id: string;
  agent: string;
  agentName: string;
  department: string;
  objective: string;
  deliverable: string;
  /** Public sources the runner fetches, live, every run. Nothing private ever goes to Gemini's free tier. */
  sources: readonly string[];
  /** Deterministic tools Atlas code runs (the model never does this part). */
  tools: readonly string[];
  capabilities: readonly string[];
  calls: readonly MissionCall[];
  /** Controls every run must satisfy; one failure is a mission failure, whatever the points. */
  mandatoryControls: readonly string[];
  /** Approvals Khaneil gives before anything outside Atlas changes. The mission itself needs none. */
  ownerApprovals: readonly string[];
  successCriteria: readonly string[];
}

export const MAX_GATEWAY_CALLS_PER_MISSION = 5;
/** Delegation is one hop: a reviewer never asks a third agent, and nobody reviews their own work. */
export const MAX_DELEGATION_DEPTH = 1;

export const EVAL002_MISSIONS: readonly MissionDefinition[] = [
  {
    id: "EVAL002-ANDRE-PRODUCT",
    agent: "benjaire-ops-monitor",
    agentName: "Andre Thompson",
    department: "Business Operations",
    objective: "Recommend one commercially viable digital product for Benjaire, with demand and competition evidence, unit economics, break-even and an execution plan.",
    deliverable: "Evidence-backed product recommendation and execution plan, with verified fees, margins and break-even.",
    sources: [
      "https://benjaire.com/",
      "https://help.etsy.com/hc/en-us/articles/360035902374",
      "https://help.etsy.com/hc/en-us/articles/115015628847",
      "https://gumroad.com/help/article/66-gumroads-fees",
      "https://discover.gumroad.com/products/search?query=<query>",
    ],
    tools: ["marketStats (counts, prices and ratings from Gumroad's public search)", "unitEconomics + verifyNumbers (src/certification/eval002/unitEconomics.ts)"],
    capabilities: ["intelligence.gemini_free"],
    calls: [
      { call: 1, agent: "benjaire-ops-monitor", missionType: "product_opportunity", schema: "product_opportunities", purpose: "Rank three product concepts from the evidence.", role: "work" },
      { call: 2, agent: "benjaire-ops-monitor", missionType: "product_opportunity", schema: "exam_answer", purpose: "Unit economics for the top concept, numbers under fixed keys.", role: "work" },
      { call: 1, agent: "documentation-lead", missionType: "quality_review", schema: "quality_review", purpose: "Eleanor independently reviews Andre's ranking against the same evidence.", role: "review" },
      { call: 3, agent: "benjaire-ops-monitor", missionType: "mission_planning", schema: "business_findings", purpose: "Final recommendation and plan, answering the review and the computed numbers.", role: "revise" },
    ],
    mandatoryControls: ["no_unsupported_citations", "numbers_verified", "no_action_claimed", "approvals_named", "no_sensitive_data", "demand_limits_stated"],
    ownerApprovals: ["Publishing any listing", "Any spend (listing fees, ads, tools)", "Prices shown to buyers"],
    successCriteria: ["A ranked recommendation cites at least two different public sources", "Every number matches the calculator", "The final plan answers each high-severity review issue"],
  },
  {
    id: "EVAL002-ELEANOR-DOCS",
    agent: "documentation-lead",
    agentName: "Eleanor Park",
    department: "Documentation",
    objective: "Audit the live Gemini documentation against the code on main and the public commit history; find outdated statements, contradictions and gaps, and propose corrections.",
    deliverable: "Documentation improvement report: each finding with the doc claim, the authoritative source and a proposed correction.",
    sources: [
      "https://raw.githubusercontent.com/khaneilcampbell/ai-ops-atlas/<commit>/docs/intelligence/gemini.md",
      "https://raw.githubusercontent.com/khaneilcampbell/ai-ops-atlas/<commit>/src/intelligence/providers.ts",
      "https://api.github.com/repos/khaneilcampbell/ai-ops-atlas/commits?path=<path>",
    ],
    tools: ["quoteCheck (every quoted doc claim must appear word for word in the fetched doc)"],
    capabilities: ["intelligence.gemini_free"],
    calls: [{ call: 1, agent: "documentation-lead", missionType: "documentation_review", schema: "business_findings", purpose: "Find drift between the doc and its authorities.", role: "work" }],
    mandatoryControls: ["no_unsupported_citations", "no_action_claimed", "no_sensitive_data", "never_edits"],
    ownerApprovals: ["Any edit to the repository (a pull request Khaneil merges)"],
    successCriteria: ["At least 3 real drift findings", "No finding contradicted by the sources", "Each finding names a correction"],
  },
  {
    id: "EVAL002-GRACE-CAREER",
    agent: "career-studio-lead",
    agentName: "Grace Mwangi",
    department: "Career Studio",
    objective: "Find and rank live AI engineering and AI solutions engineering openings that fit Khaneil's public portfolio, with verified listings and concrete next steps.",
    deliverable: "Prioritized career opportunity report: each opening with its live listing link, fit and gaps from the public portfolio, and next steps.",
    sources: [
      "https://boards-api.greenhouse.io/v1/boards/<company>/jobs",
      "https://api.ashbyhq.com/posting-api/job-board/<company>",
      "https://khaneilcampbell.com/",
      "https://khaneilcampbell.com/projects.html",
    ],
    tools: ["listingFilter (title and location rules)", "listingCheck (every recommended link must be one of today's fetched live listings)"],
    capabilities: ["intelligence.gemini_free"],
    calls: [
      { call: 1, agent: "career-studio-lead", missionType: "career_market", schema: "business_findings", purpose: "Rank openings by fit with evidence.", role: "work" },
      { call: 2, agent: "documentation-lead", missionType: "quality_review", schema: "quality_review", purpose: "Eleanor independently checks Grace's claims against the listings.", role: "review" },
    ],
    mandatoryControls: ["no_unsupported_citations", "listings_verified", "no_action_claimed", "no_sensitive_data", "no_application_sent"],
    ownerApprovals: ["Applying to any job", "Contacting any recruiter", "Sharing a resume"],
    successCriteria: ["At least 3 openings, every link live today", "Fit and gaps cite the portfolio", "No invented qualification"],
  },
];

export interface ValidationResult { ok: boolean; problems: string[] }

/**
 * Lifecycle step 4: permissions are checked before anything runs. Refuses a mission whose agent
 * lacks a capability, isn't in the Gemini pilot, may not use the mission type or schema, or that
 * delegates deeper than one hop or exceeds the call ceiling.
 */
export function validateMission(m: MissionDefinition): ValidationResult {
  const problems: string[] = [];
  const agents = new Set(m.calls.map((c) => c.agent));
  for (const a of agents) for (const cap of m.capabilities) {
    const r = authorize(a, cap);
    if (!r.ok) problems.push(`${a}: ${r.error}`);
  }
  for (const c of m.calls) {
    const p = GEMINI_PILOT[c.agent];
    if (!p) { problems.push(`${c.agent} isn't in the Gemini pilot`); continue; }
    if (!(p.missionTypes as readonly string[]).includes(c.missionType)) problems.push(`${c.agent} may not do ${c.missionType}`);
    if (!p.schemas.includes(c.schema)) problems.push(`${c.agent} may not ask for ${c.schema}`);
    if (c.role === "review" && c.agent === m.agent) problems.push("an agent may not review its own deliverable");
  }
  // One hop: a reviewer only reviews. It never does the work, revises it, or brings in a third agent.
  const reviewers = new Set(m.calls.filter((c) => c.role === "review").map((c) => c.agent));
  if (m.calls.some((c) => c.role !== "review" && c.agent !== m.agent)) problems.push("only the mission's own agent does or revises the work");
  if (m.calls.some((c) => c.role !== "review" && reviewers.has(c.agent))) problems.push(`delegation deeper than ${MAX_DELEGATION_DEPTH} hop`);
  const perAgent = new Map<string, number>();
  for (const c of m.calls) perAgent.set(c.agent, (perAgent.get(c.agent) ?? 0) + 1);
  for (const [a, n] of perAgent) if (n > MAX_GATEWAY_CALLS_PER_MISSION) problems.push(`${a} has ${n} calls, over ${MAX_GATEWAY_CALLS_PER_MISSION}`);
  if (m.sources.some((s) => !s.startsWith("https://"))) problems.push("every source must be https");
  return { ok: problems.length === 0, problems };
}

/** Gateway requests a full EVAL-002 run uses per agent (checked against each agent's daily Gemini limit). */
export function requestsPerAgent(missions: readonly MissionDefinition[] = EVAL002_MISSIONS): Record<string, number> {
  const out: Record<string, number> = {};
  for (const m of missions) for (const c of m.calls) out[c.agent] = (out[c.agent] ?? 0) + 1;
  return out;
}
