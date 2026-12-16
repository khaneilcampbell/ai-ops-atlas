import { COMPANY_OBJECTIVES, type CompanyObjective } from "./company";
import { FUNCTIONS } from "./functions";
import { allProfiles, professionalProfile } from "./brief";
import { gradeOf, type Assessment, type GradeResult } from "./grades";

// The Company view (Enterprise Intelligence section 15, layout A "Journey", Khaneil picked 2026-12-16):
// three plain answers, the eight company objectives as numbered steps, functions and grades folded.
// Pure: the screen passes in what it read. Nothing here is measured unless a record says so, so every
// objective reads "Not measured" until a measurement source is wired in (the directive's acceptance).

/** Benjaire objective goals as the database stores them (src/business/objectiveClient.ts). */
export interface InitiativeRow {
  code: string;
  status: string;
}

export type ObjectiveState = "active" | "proposed" | "gap" | "unknown";

export const OBJECTIVE_STATE_LABEL: Record<ObjectiveState, string> = {
  active: "Initiative active",
  proposed: "Initiative not active yet",
  gap: "No initiative linked",
  unknown: "Status unavailable",
};

export interface ObjectiveStep {
  id: string;
  title: string;
  evidence: string;
  functions: string[];
  initiatives: string[];
  state: ObjectiveState;
  /** Which initiative is active, or why the state is what it is. */
  detail: string;
  measured: string;
}

export interface FunctionLine {
  id: string;
  name: string;
  lead: string;
  acting: boolean;
  objectives: string[];
}

export interface CompanyView {
  answers: { objectives: string; objectivesNote: string; functions: string; functionsNote: string; graded: string; gradedNote: string };
  objectives: ObjectiveStep[];
  functions: FunctionLine[];
}

const NOT_MEASURED = "Not measured";
const nameOf = (id: string) => professionalProfile(id)?.name ?? id;

function stepOf(o: CompanyObjective, rows: readonly InitiativeRow[] | null): ObjectiveStep {
  const functions = FUNCTIONS.filter((f) => f.objectives.includes(o.id)).map((f) => f.name);
  const bjr = o.initiatives.filter((i) => /^BJR-\d{3}$/.test(i));
  const active = rows ? bjr.filter((code) => rows.some((r) => r.code === code && r.status === "active")) : [];
  const state: ObjectiveState = !o.initiatives.length ? "gap" : active.length ? "active" : rows === null ? "unknown" : "proposed";
  const detail =
    state === "gap" ? "No initiative is linked to this objective yet."
    : state === "active" ? `Active: ${active.join(", ")}`
    : state === "unknown" ? "Initiative status couldn't be read."
    : `Linked: ${o.initiatives.join(", ")}`;
  return { id: o.id, title: o.title, evidence: o.evidence, functions, initiatives: [...o.initiatives], state, detail, measured: NOT_MEASURED };
}

/** Grades for every profiled agent from independent assessments (none stored yet: all Not assessed). */
export function gradesFor(assessments: readonly Assessment[]): Map<string, GradeResult> {
  const leads = new Set(FUNCTIONS.map((f) => f.lead));
  const exec = FUNCTIONS.find((f) => f.id === "executive-command")?.lead;
  return new Map(allProfiles().map((p) => [p.agentId, gradeOf(p.agentId, assessments, { leadsFunction: leads.has(p.agentId), executive: p.agentId === exec })]));
}

/**
 * The view model. `rows` is null when initiative status couldn't be read (loading, off, error);
 * `assessments` are independent Academy assessments (empty until Academy #712 and migration 0019).
 */
export function companyView(rows: readonly InitiativeRow[] | null, assessments: readonly Assessment[] = []): CompanyView {
  const objectives = COMPANY_OBJECTIVES.map((o) => stepOf(o, rows));
  const functions = FUNCTIONS.map((f) => ({ id: f.id, name: f.name, lead: nameOf(f.lead), acting: !!f.acting, objectives: [...f.objectives] }));
  const grades = [...gradesFor(assessments).values()];
  const graded = grades.filter((g) => g.grade !== null).length;
  const active = objectives.filter((o) => o.state === "active").length;
  const gaps = objectives.filter((o) => o.state === "gap").map((o) => o.id);
  const led = functions.filter((f) => f.lead).length;
  const acting = functions.filter((f) => f.acting);
  return {
    answers: {
      objectives: rows === null ? "Unavailable" : `${active} of ${objectives.length}`,
      objectivesNote: `objectives with an active initiative${gaps.length ? `; ${gaps.join(" and ")} have none linked` : ""}. None measured yet.`,
      functions: `${led} of ${functions.length}`,
      functionsNote: `functions with a lead${acting.length ? `; ${acting.map((f) => `${f.name} led acting by ${f.lead}`).join(", ")}` : ""}`,
      graded: `${graded} of ${grades.length}`,
      gradedNote: "agents graded by an independent, evidenced assessment",
    },
    objectives,
    functions,
  };
}

/** The work report header line: profession, function, objectives and grade for one agent. */
export function reportRole(agentId: string, assessments: readonly Assessment[] = []): { profession: string; func: string; objectives: string[]; grade: string } | null {
  const p = professionalProfile(agentId);
  if (!p) return null;
  const g = gradesFor(assessments).get(agentId);
  return {
    profession: p.professions[0]?.name ?? p.title,
    func: p.function?.name ?? "Founder office (private)",
    objectives: p.objectives.map((o) => o.id),
    grade: g?.grade ?? "Not assessed",
  };
}
