import { authorize } from "../intelligence/capabilities";
import { checkApproval, type ActionApproval } from "./approval";
import { contractFor, RISK_LABEL, type RiskClass } from "./tools";
import { checkUrl } from "./urlGuard";

// Structured action plans (ATLAS-EXEC-001). A model (Gemini on the free tier, or Claude through the gateway)
// may PROPOSE one; nothing in it is trusted. This check is the only way a plan becomes runnable: plain
// rules, in order, and the first failure refuses the whole plan. The model can't pick a lower risk than
// the tool's, add a domain, raise a limit, or name a tool that isn't in the registry.

export interface ActionPlan {
  missionId: string;
  taskId: string;
  agentId: string;
  objective: string;
  tool: string;
  action: string;
  targets: string[];
  params: Record<string, string | number | boolean>;
  expectedOutcome: string;
  risk: number;
  estimatedUsd: number;
  verification: string[];
  maxAttempts: number;
}

/** Parameters each tool accepts, with their allowed values. Anything else is refused. */
const PARAMS: Record<string, Record<string, (v: unknown) => boolean>> = {
  "web.extract": { onlyMainContent: (v) => typeof v === "boolean" },
  "browser.verify": {
    expectText: (v) => typeof v === "string" && v.length > 0 && v.length <= 200,
    fullPage: (v) => typeof v === "boolean",
    viewport: (v) => v === "desktop" || v === "phone",
  },
};

export type PlanDecision =
  | { ok: true; risk: RiskClass; targets: string[]; reason: string }
  | { ok: false; reason: string };

const str = (v: unknown, max: number) => typeof v === "string" && v.trim().length > 0 && v.length <= max;

/** Shape only: what a model returned, before any rule. */
export function parsePlan(raw: unknown): { ok: true; plan: ActionPlan } | { ok: false; reason: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, reason: "The plan must be a JSON object." };
  const p = raw as Record<string, unknown>;
  for (const k of ["missionId", "taskId", "agentId", "tool", "action"]) if (!str(p[k], 120)) return { ok: false, reason: `${k} is missing.` };
  for (const k of ["objective", "expectedOutcome"]) if (!str(p[k], 1_000)) return { ok: false, reason: `${k} is missing or too long.` };
  if (!Array.isArray(p.targets) || !p.targets.length || p.targets.length > 10 || !p.targets.every((t) => str(t, 2_000))) return { ok: false, reason: "targets must list 1 to 10 URLs." };
  if (!p.params || typeof p.params !== "object" || Array.isArray(p.params)) return { ok: false, reason: "params must be an object." };
  if (!Object.values(p.params).every((v) => ["string", "number", "boolean"].includes(typeof v))) return { ok: false, reason: "params may only hold text, numbers or true/false." };
  if (!Number.isInteger(p.risk) || (p.risk as number) < 0 || (p.risk as number) > 4) return { ok: false, reason: "risk must be 0 to 4." };
  if (typeof p.estimatedUsd !== "number" || !Number.isFinite(p.estimatedUsd) || p.estimatedUsd < 0) return { ok: false, reason: "estimatedUsd must be a number of at least 0." };
  if (!Array.isArray(p.verification) || !p.verification.length || !p.verification.every((v) => str(v, 300))) return { ok: false, reason: "verification must list how the result will be checked." };
  if (!Number.isInteger(p.maxAttempts) || (p.maxAttempts as number) < 1) return { ok: false, reason: "maxAttempts must be at least 1." };
  return { ok: true, plan: p as unknown as ActionPlan };
}

export async function validatePlan(raw: unknown, ctx: { approval?: ActionApproval | null; missionBudgetUsd: number; now: number }): Promise<PlanDecision> {
  const parsed = parsePlan(raw);
  if (!parsed.ok) return parsed;
  const p = parsed.plan;
  const contract = contractFor(p.tool);
  if (!contract) return { ok: false, reason: `No execution tool called "${p.tool}" exists in Atlas.` };
  const { tool } = contract;
  const auth = authorize(p.agentId, p.tool);
  if (!auth.ok) return { ok: false, reason: auth.error };
  if (!tool.actions.includes(p.action)) return { ok: false, reason: `${tool.id} has no "${p.action}" action.` };
  const allowed = PARAMS[tool.id] ?? {};
  for (const [k, v] of Object.entries(p.params)) {
    if (!allowed[k]) return { ok: false, reason: `${tool.id} doesn't take a "${k}" parameter.` };
    if (!allowed[k](v)) return { ok: false, reason: `"${k}" has a value ${tool.id} doesn't accept.` };
  }
  if (p.targets.length > (tool.limits.pagesPerRun ?? 1)) return { ok: false, reason: `${tool.id} opens at most ${tool.limits.pagesPerRun} pages a run.` };
  const targets: string[] = [];
  for (const t of p.targets) {
    const v = checkUrl(t, tool.domains);
    if (!v.ok) return { ok: false, reason: v.reason };
    targets.push(v.url.toString());
  }
  // The model may ask for more caution, never less.
  const risk = Math.max(p.risk, tool.risk) as RiskClass;
  if (p.estimatedUsd > tool.maxUsd || p.estimatedUsd > ctx.missionBudgetUsd) return { ok: false, reason: `Estimated cost $${p.estimatedUsd} is over the tool's $${tool.maxUsd} limit or the mission budget.` };
  if (p.maxAttempts > tool.retry.max + 1) return { ok: false, reason: `${tool.id} allows at most ${tool.retry.max + 1} attempts.` };
  const approval = await checkApproval({ tool: tool.id, action: p.action, target: targets.join(" "), params: p.params, maxCostUsd: p.estimatedUsd, scope: { missionId: p.missionId, taskId: p.taskId } }, risk, ctx.approval, ctx.now);
  if (!approval.ok) return approval;
  return { ok: true, risk, targets, reason: `${RISK_LABEL[risk]}: ${approval.reason}` };
}
