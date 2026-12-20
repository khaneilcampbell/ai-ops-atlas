import type { Agent } from "../catalog/types";
import { maturity, improvement, type AssessmentEvidence, type Maturity, type PracticeEvidence } from "./maturity";
import { ACADEMY, enrollmentOf, scenariosOf, sourcesOf } from "./registry";
import { CURRICULUM_STAGES, DOMAINS, MATURITY_LABEL, TAUGHT_DOMAINS, type AcademyRegistry, type CurriculumStage, type Domain, type KnowledgeSource, type MaturityLevel } from "./types";

// An agent's intelligence profile: who it is (from its catalog entry), what it must know (Academy
// enrollment), what it has shown (assessments and kept mission work) and what to study next. Derived,
// never stored: the catalog and the Academy files are versioned in git and the evidence lives in
// Postgres, so the profile's version is a fingerprint of everything it was built from.

/** Validated mission lessons and collaboration records, from atlas.memory_items / department_handoffs / run_feedback. */
export interface ExperienceEvidence {
  /** Verified lesson memory items written from this agent's missions. */
  verifiedLessons: number;
  /** Distinct missions those lessons came from. */
  lessonMissions: number;
  missionTasks: { ref: string; mission: string; workKind: string; state: string }[];
  /** Handoffs from this agent that the receiving department accepted. */
  handoffsAccepted: number;
  /** Reviews of this agent's work passed by a different agent. */
  reviewsPassedByOthers: number;
  /** Knowledge items it shared that another agent used and Khaneil verified. */
  sharedAdopted: number;
}

export const NO_EXPERIENCE: ExperienceEvidence = { verifiedLessons: 0, lessonMissions: 0, missionTasks: [], handoffsAccepted: 0, reviewsPassedByOthers: 0, sharedAdopted: 0 };

export interface CompetencyProfile {
  id: string;
  name: string;
  domain: Domain;
  version: string;
  target: MaturityLevel;
  maturity: Maturity;
  gap: number;
  fundamentals: string[];
  frameworks: string[];
  sources: KnowledgeSource[];
  /** The stage to study now and its objectives; null once the target is reached. */
  studying: { stage: CurriculumStage; objectives: string[] } | null;
  assessments: { taken: number; passed: number };
  improvement: ReturnType<typeof improvement>;
  materialReviewed: boolean;
}

export interface DomainProfile {
  domain: Domain;
  name: string;
  level: MaturityLevel;
  label: string;
  basis: string;
}

export interface IntelligenceProfile {
  agentId: string;
  name: string;
  title: string;
  version: string;
  role: { purpose: string; responsibilities: string[]; outputs: string[] };
  tools: string[];
  objectives: { objective: string | null; serves: string[] };
  domains: DomainProfile[];
  competencies: CompetencyProfile[];
  gaps: { id: string; name: string; level: MaturityLevel; target: MaturityLevel }[];
  recommended: string[];
  experience: ExperienceEvidence;
  boundaries: string[];
  escalation: string[];
  /** Shown beside maturity, never derived from it. */
  autonomy: { level: number | null; note: string };
  enrolled: boolean;
}

/** FNV-1a, enough to tell two profile inputs apart; not a security hash. */
export function fingerprint(value: unknown): string {
  let h = 0x811c9dc5;
  for (const ch of JSON.stringify(value)) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

function experienceLevel(e: ExperienceEvidence): { level: MaturityLevel; basis: string } {
  if (e.verifiedLessons >= 10 && e.lessonMissions >= 5) return { level: 3, basis: `${e.verifiedLessons} verified lessons from ${e.lessonMissions} missions.` };
  if (e.verifiedLessons >= 3 && e.lessonMissions >= 2) return { level: 2, basis: `${e.verifiedLessons} verified lessons from ${e.lessonMissions} missions.` };
  if (e.verifiedLessons >= 1) return { level: 1, basis: `${e.verifiedLessons} verified lesson(s).` };
  return { level: 0, basis: `No verified mission lessons (${e.missionTasks.length} mission task(s) on record).` };
}

function collaborationLevel(e: ExperienceEvidence): { level: MaturityLevel; basis: string } {
  const parts = `${e.handoffsAccepted} accepted handoff(s), ${e.reviewsPassedByOthers} review(s) passed by other agents, ${e.sharedAdopted} shared item(s) adopted.`;
  if (e.sharedAdopted >= 3 && e.reviewsPassedByOthers >= 3) return { level: 3, basis: parts };
  if (e.sharedAdopted >= 1 && e.reviewsPassedByOthers >= 1) return { level: 2, basis: parts };
  if (e.handoffsAccepted >= 1 || e.reviewsPassedByOthers >= 1) return { level: 1, basis: parts };
  return { level: 0, basis: parts };
}

export function intelligenceProfile(
  agent: Pick<Agent, "id" | "name" | "purpose" | "registry">,
  evidence: { assessments: readonly AssessmentEvidence[]; practice: readonly PracticeEvidence[]; experience: ExperienceEvidence; grants: readonly string[] },
  nowMs: number,
  reg: AcademyRegistry = ACADEMY,
): IntelligenceProfile {
  const r = agent.registry;
  const enrollment = enrollmentOf(agent.id, reg);
  const competencies: CompetencyProfile[] = (enrollment?.competencies ?? []).flatMap(({ id, target }) => {
    const c = reg.competencies.find((x) => x.id === id);
    if (!c) return [];
    const pkg = reg.packages.get(id);
    const scenarios = scenariosOf(id, reg);
    const m = maturity(agent.id, c, scenarios, evidence.assessments, evidence.practice, nowMs);
    const mine = evidence.assessments.filter((a) => a.agentId === agent.id && a.competencyId === id && a.grader !== agent.id);
    const stage: CurriculumStage | null = m.level < target ? (CURRICULUM_STAGES[m.level as 0 | 1 | 2 | 3] ?? null) : null;
    return [
      {
        id,
        name: c.name,
        domain: c.domain,
        version: c.version,
        target,
        maturity: m,
        gap: Math.max(0, target - m.level),
        fundamentals: pkg?.fundamentals ?? [],
        frameworks: pkg?.frameworks ?? [],
        sources: sourcesOf(c, reg),
        studying: stage ? { stage, objectives: pkg?.objectives[stage] ?? [] } : null,
        assessments: { taken: mine.length, passed: mine.filter((a) => a.pass).length },
        improvement: improvement(evidence.assessments, agent.id, id),
        materialReviewed: pkg?.reviewed ?? false,
      },
    ];
  });

  const domainName = (d: Domain) => reg.domains.find((x) => x.id === d)?.name ?? d;
  const domains: DomainProfile[] = DOMAINS.map((d) => {
    if (d === "experiential" || d === "collaborative") {
      const x = d === "experiential" ? experienceLevel(evidence.experience) : collaborationLevel(evidence.experience);
      return { domain: d, name: domainName(d), level: x.level, label: MATURITY_LABEL[x.level], basis: x.basis };
    }
    const mine = competencies.filter((c) => c.domain === d);
    if (!mine.length) return { domain: d, name: domainName(d), level: 0, label: MATURITY_LABEL[0], basis: "No competency enrolled in this domain." };
    // A domain is only as strong as its weakest competency.
    const level = Math.min(...mine.map((c) => c.maturity.level)) as MaturityLevel;
    return { domain: d, name: domainName(d), level, label: MATURITY_LABEL[level], basis: `Lowest of ${mine.map((c) => `${c.name} (L${c.maturity.level})`).join(", ")}.` };
  });

  const gaps = competencies.filter((c) => c.gap > 0).map((c) => ({ id: c.id, name: c.name, level: c.maturity.level, target: c.target }));
  const recommended = competencies
    .filter((c) => c.gap > 0)
    .sort((a, b) => b.gap - a.gap || a.maturity.level - b.maturity.level)
    .slice(0, 3)
    .map((c) => `${c.name}: ${c.maturity.next ?? "keep current"}`);

  const boundaries = [...(r?.responsibilities?.limitations ?? []), ...new Set(competencies.flatMap((c) => reg.packages.get(c.id)?.boundaries ?? []))];
  const escalation = [...new Set(competencies.flatMap((c) => reg.packages.get(c.id)?.escalation ?? [])), ...(r?.governance?.killSwitch ? [`Stop: ${r.governance.killSwitch}`] : [])];

  const inputs = {
    agent: { id: agent.id, purpose: agent.purpose, title: r?.title, tasks: r?.responsibilities?.tasks, tools: r?.responsibilities?.tools, limitations: r?.responsibilities?.limitations, autonomy: r?.governance?.autonomy },
    academy: competencies.map((c) => [c.id, c.version, c.target]),
    evidence: [evidence.assessments.length, evidence.practice.length, evidence.experience, [...evidence.grants].sort()],
  };

  return {
    agentId: agent.id,
    name: r?.identity?.displayName ?? agent.name,
    title: r?.title ?? agent.name,
    version: fingerprint(inputs),
    role: { purpose: agent.purpose, responsibilities: r?.responsibilities?.tasks ?? [], outputs: r?.responsibilities?.outputs ?? [] },
    tools: [...(r?.responsibilities?.tools ?? []), ...evidence.grants.map((g) => `Atlas capability: ${g}`)],
    objectives: { objective: r?.goals?.objective ?? null, serves: r?.contract?.serves ?? [] },
    domains,
    competencies,
    gaps,
    recommended,
    experience: evidence.experience,
    boundaries,
    escalation,
    autonomy: { level: r?.governance?.autonomy ?? null, note: "Autonomy and permissions are set by Khaneil in the catalog and capabilities; maturity never changes them." },
    enrolled: !!enrollment,
  };
}

/** Taught domains with no enrolled competency, for the gap analysis. */
export const untaughtDomains = (p: IntelligenceProfile): Domain[] => TAUGHT_DOMAINS.filter((d) => !p.competencies.some((c) => c.domain === d));
