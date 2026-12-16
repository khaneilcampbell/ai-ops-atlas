// What the decision routes return (GET /api/missions/decisions[/<id>]), shared by the server
// (server/decisions/engine.ts view(), actions.ts actionsFor()) and the Decision Center card.

import type { DecisionState } from "./lifecycle";
import type { ProposalInput } from "./proposal";

export interface DecisionView {
  id: string;
  code: string;
  kind: string;
  state: DecisionState;
  stateLabel: string;
  stateReason: string | null;
  title: string;
  area: string;
  goalId: string | null;
  missionId: string | null;
  objective: string | null;
  decisionOwner: string;
  proposingAgent: string;
  reviewers: string[];
  problem: string | null;
  recommendation: string | null;
  alternatives: { label: string; why_not: string }[];
  /** The proposing agent's stated confidence; null on proposals filed before 2026-12-16. */
  confidence: "low" | "medium" | "high" | null;
  /** When the outcome is reviewed (YYYY-MM-DD); null on older proposals. */
  reviewOn: string | null;
  evidence: ProposalInput["evidence"];
  assumptions: string[];
  benefits: string | null;
  costs: ProposalInput["costs"];
  risks: ProposalInput["risks"];
  dependencies: string[];
  actionPlan: (ProposalInput["actionPlan"][number] & { targetSystem: string; expectedChange: string; verificationMethod: string; rollback: string })[];
  maxCostUsd: number;
  successCriteria: string[];
  verificationMethod: string | null;
  approvalRequirements: string | null;
  reassessIf: string[];
  conditions: { note: string; maxCostUsd?: number } | null;
  approvalId: string | null;
  version: number;
  expiresAt: string | null;
  deferredUntil: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}


export interface DecisionEventView {
  event: string;
  from_state: string | null;
  to_state: string | null;
  actor: string;
  note: string | null;
  detail: Record<string, unknown>;
  proposal_version: number | null;
  created_at: string | null;
}

export interface ActionVerificationView {
  action_id: string;
  level: "attempted" | "reported_succeeded" | "state_confirmed" | "accepted" | "outcome_achieved" | "objective_advanced";
  passed: boolean;
  evidence_kind: string;
  evidence: Record<string, unknown>;
  checker: string;
  note: string | null;
  checked_at: string;
}

export interface ActionView {
  id: string;
  key: string;
  agent: string;
  tool: string;
  operation: string;
  targetSystem: string;
  params: Record<string, unknown>;
  state: string;
  attempts: number;
  idempotencyKey: string;
  expectedChange: string;
  verificationMethod: string;
  rollback: string | null;
  result: Record<string, unknown> | null;
  error: string | null;
  sentAt: string | null;
  verifications: ActionVerificationView[];
}

export interface DecisionDetail {
  decision: DecisionView;
  events: DecisionEventView[];
  actions: ActionView[];
}
