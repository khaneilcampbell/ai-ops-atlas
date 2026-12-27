import { RISK_APPROVAL, type RiskClass } from "./tools";
import type { SensitiveCategory } from "../tasks/types";

// Approval binding (ATLAS-EXEC-001). An approval covers one exact action: the tool, the action, the target,
// the parameters, the most it may cost and the scope. Atlas stores the sha256 of that and an expiry; at run
// time it recomputes the hash from what is about to run. Any change (another URL, another payload, a higher
// cost) gives another hash, so the old approval no longer covers it. Approval is never inferred from a
// mission objective or from what a model says.

export interface BoundAction {
  tool: string;
  action: string;
  target: string;
  params: Record<string, unknown>;
  maxCostUsd: number;
  /** Mission and task the approval is for. */
  scope: { missionId: string; taskId: string };
}

export interface ActionApproval {
  hash: string;
  categories: SensitiveCategory[];
  approvedBy: "khaneil";
  approvedAt: string;
  expiresAt: string;
  /** Risk 4 only: a second, separate confirmation, recorded after the first approval. */
  confirmedAt?: string;
}

/** JSON with object keys sorted at every level, so the same action always hashes the same. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}

export async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const actionHash = (a: BoundAction) => sha256Hex(canonical(a));

export type ApprovalVerdict = { ok: true; reason: string } | { ok: false; reason: string };

/** Whether this exact action may run now at this risk class. */
export async function checkApproval(a: BoundAction, risk: RiskClass, approval: ActionApproval | null | undefined, now: number): Promise<ApprovalVerdict> {
  const need = RISK_APPROVAL[risk];
  if (!need.length) return { ok: true, reason: "This risk class runs on the agent's grant alone." };
  if (!approval) return { ok: false, reason: `Risk ${risk} needs Khaneil's approval for this exact action.` };
  if (approval.approvedBy !== "khaneil") return { ok: false, reason: "Only Khaneil can approve an outside action." };
  if (!(Date.parse(approval.expiresAt) > now)) return { ok: false, reason: "The approval has expired; ask again." };
  if (Date.parse(approval.approvedAt) > now) return { ok: false, reason: "The approval is dated in the future." };
  const missing = need.filter((c) => !approval.categories.includes(c));
  if (missing.length) return { ok: false, reason: `The approval doesn't cover ${missing.join(", ")}.` };
  if ((await actionHash(a)) !== approval.hash) return { ok: false, reason: "The action changed after it was approved (target, payload, cost or scope); it needs a new approval." };
  if (risk === 4 && !(approval.confirmedAt && Date.parse(approval.confirmedAt) > Date.parse(approval.approvedAt) && Date.parse(approval.confirmedAt) <= now)) {
    return { ok: false, reason: "Financial or destructive actions need a second, separate confirmation." };
  }
  return { ok: true, reason: "Approved for this exact action." };
}
