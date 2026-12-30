import { DEPARTMENTS, WORK_KINDS, department, withoutRolePhrases, workKind } from "./departments";
import {
  SENSITIVE_ACTIONS,
  sensitiveActionsIn,
  type SensitiveAction,
} from "./governance";
import { DELIVERABLES, TEMPLATES, WORK_COST } from "./templates";
import { noGoalLine, noGoalReason } from "../strategy/goalLink";
import {
  DEFAULT_MISSION_AUTONOMY,
  MISSION_COORDINATOR,
  MISSION_LIMITS,
  PRIORITIES,
  type DepartmentId,
  type MissionAutonomy,
  type MissionClassification,
  type MissionMode,
  type MissionPlan,
  type MissionRequest,
  type MissionTaskPlan,
  type Priority,
} from "./types";

// Yusuf Demir's mission planning (agent-operations-lead). Deterministic: the same objective always
// gives the same plan, and no model is called. Yusuf coordinates; departments do the work. He picks
// only the departments whose work the objective needs, orders them by plain dependency rules and
// adds approval gates where Khaneil must decide before work continues. Sensitive actions are never
// planned as tasks: they are listed as decisions for Khaneil after the mission.

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

export interface ValidRequest {
  objective: string;
  title: string;
  priority: Priority;
  desiredOutcome: string | null;
  budgetUsd: number;
  deadline: string | null;
  deliverables: string[];
  autonomy: MissionAutonomy;
  constraints: string[];
  template: string | null;
  mode: MissionMode;
  /** Known, non-local work kinds a planning model suggested; [] when none. */
  suggestedWork: string[];
  classification: MissionClassification;
  /** The objective's goal code, or null for a mission not tied to an objective. */
  goalCode: string | null;
}

/** A strategic objective's code, as atlas.goals stores it (BJR-001, LSD-002...). */
export const GOAL_CODE = /^[A-Z]{2,4}-[0-9]{3}$/;

/** The request itself, before any plan. */
export function validateMissionRequest(
  input: unknown,
  now: number,
): { ok: true; value: ValidRequest } | { ok: false; problems: string[] } {
  const o = (input && typeof input === "object" ? input : {}) as Record<
    string,
    unknown
  > &
    MissionRequest;
  const problems: string[] = [];
  const text = (v: unknown) =>
    typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  const template =
    typeof o.template === "string" && o.template ? o.template : null;
  if (template && !TEMPLATES[template])
    problems.push(`Unknown mission template ${template}.`);
  const objective =
    text(o.objective) ||
    (template ? (TEMPLATES[template]?.objective ?? "") : "");
  if (!objective) problems.push("Write the objective.");
  else if (objective.length < 12)
    problems.push(
      "Say a little more about the objective (at least a short sentence).",
    );
  if (objective.length > MISSION_LIMITS.maxObjectiveChars)
    problems.push(
      `Keep the objective under ${MISSION_LIMITS.maxObjectiveChars} characters.`,
    );
  for (const f of ["objective", "title", "desiredOutcome"] as const)
    if (typeof o[f] === "string" && CONTROL.test(o[f] as string))
      problems.push(`The ${f} has hidden control characters.`);
  const title = (
    text(o.title) ||
    (template ? TEMPLATES[template]?.title : "") ||
    objective.split(/[.!?]/)[0]
  ).slice(0, 120);
  const priority = (o.priority ?? "medium") as Priority;
  if (!PRIORITIES.includes(priority))
    problems.push("Priority must be low, medium, high or critical.");
  const desiredOutcome = text(o.desiredOutcome).slice(0, 600) || null;
  const fallbackBudget = template
    ? (TEMPLATES[template]?.budgetUsd ?? MISSION_LIMITS.defaultBudgetUsd)
    : MISSION_LIMITS.defaultBudgetUsd;
  let budgetUsd = fallbackBudget;
  if (
    o.budgetUsd !== undefined &&
    o.budgetUsd !== null &&
    (o.budgetUsd as unknown) !== ""
  ) {
    const b = Number(o.budgetUsd);
    if (!Number.isFinite(b) || b <= 0)
      problems.push("The budget must be a positive number of dollars.");
    else if (b > MISSION_LIMITS.maxMissionBudgetUsd)
      problems.push(
        `The budget can't be more than $${MISSION_LIMITS.maxMissionBudgetUsd} for one mission.`,
      );
    else budgetUsd = Math.round(b * 100) / 100;
  }
  let deadline: string | null = null;
  if (typeof o.deadline === "string" && o.deadline) {
    const t = Date.parse(o.deadline);
    if (Number.isNaN(t)) problems.push("The deadline isn't a date.");
    else if (t <= now) problems.push("The deadline is in the past.");
    else deadline = new Date(t).toISOString();
  }
  const deliverables = Array.isArray(o.deliverables)
    ? o.deliverables
        .map(text)
        .filter(Boolean)
        .slice(0, 12)
        .map((d) => d.slice(0, 120))
    : [];
  const constraints = Array.isArray(o.constraints)
    ? o.constraints
        .map(text)
        .filter(Boolean)
        .slice(0, 8)
        .map((c) => c.slice(0, 300))
    : [];
  let goalCode: string | null = null;
  if (o.goalCode !== undefined && o.goalCode !== null && (o.goalCode as unknown) !== "") {
    if (typeof o.goalCode === "string" && GOAL_CODE.test(o.goalCode)) goalCode = o.goalCode;
    else problems.push("The objective code isn't one Atlas knows (like BJR-001).");
  }
  const noGoal = noGoalReason(o.noGoalReason);
  if (!noGoal.ok) problems.push(noGoal.problem);
  else if (noGoal.value && goalCode) problems.push("Pick a goal or say why there is none, not both.");
  else if (noGoal.value) constraints.unshift(noGoalLine(noGoal.value));
  // A mission working towards a strategic objective starts at Level 1 (advisory) unless Khaneil picks another.
  let autonomy: MissionAutonomy = goalCode ? 1 : DEFAULT_MISSION_AUTONOMY;
  if (o.autonomy !== undefined && o.autonomy !== null) {
    const a = Number(o.autonomy);
    if (a === 1 || a === 2 || a === 3) autonomy = a;
    else problems.push("Autonomy must be level 1, 2 or 3.");
  }
  const mode: MissionMode = o.mode === "live" ? "live" : "dry_run";
  const suggestedWork = Array.isArray(o.suggestedWork)
    ? [...new Set(o.suggestedWork.filter((w): w is string => typeof w === "string" && !!workKind(w) && !workKind(w)!.local))].slice(0, 8)
    : [];
  return problems.length
    ? { ok: false, problems }
    : {
        ok: true,
        value: {
          objective,
          title,
          priority,
          desiredOutcome,
          budgetUsd,
          deadline,
          deliverables,
          autonomy,
          constraints,
          template,
          mode,
          suggestedWork,
          classification: o.classification === "personal" ? "personal" : "business",
          goalCode,
        },
      };
}

export interface Planned {
  plan: MissionPlan;
  /** Sensitive actions the objective asked for: never planned, left for Khaneil. */
  heldForOwner: SensitiveAction[];
}

const ORDER: DepartmentId[] = [
  "agent_operations",
  "business_operations",
  "ai_engineering",
  "command_center",
  "security_infrastructure",
  "product_growth",
  "personal_career",
  "financial_intelligence",
];

/** Draft the mission plan. A template is used as is; otherwise Yusuf composes one from department contracts. */
export function planMission(
  req: ValidRequest,
): { ok: true; value: Planned } | { ok: false; reason: string } {
  const text = [
    req.objective,
    req.desiredOutcome ?? "",
    ...req.deliverables,
  ].join(" \n ");
  const heldForOwner = sensitiveActionsIn(
    [req.objective, req.desiredOutcome ?? "", ...req.constraints].join(" \n "),
  );
  if (req.template) {
    const plan = TEMPLATES[req.template].build();
    return {
      ok: true,
      value: { plan: { ...withHeld(plan, heldForOwner), classification: req.classification }, heldForOwner },
    };
  }
  // A job title the person wants to be ("as an AI Applied Engineer") is career work, not engineering work.
  const roleless = withoutRolePhrases(text);
  const want = new Set([
    ...WORK_KINDS.filter((w) => !w.local && w.signals.test(w.id === "career.research" ? text : roleless)).map((w) => w.id),
    ...req.suggestedWork,
  ]);
  // Asked-for deliverables pull in the work that produces them.
  for (const d of req.deliverables) {
    const hit = Object.entries(DELIVERABLES).find(
      ([id, x]) =>
        d.toLowerCase().includes(x.label.toLowerCase().split(" ")[0]) ||
        d.toLowerCase().includes(id.split("-")[0]),
    );
    if (hit && !workKind(hit[1].work)?.local) want.add(hit[1].work);
  }
  // Reviews need something to review: without engineering work there's no prototype to check.
  const engineering = [
    "engineering.feasibility",
    "engineering.architecture",
    "engineering.prototype",
  ].filter((w) => want.has(w));
  if (!engineering.length)
    for (const r of [
      "review.code_quality",
      "review.reliability",
      "review.security",
      "review.release_readiness",
    ])
      want.delete(r);
  // A prototype is always reviewed for quality and security before anything uses it.
  if (want.has("engineering.prototype"))
    for (const r of ["review.code_quality", "review.security"]) want.add(r);
  if (!want.size)
    return {
      ok: false,
      reason:
        "Yusuf couldn't match this objective to any department's work. Name what you want: research, requirements, a prototype, a review, pricing or a launch plan.",
    };

  const tasks: MissionTaskPlan[] = [];
  const add = (
    work: string,
    dependsOn: string[],
    extra: Partial<MissionTaskPlan> = {},
  ): string => {
    const w = workKind(work)!;
    const key = work.split(".")[1].replace(/_/g, "-");
    const produced = Object.entries(DELIVERABLES)
      .filter(([, d]) => d.work === work)
      .map(([id]) => id);
    tasks.push({
      key,
      title: w.label,
      kind: w.kinds[0],
      department: w.department,
      work,
      agentId: w.lead,
      dependsOn,
      deliverables: produced,
      acceptance: [
        w.evidence
          ? `${w.label} with evidence references Atlas can check`
          : `${w.label} handed over in the agreed format`,
      ],
      maxCostUsd: WORK_COST[work] ?? 0,
      ...extra,
    });
    return key;
  };
  const plan = add("mission.plan", []);
  tasks[0].title = "Create the mission execution plan and assign departments";
  const business = [
    "research.market",
    "research.competitors",
    "requirements.customer",
    "research.customer_feedback",
    "career.research",
  ]
    .filter((w) => want.has(w))
    .map((w) => add(w, [plan]));
  let last = business.length ? business : [plan];
  if (engineering.length) {
    if (business.length) {
      tasks.push({
        key: "concept-approval",
        title: "Executive concept approval",
        kind: "approval_gate",
        department: "agent_operations",
        work: "executive.approval",
        agentId: "owner",
        dependsOn: last.slice(0, 4),
        authorizes: want.has("engineering.prototype") ? ["prototype"] : [],
        deliverables: [],
        acceptance: ["Khaneil approves the concept before engineering starts"],
        maxCostUsd: 0,
      });
      last = ["concept-approval"];
    }
    for (const w of engineering) last = [add(w, last)];
    const built = last[0];
    const reviews = [
      "review.code_quality",
      "review.reliability",
      "review.security",
    ]
      .filter((w) => want.has(w))
      .map((w) => add(w, [built], { reviews: built }));
    if (reviews.length) last = reviews;
    if (want.has("review.release_readiness") && reviews.length)
      last = [
        add("review.release_readiness", last.slice(0, 4), { reviews: built }),
      ];
  }
  for (const w of ["review.access", "monitor.health"])
    if (want.has(w) && !engineering.length) last = [add(w, last.slice(0, 4))];
  // Unit economics read the research above (read-only; Marcus never trades or moves money).
  if (want.has("finance.unit_economics")) last = [add("finance.unit_economics", last.slice(0, 4))];
  const commercial = [
    "commercial.pricing",
    "commercial.strategy",
    "commercial.launch_materials",
    "commercial.metrics",
  ].filter((w) => want.has(w));
  if (commercial.length) {
    if (engineering.length) {
      tasks.push({
        key: "release-approval",
        title:
          "Executive release approval (prepare launch; nothing is published)",
        kind: "approval_gate",
        department: "agent_operations",
        work: "executive.approval",
        agentId: "owner",
        dependsOn: last.slice(0, 4),
        deliverables: [],
        acceptance: ["Khaneil approves commercial preparation"],
        maxCostUsd: 0,
      });
      last = ["release-approval"];
    }
    for (const w of commercial) last = [add(w, last.slice(0, 4))];
  }
  add("mission.report", last.slice(0, 4), {
    kind: "report",
    title: "Consolidated executive mission report",
    deliverables: ["executive-report"],
  });
  if (tasks.length > MISSION_LIMITS.maxTasks)
    return {
      ok: false,
      reason: `This objective needs ${tasks.length} steps; a mission has at most ${MISSION_LIMITS.maxTasks}. Split it into two missions.`,
    };

  const departments = ORDER.filter((d) =>
    tasks.some((t) => t.department === d && t.kind !== "approval_gate"),
  );
  const names = departments
    .filter((d) => d !== "agent_operations")
    .map((d) => department(d)!.name);
  const gates = tasks.filter((t) => t.kind === "approval_gate").length;
  const composed: MissionPlan = {
    schema: "atlas-mission-plan/1",
    template: null,
    classification: req.classification,
    summary:
      `Yusuf involves ${names.length ? names.join(", ") : "no other department"} for this objective, in dependency order${gates ? `, with ${gates} approval gate${gates > 1 ? "s" : ""} for you` : ""}. Departments not needed stay out. Nothing outside Atlas is published, bought, deployed or sent.`.slice(
        0,
        1200,
      ),
    departments,
    tasks,
    successCriteria: [
      req.desiredOutcome ??
        `The objective is met: ${req.objective}`.slice(0, 300),
      "Every deliverable verified and filed in Atlas",
      "No sensitive action ran without Khaneil's approval",
    ],
    deliverables: [...new Set(tasks.flatMap((t) => t.deliverables))].slice(
      0,
      12,
    ),
    estimatedCostUsd:
      Math.round(tasks.reduce((s, t) => s + t.maxCostUsd, 0) * 100) / 100,
    risk: {
      level: tasks.some((t) => workKind(t.work)?.level === 3)
        ? "medium"
        : "low",
      items: [
        {
          risk: "Results based on unverified claims",
          mitigation:
            "Atlas accepts results only with evidence it can check; unverified output never becomes organizational knowledge",
        },
      ],
    },
  };
  return {
    ok: true,
    value: { plan: withHeld(composed, heldForOwner), heldForOwner },
  };
}

function withHeld(plan: MissionPlan, held: SensitiveAction[]): MissionPlan {
  if (!held.length) return plan;
  const items = [
    ...plan.risk.items,
    ...held.map((h) => ({
      risk: `The objective asks for: ${SENSITIVE_ACTIONS[h].label}`,
      mitigation:
        "Not planned as a task. It stays a separate decision for Khaneil after the mission.",
    })),
  ].slice(0, 12);
  return {
    ...plan,
    risk: {
      level: plan.risk.level === "low" ? "medium" : plan.risk.level,
      items,
    },
  };
}

/** Which departments exist but were left out, and why (shown in the planning preview). */
export function leftOut(
  plan: MissionPlan,
): { department: string; reason: string }[] {
  return DEPARTMENTS.filter((d) => !plan.departments.includes(d.id)).map(
    (d) => ({
      department: d.name,
      reason: "Its work isn't needed for this objective.",
    }),
  );
}

export { MISSION_COORDINATOR };
