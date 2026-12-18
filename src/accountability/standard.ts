// The organizational accountability standard (Phase 2, section 2): what every substantive assignment
// must establish before its work can count. Strategic mission work and routine maintenance are told
// apart, so monitoring keeps running without a made-up goal link. Pure.

export type WorkClass = "strategic" | "maintenance";

export interface AssignmentRecord {
  workClass: WorkClass;
  goalId: string | null;
  missionCode: string | null;
  taskKey: string | null;
  owner: string | null;
  accountableManager: string | null;
  deliverables: readonly string[];
  acceptance: readonly string[];
  evidenceRequired: readonly string[];
  verifiers: readonly string[];
  expectedValue: string | null;
  downstream: readonly string[];
  authorization: string | null;
}

export const QUESTIONS = [
  ["goal", "Which organizational goal it advances"],
  ["mission", "Which mission authorizes the work"],
  ["task", "Which task defines the assignment"],
  ["owner", "Which agent owns execution"],
  ["manager", "Which manager is accountable"],
  ["deliverable", "What deliverable is expected"],
  ["acceptance", "What acceptance criteria must be met"],
  ["evidence", "What evidence is required"],
  ["verifier", "Who independently verifies the result"],
  ["value", "What measurable value is expected"],
  ["downstream", "Which decisions depend on the output"],
  ["authorization", "What authorization is required"],
] as const;
export type Question = (typeof QUESTIONS)[number][0];

export interface StandardResult {
  answered: Question[];
  missing: Question[];
  /** Only true for strategic work that answers all twelve: the only work that can be a goal contribution. */
  countsTowardGoal: boolean;
}

/** Maintenance work needs no goal or expected value; strategic work needs all twelve answers. */
export function checkStandard(a: AssignmentRecord): StandardResult {
  const has: Record<Question, boolean> = {
    goal: a.goalId !== null,
    mission: a.missionCode !== null,
    task: a.taskKey !== null,
    owner: a.owner !== null,
    manager: a.accountableManager !== null && a.accountableManager !== a.owner,
    deliverable: a.deliverables.length > 0,
    acceptance: a.acceptance.length > 0,
    evidence: a.evidenceRequired.length > 0,
    verifier: a.verifiers.length > 0 && a.owner !== null && !a.verifiers.includes(a.owner),
    value: a.expectedValue !== null && a.expectedValue.trim().length > 0,
    downstream: a.downstream.length > 0,
    authorization: a.authorization !== null,
  };
  const optional: Question[] = a.workClass === "maintenance" ? ["goal", "value", "downstream", "mission"] : [];
  const answered = QUESTIONS.map(([q]) => q).filter((q) => has[q]);
  const missing = QUESTIONS.map(([q]) => q).filter((q) => !has[q] && !optional.includes(q));
  return { answered, missing, countsTowardGoal: a.workClass === "strategic" && missing.length === 0 };
}

/** Work kinds (mission_tasks.work) that are routine upkeep, not strategic mission work. */
const MAINTENANCE = /^(ops\.|monitor\.|health\.|security\.scan|registry\.|report\.self|mission\.(plan|report))/;
export const workClassOf = (work: string): WorkClass => (MAINTENANCE.test(work) ? "maintenance" : "strategic");
