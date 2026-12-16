import { parseAcademyYaml, parseCompetencyMd, parseScenariosYaml } from "./parse";
import type { AcademyRegistry, Scenario } from "./types";

// Builds the Academy registry from file text. No import.meta.glob here, so a Pages Function can
// use it with server/academy/files.generated.ts; the app reads the files through ./registry.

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
