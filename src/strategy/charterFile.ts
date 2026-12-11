import { parseCharter, type Charter, type CharterPillar } from "./charter";

// The charter file as bundled into the app (Vite). The server reads CHARTER_VERSION and
// CHARTER_PILLAR_IDS from ./charter instead, since Pages Functions can't glob.
const charterFiles = import.meta.glob("../../catalog/organization/charter.yaml", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const parsed = parseCharter(Object.values(charterFiles)[0] ?? "");

/** The charter as shipped, or null when the file is invalid (the test keeps that from reaching main). */
export const CHARTER: Charter | null = parsed.charter;
export const CHARTER_PROBLEMS: readonly string[] = parsed.problems;

/** The pillar a life domain belongs to. */
export const pillarForDomain = (domain: string, charter: Charter | null = CHARTER): CharterPillar | undefined =>
  charter?.pillars.find((p) => (p.domains as string[]).includes(domain));

/** The pillars a strategic program serves. */
export const pillarsForProgram = (program: string, charter: Charter | null = CHARTER): CharterPillar[] =>
  charter?.pillars.filter((p) => (p.programs as string[]).includes(program)) ?? [];

export const principle = (id: string, charter: Charter | null = CHARTER) => charter?.principles.find((p) => p.id === id);
