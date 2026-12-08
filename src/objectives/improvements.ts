import type { ObjectiveRecord } from "./goalEngine";
import type { EvalResult } from "./evaluation";
import { teamFor } from "./workKinds";
import type { AgentFact } from "./goalEngine";

// Atlas Intelligence 2.0, Phase 8: improvement proposals. Atlas looks at what got in an objective's
// way (a team member missing tools or not ready, a blocker, a question it keeps having to ask, an
// evaluation case that fails) and proposes the fix in plain words, with the evidence it saw. A
// proposal is a suggestion for Khaneil: it never changes a grant, the catalog or a workflow itself,
// and anything that would is marked as needing his approval. No model, no invented numbers.

export type ProposalKind = "grant" | "readiness" | "plan" | "input" | "evaluation";
export interface Proposal {
  /** Stable, so the same finding isn't proposed twice: kind:subject. */
  id: string;
  kind: ProposalKind;
  title: string;
  why: string;
  evidence: string;
  needsApproval: boolean;
}

export function proposalsFor(o: ObjectiveRecord, agents: readonly AgentFact[], evals: readonly EvalResult[] = []): Proposal[] {
  const out = new Map<string, Proposal>();
  const add = (p: Proposal) => out.has(p.id) || out.set(p.id, p);

  for (const m of o.team) {
    if (m.missingTools.length)
      add({ id: `grant:${m.agentId}`, kind: "grant", title: `Grant ${m.person} ${m.missingTools.length === 1 ? "one tool" : `${m.missingTools.length} tools`} for live runs`, why: `${m.person} is on this plan but isn't granted ${m.missingTools.join(", ")}, so a live run would stop at their step.`, evidence: `Capability grants · ${m.tasks.join("; ")}`, needsApproval: true });
    if (!m.eligible) {
      const req = o.requiredCapabilities.find((r) => m.capabilities.includes(r.label));
      const alt = req ? teamFor(req.work, agents).find((c) => c.eligible && c.agentId !== m.agentId) : undefined;
      add({ id: `readiness:${m.agentId}`, kind: "readiness", title: alt ? `Let ${alt.person} cover for ${m.person}` : `Get ${m.person} ready to take work`, why: `${m.person}: ${m.readinessReason}${alt ? ` ${alt.person} ${alt.why.charAt(0).toLowerCase()}${alt.why.slice(1)}` : ""}`, evidence: "Agent readiness from the catalog", needsApproval: !!alt });
    }
  }
  for (const p of o.executionPlan.problems) add({ id: `plan:${p.slice(0, 60)}`, kind: "plan", title: "Fix the plan before approving it", why: p, evidence: "Plan checks", needsApproval: false });
  for (const q of o.missingInfo.filter((x) => x.field === "target" || x.field === "baseline"))
    add({ id: `input:${q.field}`, kind: "input", title: q.field === "target" ? "Set a number for success" : "Record where you start from", why: q.question, evidence: "Objective checks", needsApproval: false });
  for (const e of evals.filter((x) => !x.passed)) add({ id: `evaluation:${e.id}`, kind: "evaluation", title: `Fix how Atlas reads "${e.id}"`, why: e.why.join("; "), evidence: "Goal Engine evaluation set", needsApproval: false });
  return [...out.values()];
}
