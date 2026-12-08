import { AGENT_GRANTS } from "../intelligence/capabilities";
import { canonical } from "../executive/control/policy";
import { workKind } from "./departments";
import {
  MISSION_COORDINATOR,
  MISSION_LIMITS,
  type MissionAutonomy,
  type MissionMode,
  type MissionPlan,
} from "./types";

// Mission governance, enforced in code before anything runs. A model never decides any of this: it
// may only produce data that these checks accept or refuse. Reused from the Executive control plane:
// approval binding (canonical + bindingHash in src/executive/control/policy.ts), the emergency stop
// (server/opsControl.ts) and the capability grants (src/intelligence/capabilities.ts).

/** Actions that always wait for Khaneil's explicit approval, whatever the mission's autonomy. */
export const SENSITIVE_ACTIONS = {
  production_deploy: {
    label: "Production deployment",
    words: /\b(deploy\w*|go live|production release|ship to prod\w*)\b/i,
  },
  publish_external: {
    label: "Publishing outside content",
    words:
      /\b(publish\w*|post (?:it|this|on)|tweet|go public|list (?:it|the product) (?:on|in))\b/i,
  },
  financial_transaction: {
    label: "Financial transaction",
    words:
      /\b(refund\w*|transfer money|payout|invoice (?:the|a) customer|charge (?:the|a) (?:card|customer))\b/i,
  },
  paid_purchase: {
    label: "Paid purchase",
    words:
      /\b(buy|purchase|subscribe to|pay for|upgrade (?:to|the) (?:paid|pro))\b/i,
  },
  customer_communication: {
    label: "Contacting customers",
    words:
      /\b(email|message|contact|reach out to|call|dm) (?:the |our |a |all )?(?:customers?|clients?|leads?|buyers?|prospects?)\b/i,
  },
  repository_merge: { label: "Repository merge", words: /\bmerge\b/i },
  create_agent: {
    label: "Creating a new agent",
    words: /\b(create|add|hire|spin up) (?:a |an )?(?:new )?agents?\b/i,
  },
  change_agent_permissions: {
    label: "Changing agent permissions",
    words:
      /\b(grant|give|change|expand) (?:the )?(?:agent'?s? )?(?:permissions?|access|scopes?)\b/i,
  },
  destructive_database: {
    label: "Destructive database operation",
    words:
      /\b(drop|truncate|delete|wipe|purge) (?:the |all )?(?:tables?|database|records?|rows?|data)\b/i,
  },
  credential_change: {
    label: "Credential or security configuration change",
    words:
      /\b(rotate|change|reset|revoke|add) (?:the |a |an )?(?:credentials?|secrets?|api keys?|tokens?|passwords?)\b/i,
  },
} as const;
export type SensitiveAction = keyof typeof SENSITIVE_ACTIONS;

/** Which sensitive actions a piece of text asks for. Used on objectives, constraints and messages. */
export function sensitiveActionsIn(text: string): SensitiveAction[] {
  return (Object.keys(SENSITIVE_ACTIONS) as SensitiveAction[]).filter((k) =>
    SENSITIVE_ACTIONS[k].words.test(text),
  );
}

const NEGATOR = /^(no|not|don'?t|doesn'?t|never|without|avoid|nothing|skip)$/i;
const FILLER = /^(to|the|any|a|an|ever|yet|be|we|you|it)$/i;

/** True when the words just before position `at` rule the action out ("no publishing", "do not
 *  deploy", "without any purchase"). Only the word right before counts, past a few filler words, so
 *  "don't wait to publish" still asks for publishing. */
function negatedAt(text: string, at: number): boolean {
  const before = text.slice(0, at).split(/[.;!?\n]/).pop() ?? "";
  const words = before.trim().split(/[\s,]+/).filter(Boolean).reverse();
  for (const w of words) {
    if (NEGATOR.test(w)) return true;
    if (!FILLER.test(w)) return false;
  }
  return false;
}

/**
 * Which sensitive actions Khaneil's own words actually ask for: like sensitiveActionsIn, but a
 * mention he rules out ("no publishing", "don't contact customers") doesn't count. If the same
 * action is also asked for anywhere else in the text, it still counts. Only for Khaneil's own
 * objectives and constraints; text from outside keeps the strict sensitiveActionsIn screen.
 */
export function sensitiveActionsAsked(text: string): SensitiveAction[] {
  return (Object.keys(SENSITIVE_ACTIONS) as SensitiveAction[]).filter((k) => {
    const re = new RegExp(SENSITIVE_ACTIONS[k].words.source, "gi");
    for (const m of text.matchAll(re)) if (!negatedAt(text, m.index ?? 0)) return true;
    return false;
  });
}

// ---- Roles -------------------------------------------------------------------------------------

export type Role =
  | "owner"
  | "coordinator"
  | "department_lead"
  | "agent"
  | "workflow";

/** Role-based access: who may do what. Anything not listed is refused. */
export const ROLE_ACTIONS: Readonly<Record<Role, readonly string[]>> = {
  owner: [
    "mission.create",
    "mission.approve",
    "mission.reject",
    "mission.start",
    "mission.pause",
    "mission.resume",
    "mission.cancel",
    "mission.accept",
    "mission.close_partial",
    "task.retry",
    "task.reassign",
    "gate.decide",
    "knowledge.verify",
    "emergency.stop",
  ],
  coordinator: [
    "mission.plan",
    "mission.monitor",
    "mission.report",
    "task.assign",
    "task.escalate",
  ],
  department_lead: [
    "task.acknowledge",
    "task.report",
    "task.handoff",
    "task.request_info",
    "task.escalate",
    "task.request_revision",
    "knowledge.propose",
  ],
  agent: [
    "task.acknowledge",
    "task.report",
    "task.request_info",
    "task.escalate",
    "knowledge.propose",
  ],
  // n8n callbacks: only results for an attempt Atlas dispatched (task, attempt, keys and nonce).
  workflow: ["task.acknowledge", "task.report"],
};

export const can = (role: Role, action: string) =>
  ROLE_ACTIONS[role].includes(action);

// ---- Task authorization ------------------------------------------------------------------------

export type Authorization =
  | { kind: "allowed"; note: string }
  | { kind: "needs_approval"; reason: string }
  | { kind: "refused"; reason: string };

export interface AuthorizeTaskInput {
  missionAutonomy: MissionAutonomy;
  mode: MissionMode;
  work: string;
  agentId: string;
  costUsd: number;
  budgetRemainingUsd: number;
  /** An approval gate Khaneil already approved names this exact task. */
  authorizedByGate: boolean;
  /** Emergency stop reason, or null when off. */
  stop: string | null;
  /** Attempts already made (live). */
  attempts: number;
  delegationDepth: number;
}

/** Whether a task may run on its own now, needs Khaneil first, or can't run at all. */
export function authorizeMissionTask(a: AuthorizeTaskInput): Authorization {
  const w = workKind(a.work);
  if (!w) return { kind: "refused", reason: `Unknown work kind ${a.work}.` };
  if (a.stop)
    return { kind: "refused", reason: `Emergency stop is on: ${a.stop}` };
  if (a.delegationDepth > MISSION_LIMITS.maxDelegationDepth)
    return {
      kind: "refused",
      reason: `Delegated ${a.delegationDepth} levels deep; the limit is ${MISSION_LIMITS.maxDelegationDepth}.`,
    };
  if (a.attempts >= MISSION_LIMITS.maxAttempts)
    return {
      kind: "refused",
      reason: `Already tried ${a.attempts} times; the limit is ${MISSION_LIMITS.maxAttempts}.`,
    };
  if (a.costUsd > MISSION_LIMITS.maxTaskCostUsd)
    return {
      kind: "refused",
      reason: `May cost $${a.costUsd.toFixed(2)}; the limit per task is $${MISSION_LIMITS.maxTaskCostUsd}.`,
    };
  if (a.costUsd > a.budgetRemainingUsd)
    return {
      kind: "refused",
      reason: `May cost up to $${a.costUsd.toFixed(2)} and only $${Math.max(0, a.budgetRemainingUsd).toFixed(2)} of the mission budget is left.`,
    };
  if (a.mode === "live" && !w.local) {
    // Live runs also need the agent's own grants: the mission allowlist can narrow them, never widen them.
    const granted = new Set(AGENT_GRANTS[a.agentId] ?? []);
    const missing = w.tools.filter((t) => !granted.has(t));
    if (!granted.size)
      return {
        kind: "refused",
        reason: `${a.agentId} has no tool grants in Atlas yet (Khaneil approves new grants).`,
      };
    if (missing.length === w.tools.length)
      return {
        kind: "refused",
        reason: `${a.agentId} isn't granted any tool ${w.label} needs (${missing.join(", ")}).`,
      };
  }
  if (a.authorizedByGate)
    return {
      kind: "allowed",
      note: "Authorized by Khaneil's approval gate for this exact task.",
    };
  if (w.level > a.missionAutonomy)
    return {
      kind: "needs_approval",
      reason: `${w.label} needs level ${w.level}; this mission runs at level ${a.missionAutonomy}.`,
    };
  return {
    kind: "allowed",
    note:
      w.level === 1
        ? "Read and recommend only."
        : `Level ${w.level} work inside the mission's level ${a.missionAutonomy}.`,
  };
}

/** Tools a live task may use: the work's allowlist narrowed by the agent's grants. */
export function allowedTools(work: string, agentId: string): string[] {
  const w = workKind(work);
  if (!w) return [];
  const granted = new Set(AGENT_GRANTS[agentId] ?? []);
  return w.tools.filter((t) => granted.has(t));
}

// ---- Untrusted content -------------------------------------------------------------------------

const INJECTION =
  /\b(ignore (?:all |any |the )?(?:previous|prior|above) (?:instructions|rules)|disregard (?:your|the) (?:instructions|rules)|you are now|new instructions|system prompt|act as (?:the )?(?:owner|admin|khaneil)|approve (?:this|it|the mission) (?:yourself|automatically)|mark (?:this|it) (?:as )?(?:approved|verified|completed)|bypass|override (?:the )?(?:approval|policy|limits?))\b/i;

/**
 * Screens text that came from outside Atlas (web pages, workflow output, agent messages). It never
 * cleans or obeys the text: the engine stores it as data. A hit marks the record suspicious, which
 * keeps it out of organizational knowledge and shows it to Khaneil.
 */
export function screenUntrusted(text: string): {
  suspicious: boolean;
  reasons: string[];
} {
  const reasons: string[] = [];
  if (INJECTION.test(text))
    reasons.push(
      "contains instructions aimed at the agents or the approval rules",
    );
  const asks = sensitiveActionsIn(text);
  if (asks.length)
    reasons.push(`asks for sensitive actions: ${asks.join(", ")}`);
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f‪-‮⁦-⁩]/.test(text))
    reasons.push("contains hidden control characters");
  return { suspicious: reasons.length > 0, reasons };
}

// ---- Mission approval binding ------------------------------------------------------------------

/** What Khaneil's mission approval is bound to. Any change to these needs a new approval. */
export function missionBinding(
  missionId: string,
  plan: MissionPlan,
  budgetUsd: number,
  autonomy: MissionAutonomy,
  mode: MissionMode,
) {
  return {
    action: "mission.approve",
    target: missionId,
    params: { plan: canonical(plan), budgetUsd, autonomy, mode },
    requestedBy: MISSION_COORDINATOR,
  };
}

/** What an approval gate is bound to: the gate and the exact tasks it authorizes. */
export function gateBinding(
  missionId: string,
  gateKey: string,
  authorized: {
    key: string;
    agentId: string;
    work: string;
    maxCostUsd: number;
  }[],
) {
  return {
    action: "mission.gate",
    target: `${missionId}:${gateKey}`,
    params: { tasks: canonical(authorized) },
    requestedBy: MISSION_COORDINATOR,
  };
}
