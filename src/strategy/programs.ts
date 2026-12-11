import { BENJAIRE_OBJECTIVES } from "../business/objectives";

// Strategic programs (Khaneil, 2026-12-06): named groupings of goals that already exist in atlas.goals
// (Life Strategy seeds, Benjaire objectives). A program owns nothing and stores nothing: it is a lens
// over the one objective registry, so no second goal list or table appears. A goal may support more
// than one program; it is still one goal row with one owner.
// Dec 11 (mission-driven organizational intelligence): programs are also records in atlas.programs
// (migration 0016) with codes PRG-001..003, so missions can name one. This list seeds that table.

export interface StrategicProgram {
  id: "ascend" | "genesis" | "frontier";
  /** Stable record code in atlas.programs (migration 0016 seeds the same values; a test compares). */
  code: `PRG-${string}`;
  /** Short code name used in contracts and the Explorer. */
  name: string;
  /** Khaneil's program title (Dec 11 brief). */
  title: string;
  /** Charter pillar id (catalog/organization/charter.yaml). */
  pillar: string;
  purpose: string;
  /** Accountable agent (catalog id), or null while Khaneil hasn't named one. Yusuf coordinates all. */
  owner: string | null;
  status: "proposed" | "active";
  /** Existing goal codes, most strategic first. */
  goals: readonly string[];
}

export const PROGRAMS: readonly StrategicProgram[] = [
  {
    id: "ascend",
    code: "PRG-001",
    name: "Project Ascend",
    title: "Career Acceleration",
    pillar: "career-acceleration",
    owner: "career-studio-lead",
    status: "active",
    purpose: "Career acceleration into AI engineering.",
    goals: ["LSD-001", "LS-001", "LS-007", "LS-008"],
  },
  {
    id: "genesis",
    code: "PRG-002",
    name: "Project Genesis",
    title: "Benjaire Commercial Growth",
    pillar: "entrepreneurship",
    owner: "commerce-operations-manager",
    status: "active",
    purpose: "Benjaire commercialization and customer acquisition.",
    goals: ["LSD-002", "LS-003", "LS-004", ...BENJAIRE_OBJECTIVES.map((o) => o.id)],
  },
  {
    id: "frontier",
    code: "PRG-003",
    name: "Project Frontier",
    title: "Atlas Technological Innovation",
    pillar: "technological-innovation",
    owner: null,
    status: "proposed",
    purpose: "AI engineering, innovation and solution development.",
    goals: ["LS-008", "LS-009"],
  },
];

export const programsFor = (code: string) => PROGRAMS.filter((p) => p.goals.includes(code)).map((p) => p.id);

export const programByCode = (code: string) => PROGRAMS.find((p) => p.code === code);
