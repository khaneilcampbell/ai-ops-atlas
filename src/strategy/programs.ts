import { BENJAIRE_OBJECTIVES } from "../business/objectives";

// Strategic programs (Khaneil, 2026-12-06): named groupings of goals that already exist in atlas.goals
// (Life Strategy seeds, Benjaire objectives). A program owns nothing and stores nothing: it is a lens
// over the one objective registry, so no second goal list or table appears. A goal may support more
// than one program; it is still one goal row with one owner.

export interface StrategicProgram {
  id: "ascend" | "genesis" | "frontier";
  name: string;
  purpose: string;
  /** Existing goal codes, most strategic first. */
  goals: readonly string[];
}

export const PROGRAMS: readonly StrategicProgram[] = [
  {
    id: "ascend",
    name: "Project Ascend",
    purpose: "Career acceleration into AI engineering.",
    goals: ["LSD-001", "LS-001", "LS-007", "LS-008"],
  },
  {
    id: "genesis",
    name: "Project Genesis",
    purpose: "Benjaire commercialization and customer acquisition.",
    goals: ["LSD-002", "LS-003", "LS-004", ...BENJAIRE_OBJECTIVES.map((o) => o.id)],
  },
  {
    id: "frontier",
    name: "Project Frontier",
    purpose: "AI engineering, innovation and solution development.",
    goals: ["LS-008", "LS-009"],
  },
];

export const programsFor = (code: string) => PROGRAMS.filter((p) => p.goals.includes(code)).map((p) => p.id);
