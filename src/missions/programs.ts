import type { MissionMode, MissionState } from "./types";
import { TEMPLATES } from "./templates";

// ATLAS-CONT-001 (Khaneil, 2026-12-20): continuous programs. A program is a standing line of work owned
// by an existing department and its existing agents. It never adds an agent, a grant, a queue or a
// scheduler: on each mission heartbeat (ops/mission-heartbeat, every 15 minutes, no model call) the
// planner below decides whether one program is due for its next mission, and the server files it
// through the ordinary createMission path (server/missions/programs.ts). That mission is planned,
// checked and then waits for Khaneil's approval exactly like one he typed himself; once approved it runs
// on the existing engine, runtime queue and adapters.
//
// Hard rules, in this order, decide; nothing is scored by a model:
//   program waiting on a named blocker -> paused
//   emergency stop on (or unreadable)  -> paused
//   one open mission per program       -> wait for it
//   Atlas-wide open-mission limit      -> paused
//   live switch / capability missing   -> paused
//   program's 7-day budget             -> paused
//   follow-up of an accepted mission   -> propose (before the rotation)
//   rotation entry past its interval   -> propose
//   otherwise                          -> wait until the next one is due
// One proposal per beat across all programs. Duplicates are impossible: each proposal carries a
// deterministic correlation id (unique in atlas.missions), so overlapping beats file it once.
//
// Honesty: a program whose work can't run for real yet is "waiting" with the exact blocker. It does not
// fill its slot with dry runs, because a dry run is a rehearsal with scripted answers and never counts as
// a result (docs/continuous-operations/README.md).

export const PROGRAM_IDS = [
  "operations-governance",
  "intelligence-research",
  "digital-manufacturing",
  "marketing-studio",
  "atlas-academy",
  "engineering-development",
] as const;
export type ProgramId = (typeof PROGRAM_IDS)[number];

/** What a rotation entry needs beyond the live switch. Read from live records, never assumed. */
export type ProgramCapability =
  /** An Oracle worker heartbeat inside the last 30 minutes (server/runtime/queue.ts workerOnline). */
  | "cloud_worker"
  /** The worker reports its CrewAI image and switch (metric crew_runtime = 1) and the site's ATLAS_CREW_RUNTIME is on. */
  | "crew_runtime";

export interface RotationEntry {
  template: string;
  mode: MissionMode;
  /** At most one mission from this entry per interval. */
  everyDays: number;
  needs: ProgramCapability[];
  /** Objective it serves, when the template's work is held to one (goal code in atlas.goals). */
  goalCode?: string;
}

export interface FollowUpRule {
  /** When a mission from this template is accepted (COMPLETED) ... */
  after: string;
  /** ... propose this template next, within the same program's limits. */
  next: string;
  mode: MissionMode;
  needs: ProgramCapability[];
  /** Why the follow-up is justified; shown on the proposal and in its first event. */
  why: string;
}

export interface ContinuousProgram {
  id: ProgramId;
  name: string;
  purpose: string;
  /** Lead agent (catalog id) and the agents its templates assign. No new identities. */
  lead: string;
  agents: string[];
  /** Strategic program it works for (src/strategy/programs.ts, atlas.programs). A continuous program is a
   *  department's operating cadence; the strategic program is the portfolio of goals it serves. */
  strategic: "PRG-001" | "PRG-002" | "PRG-003";
  /** Company objectives (OBJ-*, src/organization/company.ts) and Compass goals it advances. */
  serves: string[];
  deliverables: string[];
  /** What counts as evidence that the program advanced. */
  evidence: string;
  /** Live spend this program may plan in any 7 days, in US dollars. Dry runs count $0. */
  weeklyBudgetUsd: number;
  rotation: RotationEntry[];
  followUps: FollowUpRule[];
  /** Set when the program can't run real work yet: the exact reason, and who or what clears it. */
  waitingOn?: string;
}

export const CONTINUOUS_PROGRAMS: readonly ContinuousProgram[] = [
  {
    id: "operations-governance",
    strategic: "PRG-003",
    name: "Operations & Governance",
    purpose: "Check system health, execution reliability, security and resource use from Atlas's own records, on the cloud worker, with Khaneil's computers off.",
    lead: "benjaire-ops-monitor",
    agents: ["agent-operations-lead", "benjaire-ops-monitor", "soc-detection-lead"],
    serves: ["OBJ-04"],
    deliverables: ["operational-readiness", "ops-health-action-plan"],
    evidence: "A reported runtime job on the Oracle worker (atlas.runtime_jobs) and the report filed in the Library.",
    weeklyBudgetUsd: 1,
    rotation: [{ template: "CLOUD-001", mode: "live", everyDays: 7, needs: ["cloud_worker"] }],
    followUps: [
      {
        after: "CLOUD-001",
        next: "OPS-CREW-001",
        mode: "live",
        needs: ["cloud_worker", "crew_runtime"],
        why: "The readiness review named blockers; Andre and Connor turn them into a ranked action plan from the same records.",
      },
    ],
  },
  {
    id: "intelligence-research",
    strategic: "PRG-002",
    name: "Intelligence & Research",
    purpose: "Source-backed product and market research for Benjaire by Leila's six specialists, cited and checked before anyone acts on it.",
    lead: "benjaire-product-lab",
    agents: ["agent-operations-lead", "benjaire-product-lab"],
    serves: ["OBJ-02", "LS-003"],
    deliverables: ["product-intelligence-brief"],
    evidence: "A reported research.product_intelligence job whose citations passed the code checks, filed in the Library.",
    weeklyBudgetUsd: 1,
    rotation: [{ template: "PRODUCT-INTEL-001", mode: "live", everyDays: 7, needs: ["cloud_worker", "crew_runtime"] }],
    followUps: [],
  },
  {
    id: "digital-manufacturing",
    strategic: "PRG-002",
    name: "Digital Manufacturing",
    purpose: "Research, design and validate one original Benjaire digital product to the point of a reviewable listing, stopping before anything is published or sold.",
    lead: "benjaire-product-lab",
    agents: ["agent-operations-lead", "benjaire-product-lab", "benjaire-inquiry-manager", "benjaire-ops-monitor", "benjaire-shop-manager", "trade-desk", "commerce-operations-manager"],
    serves: ["OBJ-03", "LS-004"],
    deliverables: ["product-file-pdf", "listing-mockups", "launch-materials"],
    evidence: "Deliverables with a passed review in atlas.deliverable_reviews, and revenue only from Stripe records.",
    weeklyBudgetUsd: 0,
    rotation: [{ template: "PASSION-001", mode: "live", everyDays: 14, needs: [], goalCode: "LS-004" }],
    followUps: [],
    waitingOn: "PASSION-001 plans $3.50 and LS-004's approved budget is $3.00; Khaneil sets a budget for this program (and LS-004) before it proposes live work.",
  },
  {
    id: "marketing-studio",
    strategic: "PRG-002",
    name: "Marketing Studio",
    purpose: "Campaign plans, content calendars and draft promotional assets for approved products; nothing is posted without Khaneil.",
    lead: "benjaire-inquiry-manager",
    agents: ["benjaire-inquiry-manager", "benjaire-product-lab"],
    serves: ["OBJ-01"],
    deliverables: ["launch-materials"],
    evidence: "Draft assets filed in the Library and reviewed; publication only through an approved decision action.",
    weeklyBudgetUsd: 0,
    rotation: [],
    followUps: [],
    waitingOn: "The marketing mission template is groundwork on draft PR #783 (ATLAS-MKT-001); this program proposes work once it is on main.",
  },
  {
    id: "atlas-academy",
    strategic: "PRG-003",
    name: "Atlas Academy",
    purpose: "Close competency gaps through curated study, practice and graded exams (ATLAS-EVAL-001), recording only lessons that pass review.",
    lead: "agent-operations-lead",
    agents: ["agent-operations-lead", "benjaire-ops-monitor", "soc-detection-lead", "atlas-release-manager"],
    serves: ["OBJ-04"],
    deliverables: ["certification evidence"],
    evidence: "Graded exam rows (atlas.academy_assessments) and certification events; a lesson becomes trusted memory only after review.",
    weeklyBudgetUsd: 0,
    rotation: [],
    followUps: [],
    waitingOn: "Exams run from the n8n draft 'Atlas · EVAL-001 exam (Gemini)' by hand, by design, and share the Gemini free quota; scheduling them needs Khaneil's OK and a mission template.",
  },
  {
    id: "engineering-development",
    strategic: "PRG-003",
    name: "Engineering & Development",
    purpose: "Tested changes to Atlas, Benjaire and authorized repositories on isolated branches, proposed as pull requests and never merged by an agent.",
    lead: "development-hub-lead",
    agents: ["development-hub-lead", "atlas-release-manager", "soc-detection-lead"],
    serves: ["OBJ-04"],
    deliverables: ["prototype-evidence", "quality-review"],
    evidence: "A branch and draft pull request with green CI; merged only by Khaneil.",
    weeklyBudgetUsd: 0,
    rotation: [],
    followUps: [],
    waitingOn: "Engineering runs need ATLAS_ENGINEERING_ENABLED and a paid Anthropic API budget (the Claude Agent SDK runs on an API key, billed per token); both are Khaneil's call.",
  },
];

export const programOf = (id: string): ContinuousProgram | undefined => CONTINUOUS_PROGRAMS.find((p) => p.id === id);

/** Correlation id prefix that marks a mission as filed by a program. */
export const PROGRAM_PREFIX = "program-";

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;

/** Deterministic id for one rotation slot: same program, template and interval -> same id. */
export function rotationKey(program: ProgramId, template: string, everyDays: number, now: number): string {
  const slot = Math.floor(now / (everyDays * DAY_MS));
  return `${PROGRAM_PREFIX}${program}-${template.toLowerCase()}-r${everyDays}d${slot}`.slice(0, 120);
}

/** Deterministic id for the follow-up of one accepted mission. */
export function followUpKey(program: ProgramId, sourceCode: string, next: string): string {
  return `${PROGRAM_PREFIX}${program}-${next.toLowerCase()}-after-${sourceCode.toLowerCase()}`.slice(0, 120);
}

/** The program a correlation id belongs to, or null for a mission Khaneil filed himself. */
export function programOfCorrelation(correlationId: string): ProgramId | null {
  if (!correlationId.startsWith(PROGRAM_PREFIX)) return null;
  const rest = correlationId.slice(PROGRAM_PREFIX.length);
  return PROGRAM_IDS.find((id) => rest.startsWith(`${id}-`)) ?? null;
}

/** A mission as the planner sees it. */
export interface ProgramMission {
  code: string;
  template: string | null;
  state: MissionState;
  mode: MissionMode;
  budgetUsd: number;
  createdAt: number;
  correlationId: string;
}

export interface PlannerInput {
  now: number;
  /** Emergency stop reason while on (or unreadable), null when off. */
  stop: string | null;
  live: boolean;
  capabilities: ReadonlySet<ProgramCapability>;
  /** Missions not DRAFT/COMPLETED/FAILED/CANCELLED, Atlas-wide. */
  openMissions: number;
  maxOpenMissions: number;
  /** Recent missions (at least the last 30 days), any origin. */
  missions: readonly ProgramMission[];
  /** Goal code -> status, for rotation entries held to an objective. */
  goals: ReadonlyMap<string, { status: string }>;
}

export type ProgramDecision =
  | { program: ProgramId; kind: "propose"; template: string; mode: MissionMode; correlationId: string; reason: string; goalCode?: string; followUpOf?: string }
  | { program: ProgramId; kind: "wait"; reason: string }
  | { program: ProgramId; kind: "paused"; reason: string };

const OPEN: ReadonlySet<MissionState> = new Set(["PLANNING", "AWAITING_APPROVAL", "APPROVED", "RUNNING", "BLOCKED", "PAUSED", "REVIEW"]);

const budgetOf = (template: string, mode: MissionMode): number => (mode === "live" ? (TEMPLATES[template]?.budgetUsd ?? Infinity) : 0);

/** Decide every program's next step. Pure: the same input always gives the same answer. */
export function planPrograms(input: PlannerInput): ProgramDecision[] {
  const mine = (p: ContinuousProgram) => input.missions.filter((m) => programOfCorrelation(m.correlationId) === p.id);
  return CONTINUOUS_PROGRAMS.map((p): ProgramDecision => {
    if (p.waitingOn) return { program: p.id, kind: "paused", reason: p.waitingOn };
    if (input.stop) return { program: p.id, kind: "paused", reason: `Emergency stop: ${input.stop}` };
    const own = mine(p);
    const open = own.find((m) => OPEN.has(m.state));
    if (open) return { program: p.id, kind: "wait", reason: `${open.code} is ${open.state.toLowerCase().replace(/_/g, " ")}; a program runs one mission at a time.` };
    if (input.openMissions >= input.maxOpenMissions)
      return { program: p.id, kind: "paused", reason: `${input.openMissions} missions are open; Atlas allows ${input.maxOpenMissions}.` };
    const spent = own.filter((m) => m.mode === "live" && input.now - m.createdAt < WEEK_MS).reduce((a, m) => a + m.budgetUsd, 0);
    const blocked = (mode: MissionMode, needs: ProgramCapability[], template: string): string | null => {
      if (!TEMPLATES[template]) return `Template ${template} isn't in Atlas.`;
      if (mode === "live" && !input.live) return "Live missions are switched off (ATLAS_MISSIONS_LIVE).";
      const missing = needs.filter((n) => !input.capabilities.has(n));
      if (missing.length) return `Needs ${missing.map(capabilityLabel).join(" and ")}.`;
      const cost = budgetOf(template, mode);
      if (spent + cost > p.weeklyBudgetUsd)
        return `${template} plans $${cost.toFixed(2)}; this program has $${Math.max(0, p.weeklyBudgetUsd - spent).toFixed(2)} of its $${p.weeklyBudgetUsd.toFixed(2)} left for the next 7 days.`;
      return null;
    };
    const firstProblem: string[] = [];
    // Follow-ups of accepted missions in the last 14 days come first: they act on fresh evidence.
    for (const rule of p.followUps) {
      const sources = own.filter((m) => m.template === rule.after && m.state === "COMPLETED" && m.mode === "live" && input.now - m.createdAt < 2 * WEEK_MS);
      for (const s of sources) {
        const key = followUpKey(p.id, s.code, rule.next);
        if (input.missions.some((m) => m.correlationId === key)) continue;
        const why = blocked(rule.mode, rule.needs, rule.next);
        if (why) {
          firstProblem.push(`Follow-up ${rule.next} after ${s.code} waits: ${why}`);
          continue;
        }
        return { program: p.id, kind: "propose", template: rule.next, mode: rule.mode, correlationId: key, followUpOf: s.code, reason: `${rule.why} (after ${s.code} was accepted)` };
      }
    }
    let nextDue = Infinity;
    for (const r of p.rotation) {
      const key = rotationKey(p.id, r.template, r.everyDays, input.now);
      const last = Math.max(-Infinity, ...own.filter((m) => m.template === r.template).map((m) => m.createdAt));
      const due = Number.isFinite(last) ? last + r.everyDays * DAY_MS : input.now;
      if (input.missions.some((m) => m.correlationId === key) || due > input.now) {
        nextDue = Math.min(nextDue, Math.max(due, (Math.floor(input.now / (r.everyDays * DAY_MS)) + 1) * r.everyDays * DAY_MS));
        continue;
      }
      if (r.goalCode && input.goals.get(r.goalCode)?.status !== "active") {
        firstProblem.push(`${r.goalCode} isn't active.`);
        continue;
      }
      const why = blocked(r.mode, r.needs, r.template);
      if (why) {
        firstProblem.push(why);
        continue;
      }
      return {
        program: p.id,
        kind: "propose",
        template: r.template,
        mode: r.mode,
        correlationId: key,
        reason: `Every ${r.everyDays} days: ${p.name} is due for ${r.template}.`,
        ...(r.goalCode ? { goalCode: r.goalCode } : {}),
      };
    }
    if (firstProblem.length) return { program: p.id, kind: "paused", reason: firstProblem[0] };
    return {
      program: p.id,
      kind: "wait",
      reason: Number.isFinite(nextDue) ? `Next mission due ${new Date(nextDue).toISOString()}.` : "Nothing scheduled.",
    };
  });
}

/** The one proposal this beat may file, in program order (operations first), or null. */
export function nextProposal(decisions: readonly ProgramDecision[]): Extract<ProgramDecision, { kind: "propose" }> | null {
  return (decisions.find((d) => d.kind === "propose") as Extract<ProgramDecision, { kind: "propose" }> | undefined) ?? null;
}

export function capabilityLabel(c: ProgramCapability): string {
  return c === "cloud_worker" ? "the Oracle cloud worker online" : "the CrewAI runtime on the cloud worker";
}
