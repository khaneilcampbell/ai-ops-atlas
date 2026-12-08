import { isAiAgent } from "../catalog/roles";
import type { Agent, Catalog } from "../catalog/types";
import { AUTONOMY_INFO } from "../registry/types";
import { agentReadiness, type AgentReadinessResult } from "./agentReadiness";
import { screenUntrusted, SENSITIVE_ACTIONS, sensitiveActionsIn } from "./governance";
import { startableByWorkflowId } from "../n8n/startable";
import { MISSION_LIMITS } from "./types";

// On-demand Run, step 1 (Khaneil, 2026-12-04): the tasks Khaneil can pick for one agent, and the
// preview Atlas shows before anything starts. Everything is read from the catalog on main and
// decided by the fixed rules below; no model is asked. Preview never starts anything. Run now
// (step 2) goes one of two existing ways, never a new one: a task whose workflow is on the n8n start
// allow-list (src/n8n/startable.ts) starts through the signed start (server/n8nStart.ts: caps,
// emergency stop, idempotency, Touch ID on the Mac); anything else becomes an Organizational
// Mission (server/missions), which plans it and waits for Khaneil's approval, budget and stop.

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
  /** The n8n start allow-list key when Run now can start this workflow directly. */
  startKey?: string;
}

/** How Run now carries out a request. */
export type RunRoute = "n8n" | "mission";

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

/** n8n workflow ids an automation links to (…/workflow/<id>). */
export function n8nWorkflowIds(a: Pick<Agent, "links">): string[] {
  return a.links.map((l) => /\/workflow\/([A-Za-z0-9]{8,})/.exec(l.url)?.[1]).filter((x): x is string => !!x);
}

/** The allow-listed n8n start for an automation, when it has one. */
export function startKeyOf(a: Pick<Agent, "links">): string | undefined {
  for (const id of n8nWorkflowIds(a)) {
    const w = startableByWorkflowId(id);
    if (w) return w.key;
  }
  return undefined;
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
  const owned: RunTask[] = ownedAutomations(agent.id, catalog).map((a) => {
    const startKey = startKeyOf(a);
    return {
      id: `automation:${a.id}`,
      label: `Run ${a.originalName ?? a.name}`,
      source: "automation",
      automationId: a.id,
      detail: automationDetail(a),
      // On the signed start allow-list means Atlas can start it by hand, whatever its trigger says.
      byHand: !!startKey || runsByHand(a.trigger),
      usesModel: a.model ? !/^none\b/i.test(a.model) : null,
      lastRun: a.lastRun,
      ...(startKey ? { startKey } : {}),
    };
  });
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
  /** Which existing path Run now uses for this request. */
  route: RunRoute;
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
        : task?.startKey
          ? "That workflow's own cap and limits apply"
          : "The mission engine estimates it and holds it to the mission budget";

  const route: RunRoute = task?.startKey ? "n8n" : "mission";
  const base = { readiness, work, tools, cost, route };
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
    ...(route === "n8n"
      ? [`Start ${auto?.originalName ?? auto?.name ?? task?.label} once through Atlas's signed n8n start (its daily cap and the emergency stop apply)`, "n8n runs it and reports back; Atlas shows the run"]
      : [
          `Send it to Mission Control as a mission for ${name}${auto ? `: ${auto.originalName ?? auto.name}` : ""}`,
          ...(text && task ? [`Pass on your extra instructions as data: "${text.slice(0, 80)}${text.length > 80 ? "…" : ""}"`] : []),
          "Mission Control plans the steps, holds them to the budget and waits for your OK before it starts",
          "Atlas checks each report before marking it done",
        ]),
    `The result shows in ${name}'s Output and the Output Library`,
  ];
  const notes = [
    levelText,
    ...(mode === "live" && route === "mission" ? ["Missions are planned on the Atlas web page; the Mac app shows where to open it."] : []),
  ];

  if (reasons.length || levelZeroAsk) {
    const why = levelZeroAsk ? [`${name} only observes (level 0)`] : reasons;
    return { ...base, verdict: "needs_approval", headline: `Waits for your approval: ${why.join(", ")}.`, approval: `Yes: ${why.join(", ")}`, plan, notes };
  }
  return { ...base, verdict: "ready", headline: mode === "dry_run" ? "Ready to preview." : route === "n8n" ? "Ready to run now." : "Ready to send to Mission Control.", approval: "Not needed: read and report only", plan, notes };
}

/** The mission Run now sends for a task or request that has no direct n8n start. */
export function missionFor(agent: Pick<Agent, "id">, name: string, task: RunTask | null, text: string): { title: string; objective: string } {
  const ask = text.trim();
  const job = task ? task.label.replace(/^Run /, "") : ask;
  const title = `On demand · ${name}: ${job}`.slice(0, 120);
  const objective = [
    task ? `${name} (agent ${agent.id}) to carry out: ${job}.` : `${name} (agent ${agent.id}) asked to: ${ask}`,
    task && ask ? `Khaneil's extra instructions: ${ask}` : "",
    "Requested on demand from the agent's Run button.",
  ]
    .filter(Boolean)
    .join(" ");
  return { title, objective: objective.slice(0, MISSION_LIMITS.maxObjectiveChars) };
}
