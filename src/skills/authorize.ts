import { AGENT_GRANTS } from "../intelligence/capabilities";
import { SKILL_REGISTRY, skillById } from "./registry";
import type { SkillProvider, SkillRegistry } from "./types";

// Deterministic skill authorization. A model never decides any of this: the Skill Runner and the
// server gateway call it before any provider is contacted, and a refusal names the rule that refused.
// Order matters only for which reason is reported first; every rule must pass.

export type RefusalRule = "unknown_skill" | "not_executable" | "not_approved" | "not_assigned" | "tool_not_granted" | "provider_not_allowed" | "approval_missing" | "over_budget";

export type Authorization =
  | { ok: true; skillId: string; version: string }
  | { ok: false; skillId: string; rule: RefusalRule; reason: string };

export interface AuthorizeRequest {
  agentId: string;
  skillId: string;
  /** Skill ids assigned to the agent in its catalog entry. */
  assigned: readonly string[];
  /** The provider the run would use; omitted for rules-only runs. */
  provider?: SkillProvider;
  /** Sensitive categories Khaneil approved for this run. */
  approved?: readonly string[];
  /** What this skill has already spent for this agent today, in dollars and runs. */
  spentToday?: { usd: number; runs: number };
  /** Tool grants; defaults to AGENT_GRANTS (tests pass their own). */
  grants?: Readonly<Record<string, readonly string[]>>;
  registry?: SkillRegistry;
}

export function authorizeSkill(req: AuthorizeRequest): Authorization {
  const reg = req.registry ?? SKILL_REGISTRY;
  const no = (rule: RefusalRule, reason: string): Authorization => ({ ok: false, skillId: req.skillId, rule, reason });
  const s = skillById(req.skillId, reg);
  if (!s) return no("unknown_skill", `${req.skillId} is not in the skill registry`);
  if (s.kind === "reference") return no("not_executable", `${s.name} is reference knowledge; agents read it, they don't run it`);
  // Tool skills run only in the tool sandbox (ATLAS-AGENT-DEV-001), which is not built or switched on yet.
  if (s.kind === "tool") return no("not_executable", `${s.name} runs only inside a crew job, in the Oracle tool sandbox, never as a skill run`);
  if (s.status !== "approved" || !s.version) return no("not_approved", `${s.name} is ${s.status}, not approved`);
  if (!req.assigned.includes(s.id)) return no("not_assigned", `${req.agentId} is not assigned ${s.name}`);
  const granted = (req.grants ?? AGENT_GRANTS)[req.agentId] ?? [];
  const missing = s.tools.filter((t) => !granted.includes(t));
  if (missing.length) return no("tool_not_granted", `${req.agentId} lacks ${missing.join(", ")} for ${s.name}`);
  if (s.modelTier && s.modelTier > 0) {
    if (!req.provider) return no("provider_not_allowed", `${s.name} needs a model provider`);
    if (!s.providers.includes(req.provider)) return no("provider_not_allowed", `${s.name} does not allow ${req.provider}`);
  }
  const missingApproval = s.approvals.filter((a) => !(req.approved ?? []).includes(a));
  if (s.risk === "high" && !(req.approved ?? []).length) return no("approval_missing", `${s.name} is high risk; Khaneil approves each run`);
  if (missingApproval.length) return no("approval_missing", `${s.name} needs Khaneil's approval for ${missingApproval.join(", ")}`);
  if (s.budget) {
    const spent = req.spentToday ?? { usd: 0, runs: 0 };
    if (spent.runs >= s.budget.maxRunsDay) return no("over_budget", `${s.name} already ran ${spent.runs} times today (limit ${s.budget.maxRunsDay})`);
    if (spent.usd + s.budget.perRunUsd > s.budget.perRunUsd * s.budget.maxRunsDay + 1e-9) return no("over_budget", `${s.name} would pass its daily budget`);
  }
  return { ok: true, skillId: s.id, version: s.version };
}

/** Every skill id an agent is assigned, flattened from its catalog tiers. */
export const assignedIds = (skills: { foundational: string[]; departmental: string[]; specialized: string[] } | undefined): string[] =>
  skills ? [...skills.foundational, ...skills.departmental, ...skills.specialized] : [];
