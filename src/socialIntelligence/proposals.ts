import type { DepartmentId } from "../missions/types";
import { CONSEQUENTIAL } from "./serendipity";
import type { IntelligenceParticipant, Opportunity, OpportunityKind, RiskLevel, TaskProposal } from "./types";

/**
 * Turns an opportunity into a proposed Task Center task. A proposal is only ever a proposal: it waits for Khaneil,
 * whatever the agents' autonomy, and a social conversation can never authorize a deployment, purchase, outside
 * message, financial transaction or any other consequential action (docs/social-intelligence/governance.md).
 */

const LEAD_DEPARTMENT: Record<OpportunityKind, DepartmentId[]> = {
  career: ["personal_career", "ai_engineering"],
  product: ["product_growth", "business_operations"],
  business: ["business_operations", "product_growth"],
  workflow: ["agent_operations", "command_center"],
  automation: ["agent_operations", "ai_engineering"],
  infrastructure: ["command_center", "security_infrastructure"],
  security: ["security_infrastructure"],
  research: ["ai_engineering", "business_operations"],
};

/** Who should own it: the participant whose department leads this kind of work, else the first contributor. */
export function responsibleFor(o: Opportunity, people: readonly IntelligenceParticipant[]): IntelligenceParticipant | undefined {
  const order = LEAD_DEPARTMENT[o.kind];
  const ranked = [...people].sort((a, b) => {
    const ia = a.department ? order.indexOf(a.department) : -1, ib = b.department ? order.indexOf(b.department) : -1;
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || Number(o.contributors.includes(b.id)) - Number(o.contributors.includes(a.id)) || a.id.localeCompare(b.id);
  });
  return ranked[0];
}

/** atlas.tasks.dedupe_key allows [A-Za-z0-9._:-]{3,160}. One open proposal per opportunity. */
export const proposalKey = (o: Opportunity) => `social:${o.fingerprint}`;

export function proposeTask(o: Opportunity, people: readonly IntelligenceParticipant[], now: number): TaskProposal | null {
  if (o.status === "dismissed" || o.status === "archived") return null;
  const lead = responsibleFor(o, people);
  if (!lead) return null;
  const text = `${o.title} ${o.summary}`;
  const consequential = CONSEQUENTIAL.test(text);
  const approvalReasons = ["Proposed by a social-intelligence session: Khaneil approves before any work starts"];
  if (consequential) approvalReasons.push("Mentions publishing, launching, paying or messaging: those steps stay Khaneil's");
  if (o.status === "hypothesis") approvalReasons.push("Rests on unverified findings: verify them first");
  const risk: RiskLevel = consequential ? "medium" : o.status === "hypothesis" ? "medium" : "low";
  return {
    id: `prop-${o.fingerprint}`,
    dedupeKey: proposalKey(o),
    objective: o.kind === "career" ? `Draft a plan for: ${o.title.replace(/^Toward "([^"]+)".*$/, "$1")}` : `Assess and plan: ${o.title}`,
    sessionId: o.sessionId,
    opportunityId: o.id,
    evidence: o.evidence,
    responsible: lead.id,
    collaborators: people.filter((p) => p.id !== lead.id).map((p) => p.id),
    expectedOutcome: "A short written plan with the evidence it rests on, for Khaneil to approve or decline. Nothing is published or changed outside Atlas.",
    priority: o.score.total >= 0.8 ? "high" : "normal",
    effort: o.departments.length >= 3 ? "medium" : "small",
    risk,
    requiresApproval: true,
    approvalReasons,
    goals: o.goals,
    createdAt: now,
  };
}
