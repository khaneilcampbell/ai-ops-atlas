import type { Area } from "../data/records";
import { DEPARTMENTS } from "../missions/departments";
import type { DepartmentId } from "../missions/types";
import type { GoalArea, IntelligenceParticipant } from "./types";

/**
 * Agents as the Social Intelligence Engine sees them, built from what Atlas already records: the department
 * contracts (src/missions/departments.ts: building, leads, responsibilities) and each agent's catalog project. No new
 * registry: an agent's department is the one whose building it works in.
 */

/** Goal areas and memory areas each department works for. Finance and life stay with the departments that need them. */
const DEPT_SCOPE: Record<DepartmentId, { goals: GoalArea[]; areas: Area[] }> = {
  agent_operations: { goals: ["atlas"], areas: ["projects", "business"] },
  command_center: { goals: ["atlas"], areas: ["projects"] },
  business_operations: { goals: ["benjaire"], areas: ["business"] },
  ai_engineering: { goals: ["atlas", "professional"], areas: ["projects", "career"] },
  product_growth: { goals: ["benjaire"], areas: ["business"] },
  security_infrastructure: { goals: ["atlas"], areas: ["projects"] },
  personal_career: { goals: ["professional", "personal"], areas: ["career", "life", "projects"] },
  financial_intelligence: { goals: ["benjaire", "personal"], areas: ["finance", "business"] },
};

/**
 * Extra expertise for agents whose work is narrower than their department's list. Persona ids from the catalog.
 * Everything else comes from the department's responsibilities.
 */
const PERSONA_EXPERTISE: Record<string, string[]> = {
  "site-builder": ["website analysis", "portfolio website", "SEO", "accessibility", "site performance"],
  "career-studio-lead": ["career strategy", "portfolio positioning", "job market research", "professional brand"],
  "development-hub-lead": ["AI solutions engineering", "technical case studies", "architecture", "prototyping"],
};

export function departmentOfProject(projectId: string | undefined): DepartmentId | null {
  if (!projectId) return null;
  return DEPARTMENTS.find((d) => d.projectId === projectId)?.id ?? null;
}

export interface ParticipantInput {
  id: string;
  name: string;
  projectId?: string;
  busy?: boolean;
  autonomy?: 1 | 2 | 3;
}

export function participantOf(p: ParticipantInput): IntelligenceParticipant {
  const department = departmentOfProject(p.projectId) ?? DEPARTMENTS.find((d) => d.leads.some((l) => l.agentId === p.id))?.id ?? null;
  const contract = DEPARTMENTS.find((d) => d.id === department);
  const scope = department ? DEPT_SCOPE[department] : { goals: [] as GoalArea[], areas: ["projects"] as Area[] };
  return {
    id: p.id,
    name: p.name,
    department,
    expertise: [...(PERSONA_EXPERTISE[p.id] ?? []), ...(contract?.responsibilities ?? [])],
    goalAreas: scope.goals,
    areas: scope.areas,
    clearance: ["shared", "internal", "private"],
    busy: p.busy ?? false,
    autonomy: p.autonomy ?? 1,
  };
}
