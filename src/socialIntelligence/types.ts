import type { AccessCategory, Area } from "../data/records";
import type { DepartmentId } from "../missions/types";

/**
 * Atlas Social Intelligence: the domain model (Phase 1).
 *
 * The engine turns Living City encounters (meetups, city events, agents finishing work) into knowledge exchange
 * between agents, but only when there is something worth exchanging. It is plain TypeScript with no React, no map
 * and no timers, so the same rules run in the app, in a server route or in a test, whether or not the map is open.
 *
 * Four levels, cheapest first:
 *   0 lifestyle   greetings, walking and sitting together. Deterministic, no model, no knowledge moves.
 *   1 exchange    verified knowledge references move between authorized agents. Database rules, no model.
 *   2 discussion  a bounded synthesis by an economical model. OFF until the Anthropic budget is raised.
 *   3 deep        multi-perspective reasoning on a capable model for high-value problems. OFF, as above.
 *
 * Nothing here authorizes work: a session can only PROPOSE a task, and every proposal waits for Khaneil.
 */

export type IntelligenceLevel = 0 | 1 | 2 | 3;
export const LEVEL_LABEL: Record<IntelligenceLevel, string> = {
  0: "Lifestyle (simulated)",
  1: "Knowledge exchange",
  2: "Intelligent discussion",
  3: "Deep collaboration",
};
/** How each level is produced, in words the Center shows beside every session. */
export const LEVEL_BASIS: Record<IntelligenceLevel, string> = {
  0: "Simulated social time: no knowledge moved, no model called",
  1: "Deterministic transfer of verified knowledge references: no model called",
  2: "Model-generated discussion (economical model, bounded)",
  3: "Model-generated collaboration (capable model, bounded)",
};

/** What started an encounter. Location is context, never a requirement. */
export type TriggerKind =
  | "meetup" // friends meeting at a spot (Living City step 5)
  | "event" // a City Events Manager gathering (step 7)
  | "seated_together" // agents sitting at the same spot
  | "work_completed" // an agent finished significant work (a run with findings)
  | "discovery" // new verified research landed in memory
  | "problem" // an unresolved problem was recorded
  | "opportunity" // a new opportunity signal
  | "review"; // the weekly collective review at the arena

export type CityLocation = "cafe" | "commons" | "marketplace" | "marina" | "residence" | "arena" | "office" | "anywhere";
export const LOCATION_LABEL: Record<CityLocation, string> = {
  cafe: "Community Pavilion & Café",
  commons: "Atlas Commons",
  marketplace: "Product Marketplace",
  marina: "Marina",
  residence: "Team Residence Towers",
  arena: "Atlas Commons Arena",
  office: "At work",
  anywhere: "Anywhere (no meeting needed)",
};

/** One thing that might start an intelligence session. Delivered at least once, so `id` makes it idempotent. */
export interface EncounterEvent {
  id: string;
  kind: TriggerKind;
  /** Persona ids (src/registry/identity.ts). */
  participants: string[];
  location: CityLocation;
  at: number;
  /** "Eleanor's meetup at the café". */
  title: string;
  /** Set when a session's own output raised this event. Such events never start another session (no recursion). */
  fromSession?: string;
  /** Set for clearly labelled demonstration data. */
  fixture?: boolean;
}

export type InteractionType =
  | "knowledge_sharing"
  | "research_discussion"
  | "problem_solving"
  | "brainstorming"
  | "technical_collaboration"
  | "opportunity_discovery"
  | "mentorship"
  | "peer_review"
  | "strategic_discussion"
  | "lessons_learned"
  | "assistance_request"
  | "knowledge_validation";
export const INTERACTION_LABEL: Record<InteractionType, string> = {
  knowledge_sharing: "Knowledge sharing",
  research_discussion: "Research discussion",
  problem_solving: "Problem-solving",
  brainstorming: "Brainstorming",
  technical_collaboration: "Technical collaboration",
  opportunity_discovery: "Opportunity discovery",
  mentorship: "Mentorship",
  peer_review: "Peer review",
  strategic_discussion: "Strategic discussion",
  lessons_learned: "Lessons learned",
  assistance_request: "Request for assistance",
  knowledge_validation: "Knowledge validation",
};

/** Khaneil's four goal areas. They map onto atlas.goals domains and the memory areas. */
export type GoalArea = "personal" | "professional" | "benjaire" | "atlas";
export const GOAL_AREA_LABEL: Record<GoalArea, string> = {
  personal: "Personal operations",
  professional: "Professional development",
  benjaire: "Benjaire",
  atlas: "Atlas development",
};
/** Memory area (atlas.memory_items.area) each goal area reads from. */
export const GOAL_AREA_MEMORY: Record<GoalArea, Area> = { personal: "life", professional: "career", benjaire: "business", atlas: "projects" };

/** A goal an agent is cleared to know about (from atlas.goals, or a local draft). */
export interface GoalRef {
  id: string;
  code?: string;
  title: string;
  area: GoalArea;
  /** Words that tie knowledge to this goal ("portfolio", "case study"). */
  keywords: string[];
}

/**
 * The kind of claim a knowledge item makes. Kept apart so an agent never treats a hypothesis or another agent's
 * generated statement as an established fact.
 */
export type ClaimKind = "fact" | "observation" | "hypothesis" | "recommendation" | "simulated";
export const CLAIM_LABEL: Record<ClaimKind, string> = {
  fact: "Verified fact",
  observation: "Observation",
  hypothesis: "Hypothesis",
  recommendation: "Recommendation",
  simulated: "Simulated",
};

export type Verification = "unverified" | "verified" | "disputed";

/** A source an item rests on: a pointer to the authoritative artifact, never a copy of it. */
export interface SourceRef {
  kind: "run" | "task" | "decision" | "document" | "repository" | "library" | "external" | "session";
  ref: string;
  url?: string;
}

/**
 * A knowledge item. It is atlas.memory_items (migration 0003) plus the fields 0011 proposes (claim, confidence,
 * goals, related, department, review date): see docs/social-intelligence/data-model.md. The summary is at most a few
 * sentences; the full report stays where it was published and `sources` points to it.
 */
export interface KnowledgeItem {
  id: string;
  title: string;
  summary: string;
  claim: ClaimKind;
  /** 0 to 1, from fixed rules (verification, sources, age), never a model's self-rating. */
  confidence: number;
  verification: Verification;
  originAgent: string;
  department: DepartmentId | null;
  area: Area;
  sensitivity: AccessCategory;
  /** Null: every agent cleared for the area. Set: only that agent (and Khaneil). */
  ownerOnly: string | null;
  sources: SourceRef[];
  runId?: string | null;
  projects: string[];
  goals: string[];
  tags: string[];
  related: string[];
  createdAt: number;
  updatedAt: number;
  reviewAt?: number | null;
  /** Set when Khaneil revoked or retired it. Revoked items never move again. */
  retiredAt?: number | null;
  fixture?: boolean;
}

/** An agent as the engine sees it: who it is, what it knows about, what it may read, and how busy it is. */
export interface IntelligenceParticipant {
  id: string;
  name: string;
  department: DepartmentId | null;
  /** What it is good at, in short phrases ("website analysis", "career strategy"). */
  expertise: string[];
  /** Goal areas it works for. */
  goalAreas: GoalArea[];
  /** Memory areas its key may read (server/data/policy.ts). */
  areas: Area[];
  /** Document categories it may see. "restricted" never reaches an agent. */
  clearance: AccessCategory[];
  /** Real work assigned now: running or queued. Optional social intelligence yields to it. */
  busy: boolean;
  /** Mission autonomy level (1 read and recommend, 2 internal work, 3 outside changes inside limits). */
  autonomy: 1 | 2 | 3;
}

export type SessionStatus = "skipped" | "planned" | "running" | "completed" | "yielded" | "cancelled" | "failed";
export const SESSION_STATUS_LABEL: Record<SessionStatus, string> = {
  skipped: "Socialized only",
  planned: "Planned",
  running: "In session",
  completed: "Completed",
  yielded: "Yielded to work",
  cancelled: "Cancelled",
  failed: "Failed",
};

/** One knowledge reference handed from one agent to another. The item itself is not copied. */
export interface KnowledgeTransfer {
  itemId: string;
  from: string;
  to: string;
  fingerprint: string;
  claim: ClaimKind;
  title: string;
}

export interface SessionOutcome {
  insights: string[];
  transfers: KnowledgeTransfer[];
  opportunities: string[];
  problems: string[];
  recommendations: string[];
  proposals: string[];
  goals: string[];
  disagreements: string[];
  followUps: string[];
}

export interface SessionCost {
  inputTokens: number;
  outputTokens: number;
  usd: number;
  /** "none" for levels 0 and 1. "estimated" from tokens and the price list; "measured" when the provider says. */
  basis: "none" | "estimated" | "measured";
  model: string | null;
}

export interface IntelligenceSession {
  id: string;
  eventId: string;
  fingerprint: string;
  level: IntelligenceLevel;
  type: InteractionType;
  objective: string;
  participants: string[];
  location: CityLocation;
  title: string;
  status: SessionStatus;
  /** Why the engine chose this level, or why it only socialized. Plain words. */
  reasons: string[];
  goals: string[];
  /** Source references the session was allowed to use. Outputs may cite only these. */
  context: SourceRef[];
  maxTurns: number;
  turns: number;
  tokenBudget: number;
  usdBudget: number;
  outcome: SessionOutcome;
  cost: SessionCost;
  startedAt: number;
  endedAt: number | null;
  /** Why it stopped early ("Nina was called to real work"). */
  stopReason?: string;
  fixture?: boolean;
}

export const EMPTY_OUTCOME: SessionOutcome = { insights: [], transfers: [], opportunities: [], problems: [], recommendations: [], proposals: [], goals: [], disagreements: [], followUps: [] };
export const NO_COST: SessionCost = { inputTokens: 0, outputTokens: 0, usd: 0, basis: "none", model: null };

export type OpportunityKind =
  | "business"
  | "product"
  | "workflow"
  | "research"
  | "career"
  | "infrastructure"
  | "security"
  | "automation";

/** How sure Atlas is about an opportunity. Only Khaneil moves one to "accepted". */
export type OpportunityStatus = "hypothesis" | "evidence_backed" | "accepted" | "dismissed" | "archived";
export const OPPORTUNITY_STATUS_LABEL: Record<OpportunityStatus, string> = {
  hypothesis: "Hypothesis (unverified evidence)",
  evidence_backed: "Evidence-backed, awaiting review",
  accepted: "Accepted by Khaneil",
  dismissed: "Dismissed",
  archived: "Archived",
};

export interface OpportunityScore {
  alignment: number;
  evidence: number;
  impact: number;
  feasibility: number;
  /** 0 cheap to 1 expensive (lower is better). */
  cost: number;
  /** 0 safe to 1 risky (lower is better). */
  risk: number;
  novelty: number;
  /** 0 none to 1 Khaneil does most of it. */
  humanInvolvement: number;
  /** Overall rank, 0 to 1. */
  total: number;
}

export interface Opportunity {
  id: string;
  fingerprint: string;
  kind: OpportunityKind;
  title: string;
  summary: string;
  evidence: string[];
  contributors: string[];
  departments: DepartmentId[];
  goals: string[];
  status: OpportunityStatus;
  score: OpportunityScore;
  nextActions: string[];
  sessionId: string | null;
  /** Who wrote the words: fixed rules (level 1) or a model (levels 2 and 3). Model text is never a verified fact. */
  origin: "rules" | "model";
  createdAt: number;
  fixture?: boolean;
}

export type Priority = "low" | "normal" | "high";
export type Effort = "small" | "medium" | "large";
export type RiskLevel = "low" | "medium" | "high";

/** A task the engine proposes for the Task Center. Always waits for Khaneil. */
export interface TaskProposal {
  id: string;
  /** atlas.tasks.dedupe_key: one open proposal per opportunity, however often the agents talk about it. */
  dedupeKey: string;
  objective: string;
  sessionId: string | null;
  opportunityId: string;
  evidence: string[];
  responsible: string;
  collaborators: string[];
  expectedOutcome: string;
  priority: Priority;
  effort: Effort;
  risk: RiskLevel;
  /** Always true. `approvalReasons` says what in it needs Khaneil beyond the default. */
  requiresApproval: true;
  approvalReasons: string[];
  goals: string[];
  createdAt: number;
  fixture?: boolean;
}

/** A pointer written into an agent's memory after a session: what it learned or contributed, by reference. */
export interface MemoryUpdate {
  agentId: string;
  kind: "learned" | "contributed" | "social";
  itemId: string | null;
  sessionId: string;
  note: string;
}
