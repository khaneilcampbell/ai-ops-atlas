import type { Agent } from "../catalog/types";
import { capability } from "../intelligence/capabilities";
import { SKILL_REGISTRY } from "./registry";
import { CURRENT_STANDARD, SKILL_DOMAIN_NAMES, SKILL_DOMAINS, SKILL_TIERS, type SkillDomain, type SkillEntry, type SkillKind, type SkillRegistry, type SkillStatus } from "./types";

// The standard skill card (ATLAS-KNOW-001): every field the brief asks a SKILL.md to carry, assembled from
// the one registry and the SKILL.md text. Never stored. Applicable agents come from the catalog
// (registry.skills), tools from skills.yaml; nothing here grants anything. Yusuf's skills.list, the
// vault's wiki/skills notes and the Knowledge & Skills screens all read this.

export interface SkillCard {
  id: string;
  name: string;
  domain: SkillDomain | "";
  domainName: string;
  category: string;
  kind: SkillKind;
  status: SkillStatus;
  version: string | null;
  /** Purpose and competencies, from the SKILL.md description and Purpose section. */
  purpose: string;
  /** Agents assigned the skill in the catalog, sorted. */
  agents: string[];
  /** Atlas capabilities the method uses, with their plain names. */
  tools: { id: string; label: string }[];
  /** Each "## Section" body of the SKILL.md, trimmed; empty when not written. */
  inputs: string;
  instructions: string;
  outputs: string;
  validation: string;
  safety: string;
  risk: string | null;
  approvals: string[];
  standard: number | null;
  lastReview: string | null;
  reviewDue: string | null;
  /** What still stops this card being complete; empty when it meets the current standard. */
  gaps: string[];
  reference: string | null;
}

/** The body of one "## heading" section, without the heading. */
export function section(body: string, heading: string): string {
  const parts = body.split(/^## /m);
  const hit = parts.find((p) => p.split("\n", 1)[0].trim() === heading);
  return hit ? hit.slice(hit.indexOf("\n") + 1).trim() : "";
}

const addDays = (date: string, days: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Agent ids assigned each skill, from catalog entries' registry.skills (retired agents left out). */
export function assignments(agents: readonly Pick<Agent, "id" | "status" | "registry">[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const a of agents) {
    if (a.status === "retired") continue;
    const s = a.registry?.skills;
    if (!s) continue;
    for (const t of SKILL_TIERS) for (const id of s[t]) out.set(id, [...(out.get(id) ?? []), a.id].sort());
  }
  return out;
}

export function skillCard(s: SkillEntry, agents: readonly Pick<Agent, "id" | "status" | "registry">[], reg: SkillRegistry = SKILL_REGISTRY, today = new Date().toISOString().slice(0, 10)): SkillCard {
  const pkg = reg.packages.get(s.id);
  const body = pkg?.body ?? "";
  const purpose = [pkg?.description ?? "", section(body, "Purpose")].filter(Boolean).join(" ").trim();
  const reviewDue = s.review ? addDays(s.review.last, s.review.everyDays) : null;
  const gaps: string[] = [];
  if (s.status === "planned") gaps.push("Planned: named in the library, not built, never runnable.");
  else if (s.kind === "executable") {
    if ((s.standard ?? 1) < CURRENT_STANDARD) gaps.push(`Meets standard ${s.standard ?? 1}; needs "## Safety restrictions" and a new version for standard ${CURRENT_STANDARD}.`);
    if (!s.provenance?.reviewedBy) gaps.push("Text not yet reviewed by Khaneil (merging its pull request is that review).");
  }
  if (reviewDue && reviewDue < today) gaps.push(`Review overdue since ${reviewDue}.`);
  return {
    id: s.id,
    name: s.name,
    domain: s.domain,
    domainName: s.domain ? SKILL_DOMAIN_NAMES[s.domain] : "Not set",
    category: s.category,
    kind: s.kind,
    status: s.status,
    version: s.version ?? null,
    purpose,
    agents: assignments(agents).get(s.id) ?? [],
    tools: s.tools.map((id) => ({ id, label: capability(id)?.name ?? id })),
    inputs: section(body, "Inputs"),
    instructions: section(body, "Method"),
    outputs: section(body, "Deliverable"),
    validation: section(body, "Quality requirements"),
    safety: section(body, "Safety restrictions"),
    risk: s.risk ?? null,
    approvals: s.approvals,
    standard: s.kind === "executable" && s.status !== "planned" ? (s.standard ?? 1) : null,
    lastReview: s.review?.last ?? null,
    reviewDue,
    gaps,
    reference: s.reference ?? null,
  };
}

export interface DomainCoverage {
  domain: SkillDomain;
  name: string;
  approved: number;
  planned: number;
  /** Approved executable skills at least one active agent is assigned. */
  staffed: number;
}

/** Per domain: how many skills are usable, planned and actually assigned. A domain with 0 approved is a competency gap. */
export function domainCoverage(agents: readonly Pick<Agent, "id" | "status" | "registry">[], reg: SkillRegistry = SKILL_REGISTRY): DomainCoverage[] {
  const assigned = assignments(agents);
  return SKILL_DOMAINS.map((d) => {
    const inD = reg.skills.filter((s) => s.domain === d && s.status !== "retired");
    const ok = inD.filter((s) => s.status === "approved");
    return { domain: d, name: SKILL_DOMAIN_NAMES[d], approved: ok.length, planned: inD.filter((s) => s.status === "planned").length, staffed: ok.filter((s) => s.kind === "executable" && (assigned.get(s.id)?.length ?? 0) > 0).length };
  });
}
