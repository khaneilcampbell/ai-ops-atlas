import { parseAcademyYaml, parseCompetencyMd, parseScenariosYaml } from "./parse";
import type { AcademyRegistry, CompetencyEntry, Enrollment, KnowledgeSource, Scenario } from "./types";

// The Atlas Academy registry: catalog/academy/academy.yaml (governance) joined with
// academy/<id>/COMPETENCY.md (teaching) and academy/<id>/scenarios.yaml (assessment). One registry;
// agent profiles, missions and dashboards read it here.

export function buildAcademy(registryYaml: string, competencyMds: Readonly<Record<string, string>>, scenarioYamls: Readonly<Record<string, string>>): AcademyRegistry {
  const doc = parseAcademyYaml(registryYaml);
  const problems = [...doc.problems];
  const packages = new Map<string, NonNullable<ReturnType<typeof parseCompetencyMd>["pkg"]>>();
  for (const [folder, text] of Object.entries(competencyMds)) {
    const r = parseCompetencyMd(folder, text);
    problems.push(...r.problems);
    if (r.pkg) packages.set(folder, r.pkg);
  }
  const scenarios = new Map<string, Scenario[]>();
  for (const [folder, text] of Object.entries(scenarioYamls)) {
    const r = parseScenariosYaml(folder, text);
    problems.push(...r.problems);
    scenarios.set(folder, r.scenarios);
  }
  const ids = new Set(doc.competencies.map((c) => c.id));
  for (const c of doc.competencies) {
    const pkg = packages.get(c.id);
    if (!pkg) problems.push(`${c.id}: no academy/${c.id}/COMPETENCY.md`);
    else if (pkg.version !== c.version) problems.push(`${c.id}: COMPETENCY.md atlas-version ${pkg.version} != registry version ${c.version}`);
    const set = scenarios.get(c.id) ?? [];
    if (!set.some((s) => s.level === 1)) problems.push(`${c.id}: needs at least one Foundational scenario`);
    if (!set.some((s) => s.level === 2)) problems.push(`${c.id}: needs at least one Intermediate scenario`);
  }
  for (const folder of new Set([...packages.keys(), ...scenarios.keys()])) if (!ids.has(folder)) problems.push(`academy/${folder}: not in catalog/academy/academy.yaml`);
  const allIds = [...scenarios.values()].flat().map((s) => s.id);
  for (const id of new Set(allIds)) if (allIds.filter((x) => x === id).length > 1) problems.push(`scenario id ${id} is used by more than one competency`);
  return { ...doc, problems, packages, scenarios };
}

const registryFiles = import.meta.glob("../../catalog/academy/academy.yaml", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const mdFiles = import.meta.glob("../../academy/*/COMPETENCY.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const scenarioFiles = import.meta.glob("../../academy/*/scenarios.yaml", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const byFolder = (files: Record<string, string>) => Object.fromEntries(Object.entries(files).map(([path, text]) => [path.split("/").slice(-2, -1)[0], text]));

export const ACADEMY: AcademyRegistry = buildAcademy(Object.values(registryFiles)[0] ?? "", byFolder(mdFiles), byFolder(scenarioFiles));

export const competencyById = (id: string, reg: AcademyRegistry = ACADEMY): CompetencyEntry | undefined => reg.competencies.find((c) => c.id === id);
export const enrollmentOf = (agentId: string, reg: AcademyRegistry = ACADEMY): Enrollment | undefined => reg.enrollments.find((e) => e.agent === agentId);
export const sourcesOf = (c: CompetencyEntry, reg: AcademyRegistry = ACADEMY): KnowledgeSource[] => c.sources.map((id) => reg.sources.find((s) => s.id === id)).filter((s): s is KnowledgeSource => !!s);
export const scenariosOf = (id: string, reg: AcademyRegistry = ACADEMY): Scenario[] => reg.scenarios.get(id) ?? [];

/** Competencies a mission work kind needs (academy.yaml work_kinds). */
export const competenciesForWorkKind = (workKind: string, reg: AcademyRegistry = ACADEMY): CompetencyEntry[] => reg.competencies.filter((c) => c.status !== "retired" && c.workKinds.includes(workKind));
