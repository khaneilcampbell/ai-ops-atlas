import { buildAcademy } from "./build";
import type { AcademyRegistry, CompetencyEntry, Enrollment, KnowledgeSource, Scenario } from "./types";

export { buildAcademy };

// The Atlas Academy registry: catalog/academy/academy.yaml (governance) joined with
// academy/<id>/COMPETENCY.md (teaching) and academy/<id>/scenarios.yaml (assessment). One registry;
// agent profiles, missions and dashboards read it here.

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
