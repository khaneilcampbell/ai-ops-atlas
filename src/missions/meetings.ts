import { department, workKind } from "./departments";
import { EXECUTIVE_OWNER, MISSION_COORDINATOR, MISSION_LIMITS, type DepartmentId, type MissionPlan, type MissionTaskPlan, type MissionTaskView, type MissionView, type CardMission } from "./types";

// Strategy meetings (Intelligent Command Center, Phase 6). A meeting is a mission template with a
// fixed shape, so it runs through the same orchestrator, approvals, budgets and audit as any mission:
//
//   1. Brief: the coordinator gathers context and sets the agenda (local, no model, no cost).
//   2. Findings: each participant analyses its own agenda item, in parallel, with evidence.
//   3. Peer review: reviewers check named findings, after every finding is in, so they see their peers.
//   4. Decision-support report: the coordinator consolidates verified results (local, no model).
//
// That is at most three working rounds. A review can send work back at most MISSION_LIMITS.maxRevisions
// times before the mission stops for Khaneil, and every task has its cost cap and lease. Agents never
// talk to each other freely, so there is no conversation that can loop. Khaneil approves the plan
// before anything runs and holds every decision the meeting recommends.

export const MEETING_TYPES = ["strategy", "business", "product", "engineering", "incident", "organization", "agents", "town-hall"] as const;
export type MeetingType = (typeof MEETING_TYPES)[number];

export interface MeetingItem {
  /** The work kind (departments.ts) that answers this agenda item. Its lead takes part. */
  work: string;
  title: string;
  acceptance: string;
}

export interface MeetingReview {
  work: string;
  title: string;
  /** Which agenda item's findings it reviews (its work kind). */
  reviews: string;
}

export interface MeetingDefinition {
  type: MeetingType;
  template: string;
  label: string;
  objective: string;
  /** Words used to pull relevant knowledge for the brief. */
  knowledge: string;
  items: MeetingItem[];
  reviews: MeetingReview[];
  /** Outputs the meeting must produce, in plain words. */
  outputs: string[];
}

/** Outputs every meeting files to the Output Library through the mission report. */
export const MEETING_OUTPUTS = ["Executive summary", "Meeting minutes (the mission's own event history)", "Each participant's findings, attributed", "Decision matrix and recommended actions", "Risk register"];

export const MEETINGS: readonly MeetingDefinition[] = [
  {
    type: "strategy",
    template: "MEETING-001",
    label: "Executive strategy meeting",
    objective: "Review Benjaire and Atlas strategy: market position, commercial direction and operating health, and recommend priorities.",
    knowledge: "strategy priorities market commercial",
    items: [
      { work: "commercial.strategy", title: "Commercial strategy and priorities", acceptance: "Options with trade-offs, each traced to evidence" },
      { work: "research.market", title: "Market position and opportunities", acceptance: "Dated, linked demand signals" },
      { work: "monitor.health", title: "Operating health of Atlas and its agents", acceptance: "Health facts from Atlas records only" },
    ],
    reviews: [{ work: "review.reliability", title: "Check the operating health findings", reviews: "monitor.health" }],
    outputs: ["Recommended priorities", "Decision matrix"],
  },
  {
    type: "business",
    template: "MEETING-002",
    label: "Business performance review",
    objective: "Review Benjaire's sales, customer feedback and pricing, and recommend what to change.",
    knowledge: "sales revenue customers pricing feedback",
    items: [
      { work: "commercial.metrics", title: "Sales and performance metrics", acceptance: "Figures from connected records only, with dates" },
      { work: "research.customer_feedback", title: "Customer feedback themes", acceptance: "Themes traced to real inquiries" },
      { work: "commercial.pricing", title: "Pricing review", acceptance: "Recommendation with the evidence it rests on" },
    ],
    reviews: [],
    outputs: ["Performance summary", "Recommended changes"],
  },
  {
    type: "product",
    template: "MEETING-003",
    label: "Product opportunity evaluation",
    objective: "Evaluate a product opportunity for Benjaire: demand, competitors, customer needs and technical feasibility.",
    knowledge: "product opportunity demand competitors feasibility",
    items: [
      { work: "research.market", title: "Demand for the opportunity", acceptance: "Dated, linked demand signals" },
      { work: "research.competitors", title: "Competitors and positioning", acceptance: "Who sells it, at what price, with sources" },
      { work: "requirements.customer", title: "Customer needs", acceptance: "Pain points traced to evidence" },
      { work: "engineering.feasibility", title: "Technical feasibility", acceptance: "Verdict with risks and effort" },
    ],
    reviews: [],
    outputs: ["Go or no-go recommendation", "Decision matrix"],
  },
  {
    type: "engineering",
    template: "MEETING-004",
    label: "Engineering planning meeting",
    objective: "Plan the next engineering work for Atlas: feasibility, architecture and the quality and security checks it needs.",
    knowledge: "engineering architecture quality security",
    items: [
      { work: "engineering.feasibility", title: "Feasibility and effort", acceptance: "Verdict with risks, effort and what it reuses" },
      { work: "engineering.architecture", title: "Proposed architecture", acceptance: "Components, data flow, security boundaries, cost" },
    ],
    reviews: [
      { work: "review.code_quality", title: "Quality review of the proposal", reviews: "engineering.architecture" },
      { work: "review.security", title: "Security review of the proposal", reviews: "engineering.architecture" },
    ],
    outputs: ["Engineering plan", "Assigned responsibilities"],
  },
  {
    type: "incident",
    template: "MEETING-005",
    label: "Infrastructure incident review",
    objective: "Review recent Atlas incidents and failures: what happened, the impact, and how to prevent a repeat.",
    knowledge: "incident failure outage health",
    items: [{ work: "monitor.health", title: "What happened and its impact", acceptance: "Timeline from Atlas health and run records only" }],
    reviews: [
      { work: "review.reliability", title: "Reliability review of the incident", reviews: "monitor.health" },
      { work: "review.access", title: "Access and security check", reviews: "monitor.health" },
    ],
    outputs: ["Incident timeline", "Prevention actions"],
  },
  {
    type: "organization",
    template: "MEETING-006",
    label: "Organizational performance review",
    objective: "Review how Atlas's agents and workflows performed: health, delivery and commercial results.",
    knowledge: "agents workflows performance delivery",
    items: [
      { work: "monitor.health", title: "Agent and workflow health", acceptance: "Facts from Atlas records only" },
      { work: "commercial.metrics", title: "Commercial results", acceptance: "Figures from connected records only" },
    ],
    reviews: [{ work: "review.release_readiness", title: "Delivery and release review", reviews: "monitor.health" }],
    outputs: ["Performance summary", "Improvement actions"],
  },
  {
    type: "agents",
    template: "MEETING-007",
    label: "Agent improvement meeting",
    objective: "Find which agents fail or underperform and recommend improvements, for Khaneil to approve.",
    knowledge: "agent failure improvement lesson",
    items: [{ work: "monitor.health", title: "Agent failures and silences", acceptance: "Failures from Atlas records only" }],
    reviews: [
      { work: "review.reliability", title: "Reliability review", reviews: "monitor.health" },
      { work: "review.access", title: "Permissions review", reviews: "monitor.health" },
    ],
    outputs: ["Improvement proposals (unverified until Khaneil reviews them)"],
  },
  {
    type: "town-hall",
    template: "MEETING-008",
    label: "Town hall",
    objective: "Share where Atlas stands: missions, results and what comes next. Information only, no analysis.",
    knowledge: "status missions results",
    items: [],
    reviews: [],
    outputs: ["Status summary"],
  },
];

export const meetingByTemplate = (template: string | null | undefined) => MEETINGS.find((m) => m.template === template) ?? null;
export const isMeeting = (m: Pick<MissionView, "plan">) => !!meetingByTemplate(m.plan?.template);

const keyOf = (work: string) => work.replace(/[._]/g, "-");

/**
 * The mission plan for a meeting. `cost` and `deliverables` come from templates.ts (passed in so this
 * file has no import cycle with it).
 */
export function meetingPlan(def: MeetingDefinition, cost: Readonly<Record<string, number>>, deliverables: Readonly<Record<string, { work: string }>>): MissionPlan {
  const produced = (work: string) =>
    Object.entries(deliverables)
      .filter(([, d]) => d.work === work)
      .map(([id]) => id);
  const node = (t: Omit<MissionTaskPlan, "department" | "agentId" | "maxCostUsd" | "deliverables">): MissionTaskPlan => {
    const w = workKind(t.work)!;
    return { ...t, department: w.department, agentId: w.lead, deliverables: produced(t.work), maxCostUsd: cost[t.work] ?? 0 };
  };
  const tasks: MissionTaskPlan[] = [node({ key: "brief", title: `Brief: context and agenda for the ${def.label.toLowerCase()}`, kind: "work", work: "mission.plan", dependsOn: [], acceptance: ["Agenda, participants and relevant knowledge recorded"] })];
  for (const i of def.items) tasks.push(node({ key: keyOf(i.work), title: `Findings: ${i.title}`, kind: "work", work: i.work, dependsOn: ["brief"], acceptance: [i.acceptance, "Findings attributed to this agent, with sources"] }));
  const findings = def.items.map((i) => keyOf(i.work));
  for (const r of def.reviews) {
    const review = node({ key: `peer-${keyOf(r.work)}`, title: `Peer review: ${r.title}`, kind: "review", work: r.work, reviews: keyOf(r.reviews), dependsOn: findings, acceptance: ["Agreements, disagreements and open questions listed"] });
    tasks.push({ ...review, agentId: independentReviewer(r.work, r.reviews) });
  }
  const last = def.reviews.length ? def.reviews.map((r) => `peer-${keyOf(r.work)}`) : findings.length ? findings : ["brief"];
  tasks.push(node({ key: "decision-report", title: "Decision-support report", kind: "report", work: "mission.report", dependsOn: last, acceptance: ["Summary, recommendations, decision matrix and risks, each attributed to its source"] }));
  const total = Math.round(tasks.reduce((s, t) => s + t.maxCostUsd, 0) * 100) / 100;
  const departments = [...new Set(tasks.map((t) => t.department))] as DepartmentId[];
  return {
    schema: "atlas-mission-plan/1",
    template: def.template,
    summary: `${def.label}: ${def.items.length} participant${def.items.length === 1 ? "" : "s"} give findings in parallel${def.reviews.length ? `, ${def.reviews.length} peer review${def.reviews.length === 1 ? "" : "s"} follow` : ""}, then ${MISSION_COORDINATOR} consolidates a decision-support report for ${EXECUTIVE_OWNER}. At most three working rounds; nothing is decided or done without ${EXECUTIVE_OWNER}.`,
    departments,
    tasks,
    successCriteria: ["Every finding is attributed to its agent and cites sources", "Recommendations are proposals until Khaneil approves them", "The meeting stays within its rounds and budget"],
    deliverables: [...new Set(tasks.flatMap((t) => t.deliverables))],
    estimatedCostUsd: total,
    risk: {
      level: "low",
      items: [
        { risk: "Agents talk past each other or loop", mitigation: "Fixed rounds: findings, one peer review, report. No free conversation; revisions are capped." },
        { risk: "Findings cite weak sources", mitigation: "Evidence is required and checked by Atlas before results count" },
        { risk: "A recommendation is acted on without approval", mitigation: "Follow-up tasks are created only by Khaneil and still need approval to run" },
      ],
    },
  };
}

/**
 * Who reviews: the review work's lead, unless that lead also did the work under review. Then another
 * lead of the reviewing department takes it, so a review is never an agent checking itself (Atlas
 * Intelligence Architecture 2.0, 2026-12-10). Falls back to the lead only if the department has no one else.
 */
export function independentReviewer(reviewWork: string, reviewedWork: string): string {
  const lead = workKind(reviewWork)!.lead;
  const maker = workKind(reviewedWork)?.lead;
  if (lead !== maker) return lead;
  const other = department(workKind(reviewWork)!.department)?.leads.find((l) => l.agentId !== maker);
  return other?.agentId ?? lead;
}

/** The meeting's budget: its cost caps rounded up, with a small margin, never above the mission limit. */
export const meetingBudget = (plan: MissionPlan) => Math.min(MISSION_LIMITS.maxMissionBudgetUsd, Math.max(1, Math.ceil((plan.estimatedCostUsd + 0.25) * 2) / 2));
/** Longest the meeting can take: three rounds of task leases plus the brief and report. */
export const meetingMaxMinutes = (def: MeetingDefinition) => ((def.items.length ? 1 : 0) + (def.reviews.length ? 1 : 0) + 2) * (MISSION_LIMITS.taskTimeoutSeconds / 60);

// ---- Strategy Center: what the room shows ---------------------------------------------------------

export type SeatStatus = "waiting" | "working" | "done" | "needs-attention" | "skipped";

export interface Seat {
  agentId: string;
  agentName: string;
  role: "facilitator" | "participant" | "reviewer";
  topic: string;
  status: SeatStatus;
  findings: string[];
  deliverables: string[];
}

export interface StrategyRoom {
  meeting: MeetingDefinition;
  missionId: string;
  code: string;
  state: MissionView["state"];
  dryRun: boolean;
  seats: Seat[];
  agenda: { title: string; status: SeatStatus }[];
  /** Findings handed in so far, attributed. */
  wall: { by: string; text: string }[];
  pendingApprovals: number;
  spentUsd: number;
  budgetUsd: number;
  /** The mission as the truth words read it (UX-003). */
  card: CardMission;
}

const SEAT_STATUS: Record<MissionTaskView["state"], SeatStatus> = {
  pending: "waiting",
  ready: "waiting",
  dispatching: "working",
  running: "working",
  awaiting_approval: "needs-attention",
  completed: "done",
  failed: "needs-attention",
  blocked: "needs-attention",
  skipped: "skipped",
  cancelled: "skipped",
};

/** The Strategy Center's state for a meeting mission, read only from the mission's own records. */
export function strategyRoom(m: MissionView): StrategyRoom | null {
  const meeting = meetingByTemplate(m.plan?.template);
  if (!meeting) return null;
  const seatOf = (t: MissionTaskView): Seat => ({
    agentId: t.agentId,
    agentName: t.agentName,
    role: t.kind === "review" ? "reviewer" : t.kind === "report" || t.work === "mission.plan" ? "facilitator" : "participant",
    topic: t.title,
    status: SEAT_STATUS[t.state],
    findings: t.findings,
    deliverables: t.deliverables,
  });
  const seats = m.tasks.map(seatOf);
  return {
    meeting,
    missionId: m.id,
    code: m.code,
    state: m.state,
    dryRun: m.mode === "dry_run",
    seats,
    agenda: m.tasks.map((t) => ({ title: t.title, status: SEAT_STATUS[t.state] })),
    wall: m.tasks.flatMap((t) => t.findings.map((text) => ({ by: t.agentName, text }))),
    pendingApprovals: m.progress.awaitingApproval + (m.state === "AWAITING_APPROVAL" ? 1 : 0),
    spentUsd: m.spentUsd,
    budgetUsd: m.budgetUsd,
    card: { id: m.id, code: m.code, title: m.title, state: m.state, goalId: m.goalId, createdAt: m.createdAt, progress: m.progress, budgetUsd: m.budgetUsd, spentUsd: m.spentUsd, mode: m.mode },
  };
}
