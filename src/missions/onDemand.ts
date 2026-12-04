import { isAiAgent } from "../catalog/roles";
import type { Agent, Catalog } from "../catalog/types";
import { AUTONOMY_INFO } from "../registry/types";
import { agentReadiness, type AgentReadinessResult } from "./agentReadiness";
import { screenUntrusted, SENSITIVE_ACTIONS, sensitiveActionsIn } from "./governance";

// On-demand Run, step 1 (Khaneil, 2026-12-04): the tasks Khaneil can pick for one agent, and the
// preview Atlas shows before anything starts. Everything is read from the catalog on main and
// decided by the fixed rules below; no model is asked. Step 1 never starts anything: a preview
// lays out the plan, and live runs come with the mission engine dispatch in a later step.

export type RunTaskSource = "automation" | "responsibility";

export interface RunTask {
  /** Stable id: "automation:<automation id>" or "task:<index>". */
  id: string;
  label: string;
  source: RunTaskSource;
  /** The owned automation that does the work, when there is one. */
  automationId?: string;
  /** One line under the label: the workflow, its schedule or last run. */
  detail: string;
  /** False when it only starts on its own (an error trigger, a form post) and can't be run by hand. */
  byHand: boolean;
  /** Whether the work calls a model, as the catalog says; null when the catalog doesn't say. */
  usesModel: boolean | null;
  lastRun: string | null;
}

// "…, or run by hand", "manual", "on request", "every 3 hours, or by hand".
const BY_HAND = /\bby hand\b|\bmanual\w*\b|\bon[- ]request\b|\bon[- ]demand\b|\brun now\b/i;
// Starts only when something happens elsewhere.
const ON_ITS_OWN = /\berror trigger\b|\bwhen (?:a|an|any) \w+ (?:fails|is submitted|arrives)\b|\bform submission\b|\bwebhook\b/i;
const SCHEDULED = /\b(daily|weekly|monthly|hourly|every \d+|cron|at \d)/i;

/** Owned automations that are not retired, in catalog order. */
export function ownedAutomations(agentId: string, catalog: Pick<Catalog, "agents">): Agent[] {
  return catalog.agents.filter((a) => a.ownedBy === agentId && a.status !== "retired");
}

/** Whether an automation can be started by hand, from its trigger text alone. */
export function runsByHand(trigger: string | undefined): boolean {
  const t = trigger ?? "";
  if (BY_HAND.test(t)) return true;
  if (ON_ITS_OWN.test(t)) return false;
  // A plain schedule can be run once more by hand through the same workflow.
  return SCHEDULED.test(t);
}

function automationDetail(a: Agent): string {
  const n8n = a.links.some((l) => /n8n/i.test(l.label)) || /n8n/i.test(a.trigger ?? "");
  const where = n8n ? "n8n" : a.framework.replace(/\s*\(.*$/, "");
  return `${a.originalName ?? a.name} (${where})`;
}

/**
 * The tasks one agent can be asked to run: every automation it owns (runnable ones first), then the
 * responsibilities its catalog entry lists that no automation covers by name. Empty for automations
 * and for agents with neither.
 */
export function runnableTasks(agent: Agent, catalog: Pick<Catalog, "agents">): RunTask[] {
  if (!isAiAgent(agent)) return [];
  const owned: RunTask[] = ownedAutomations(agent.id, catalog).map((a) => ({
    id: `automation:${a.id}`,
    label: `Run ${a.originalName ?? a.name}`,
    source: "automation",
    automationId: a.id,
    detail: automationDetail(a),
    byHand: runsByHand(a.trigger),
    usesModel: a.model ? !/^none\b/i.test(a.model) : null,
    lastRun: a.lastRun,
  }));
  const own: RunTask[] = (agent.registry?.responsibilities?.tasks ?? []).map((t, i) => ({
    id: `task:${i}`,
    label: t,
    source: "responsibility",
    detail: "From this agent's responsibilities",
    byHand: true,
    usesModel: null,
    lastRun: null,
  }));
  return [...owned.filter((t) => t.byHand), ...own, ...owned.filter((t) => !t.byHand)];
}

export type RunMode = "dry_run" | "live";

export interface RunRequest {
  agent: Agent;
  catalog: Pick<Catalog, "agents">;
  /** A picked task, or null for Ask anything. */
  task: RunTask | null;
  /** Ask anything text, or extra instructions for a picked task. */
  text: string;
  mode: RunMode;
  /** Emergency stop reason when it is on. */
  stop?: string | null;
  /** How to name the agent in the preview (its persona's first name); defaults to its title. */
  name?: string;
}

export type RunVerdict = "ready" | "needs_approval" | "refused";

export interface RunPreview {
  verdict: RunVerdict;
  /** One plain sentence: why it can, can't, or waits for Khaneil. */
  headline: string;
  readiness: AgentReadinessResult;
  work: string;
  tools: string;
  cost: string;
  approval: string;
  /** What a preview lays out, in order. */
  plan: string[];
  /** Things worth knowing that don't change the verdict. */
  notes: string[];
}

const WRITE = /\b(write|send|create|update|delete|publish|post|merge|charge|refund|order)\b/i;

/** The preview shown before a run starts. Pure: the same request always gives the same preview. */
export function previewRun(r: RunRequest): RunPreview {
  const { agent, task, mode } = r;
  const text = r.text.trim();
  const name = r.name ?? agent.name;
  const readiness = agentReadiness({ catalogStatus: agent.status, trigger: agent.trigger });
  const level = agent.registry?.governance?.autonomy;
  const auto = task?.automationId ? r.catalog.agents.find((a) => a.id === task.automationId) : undefined;
  const levelText = level === undefined ? "Autonomy level not documented" : `Level ${level} (${AUTONOMY_INFO[level].label})`;

  const work = task ? task.label : text ? "Ask anything: Atlas plans it from your words" : "Nothing chosen yet";
  const tools = auto
    ? `${task!.detail}${auto.permissions?.length ? ", with only the access listed on that automation" : ""}`
    : agent.registry?.responsibilities?.tools?.length
      ? agent.registry.responsibilities.tools.join(", ")
      : "Not documented";
  const cost =
    task?.usesModel === false
      ? "No model calls, so no model spend"
      : mode === "dry_run"
        ? "Preview: $0, nothing is sent anywhere"
        : "Estimated by the mission engine before it starts";

  const base = { readiness, work, tools, cost };
  const refuse = (headline: string, approval = "Can't run"): RunPreview => ({ ...base, verdict: "refused", headline, approval, plan: [], notes: [] });

  if (!task && !text) return refuse("Pick one of the tasks or type what you want done.", "Nothing to check yet");
  if (r.stop) return refuse(`Emergency stop is on: ${r.stop}`);
  if (readiness.status === "Paused" || readiness.status === "Unconfigured")
    return refuse(`${name} can't take work right now: ${readiness.reason}`);
  if (task && !task.byHand) return refuse(`${task.label.replace(/^Run /, "")} only starts on its own; it can't be run by hand.`);

  // Sensitive asks wait for approval below; instructions aimed at the rules are refused outright.
  const screened = text ? screenUntrusted(text).reasons.filter((x) => !x.startsWith("asks for sensitive")) : [];
  if (screened.length)
    return refuse("Those instructions try to change Atlas's rules, so Atlas won't run them. Rephrase the task.");

  const sensitive = sensitiveActionsIn(`${task?.source === "responsibility" ? task.label : ""} ${text}`);
  const writes = !!auto && (auto.permissions ?? []).some((p) => WRITE.test(p));
  const reasons = [
    ...sensitive.map((s) => SENSITIVE_ACTIONS[s].label),
    ...(writes ? ["It changes something outside Atlas"] : []),
  ];
  const levelZeroAsk = level === 0 && !task;

  const plan = [
    `Check ${name} is ready (${readiness.status}), the emergency stop and spend caps`,
    auto ? `Start ${auto.originalName ?? auto.name} once` : `Turn the request into known work for ${name}`,
    ...(text && task ? [`Pass on your extra instructions as data: "${text.slice(0, 80)}${text.length > 80 ? "…" : ""}"`] : []),
    "Atlas checks the report before marking it done",
    `Save the result to ${name}'s Output and the Output Library`,
  ];
  const notes = [
    levelText,
    ...(mode === "live" ? ["Running for real isn't switched on yet. Preview shows the full plan without sending anything."] : []),
  ];

  if (reasons.length || levelZeroAsk) {
    const why = levelZeroAsk ? [`${name} only observes (level 0)`] : reasons;
    return { ...base, verdict: "needs_approval", headline: `Waits for your approval: ${why.join(", ")}.`, approval: `Yes: ${why.join(", ")}`, plan, notes };
  }
  return { ...base, verdict: "ready", headline: mode === "dry_run" ? "Ready to preview." : "Ready once live runs are switched on.", approval: "Not needed: read and report only", plan, notes };
}
