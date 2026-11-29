import type { Agent } from "../../catalog/types";
import { ownership } from "../../catalog/ownership";
import { n8nWorkflowIds } from "../../n8n/links";
import { STARTABLE, type StartableWorkflow } from "../../n8n/startable";
import type { N8nRun, N8nSnapshot } from "../../n8n/types";
import { FAILED } from "../../n8n/types";
// Positions are in the Business Operations Center interior's units (one scale, defined there).
import { K } from "./businessHqInteriorPlan";

/**
 * Workflow-launch objects inside Business Operations Center (Khaneil, Nov 29): a desk, the boardroom table and the
 * operations wallboard that open n8n workflows. This is the typed config layer, kept apart from the interior's mesh
 * geometry (businessHqInteriorPlan.ts): which object stands where, what it is for and which workflows it may open.
 *
 * Nothing here can start anything. Starting goes only through the existing secure path (src/n8n/startClient.ts: the
 * site behind Access, or the Mac app with Touch ID; the signing secret never reaches the app) and only for workflows
 * on its allow-list (src/n8n/startable.ts). A workflow this config names but the allow-list doesn't is shown as
 * unconfigured with what it lacks; it is never offered as runnable. Run status comes only from the verified n8n summary.
 */

export type BocObjectKind = "workstation" | "boardroom" | "wallboard" | "console" | "library" | "document";
export type Risk = "low" | "medium" | "high";

export interface BocMission { goal: string; steps: readonly string[]; outputs: readonly string[]; checkpoints: readonly string[] }

export interface BocObjectConfig {
  id: string;
  kind: BocObjectKind;
  name: string;
  /** Interior level (0 lobby … 5 roof) and where the object stands, interior units (businessHqInteriorPlan). A
   *  workstation stands at its agent's own seat (seatBohAgents), so it follows the agent if the desk moves. */
  level: number;
  at?: readonly [number, number];
  purpose: string;
  /** The catalog agents the object belongs to (a workstation's one agent; the boardroom's participants). */
  agents: readonly string[];
  /** The n8n workflows it may open: "owned" reads them from the catalog (the agents' own n8n links and the n8n links of
   *  the automations they own, by manifest owned_by), so the catalog stays the one source; a list is only for ids the
   *  catalog can't name yet. */
  workflows: "owned" | readonly string[];
  risk: Risk;
  /** Who must approve a run, and what a run does outside Atlas (shown before any run). */
  approval: string;
  effects: string;
  mission?: BocMission;
}


export const BOC_WORKFLOW_OBJECTS: readonly BocObjectConfig[] = [
  {
    id: "desk-shop-manager", kind: "workstation", name: "Shop Order Manager's desk", level: 1,
    purpose: "Opens the Shop Order Manager's order workflows: paid-order delivery and the scheduled follow ups (the n8n workflows of the automations it owns in the catalog).",
    agents: ["benjaire-shop-manager"], workflows: "owned", risk: "high",
    approval: "Touch ID on the Mac (or Access on the web) before any start; the site re-checks the allow-list and the daily caps.",
    effects: "Delivery emails buyers their files and follow ups email buyers: both message customers, so each start is confirmed first.",
  },
  {
    id: "boardroom-executive", kind: "boardroom", name: "Executive boardroom table", level: 4, at: [0, -1.3 * K],
    purpose: "A multi-agent mission across the Center: inquiries, shop orders and operations health reviewed together.",
    agents: ["benjaire-inquiry-manager", "benjaire-shop-manager", "benjaire-ops-monitor"], workflows: [], risk: "high",
    approval: "Each step that messages a customer, publishes or spends needs Khaneil's approval before it runs.",
    effects: "None until a mission workflow is built: no mission workflow exists in n8n yet.",
    mission: {
      goal: "A weekly operations review: open inquiries, unpaid or undelivered orders, and failing workflows, in one brief.",
      steps: ["Inquiry Manager lists open inquiries", "Shop Manager lists orders needing action", "Operations Monitor lists failing or silent workflows", "One combined brief for Khaneil"],
      outputs: ["Weekly operations brief (email to Khaneil)"],
      checkpoints: ["Khaneil approves before any reply or refund is sent"],
    },
  },
  {
    id: "wallboard-operations", kind: "wallboard", name: "Operations wallboard", level: 1, at: [0, -5.35 * K],
    purpose: "n8n workflow health for the Center's agents, and the failed runs to review.",
    agents: ["benjaire-inquiry-manager", "benjaire-shop-manager", "benjaire-ops-monitor"], workflows: "owned", risk: "low",
    approval: "Read only: the wallboard starts nothing.", effects: "None: it only reads the verified n8n run summary.",
  },
];

/** Objects that only read status and never start anything: the wallboard, and the integration console's status view. */
export const READ_ONLY: ReadonlySet<BocObjectKind> = new Set(["wallboard", "console"]);

/**
 * Whether a workflow can be run from an object, and if not, why, honestly:
 * - unconfigured: it isn't set up for starts from Atlas (what is missing is listed);
 * - unavailable: the start path or the n8n summary can't vouch for it right now;
 * - stale: the n8n summary is too old to trust whether it is published;
 * - failed: its last verified run failed, so it is reviewed in n8n before it runs again.
 */
export type Launch =
  | { state: "runnable"; workflow: StartableWorkflow }
  | { state: "unavailable"; reason: string }
  | { state: "unconfigured"; missing: readonly string[] }
  | { state: "stale"; reason: string }
  | { state: "failed"; reason: string; run: N8nRun };

/** Older than this, the n8n summary no longer counts as verified for a start (the site caches it for a minute). */
export const STALE_AFTER_MS = 15 * 60_000;

export interface ResolvedWorkflow {
  id: string;
  name: string;
  owner: string | null;
  /** From the verified n8n summary only; null when it isn't available or doesn't list this workflow. */
  runtime: { active: boolean; lastRun: N8nRun | null; failures24h: number; fetchedAt: string } | null;
  launch: Launch;
}

/** What the start path reports: whether the site can sign starts (null while unknown or unreachable). */
export type StartPath = { configured: boolean | null; reason?: string };

export type CatalogAgent = Pick<Agent, "id" | "name" | "links" | "status" | "ownedBy" | "registry">;

/** For each of an object's agents, the agent itself and the automations it owns (catalog owned_by), in catalog order. */
function team(o: BocObjectConfig, agents: readonly CatalogAgent[]): CatalogAgent[] {
  const owned = ownership({ agents: agents as Agent[] }).owned;
  return o.agents.flatMap((id) => { const a = agents.find((x) => x.id === id); return a ? [a, ...(owned.get(id) ?? [])] : []; });
}

/** The workflow ids an object opens, from the catalog ("owned") or its own list, in order, without repeats. */
export function objectWorkflowIds(o: BocObjectConfig, agents: readonly CatalogAgent[]): string[] {
  const ids = o.workflows === "owned" ? team(o, agents).flatMap((a) => n8nWorkflowIds(a)) : [...o.workflows];
  return [...new Set(ids)];
}

/**
 * One workflow as the panel shows it. Runnable only when all of these hold: the start path is verified (the site has
 * its signing secret), the workflow is on the allow-list, and the verified n8n summary shows it published. Otherwise
 * the reason, or for a workflow off the allow-list exactly what it is missing.
 */
export function resolveWorkflow(id: string, owner: string | null, snapshot: N8nSnapshot | null, path: StartPath, readOnly: boolean, now = Date.now()): ResolvedWorkflow {
  const listed = snapshot?.state === "ok" ? snapshot.workflows.find((w) => w.id === id) : undefined;
  const runtime = listed && snapshot?.state === "ok" ? { active: listed.active, lastRun: listed.runs[0] ?? null, failures24h: listed.failures24h, fetchedAt: snapshot.fetchedAt } : null;
  const startable = STARTABLE.find((w) => w.workflowId === id);
  const name = listed?.name ?? startable?.name ?? (owner ? `${owner} (n8n ${id})` : `n8n workflow ${id}`);
  let launch: Launch;
  if (readOnly) launch = { state: "unavailable", reason: "This object only reads run status." };
  else if (!startable) launch = { state: "unconfigured", missing: ["An entry in Atlas's start allow-list (src/n8n/startable.ts)", "An \"Atlas Start\" webhook with JWT auth and the \"Verify Atlas Start\" check in n8n"] };
  else if (path.configured !== true) launch = { state: "unavailable", reason: path.reason ?? "The secure start path isn't verified: the site has no signing secret, or it can't be reached." };
  else if (!runtime) launch = { state: "unavailable", reason: "The verified n8n summary doesn't list this workflow right now." };
  else if (!(now - Date.parse(runtime.fetchedAt) <= STALE_AFTER_MS)) launch = { state: "stale", reason: `The n8n summary was read ${runtime.fetchedAt ? new Date(runtime.fetchedAt).toLocaleString() : "at an unknown time"}, more than ${STALE_AFTER_MS / 60_000} minutes ago, so whether it is published can't be vouched for. Refresh before running.` };
  else if (!runtime.active) launch = { state: "unavailable", reason: "The workflow is switched off (not published) in n8n." };
  else if (runtime.lastRun && FAILED.has(runtime.lastRun.status)) launch = { state: "failed", reason: `Its last run (${runtime.lastRun.id}) ${runtime.lastRun.status}. Review it in n8n before running it again.`, run: runtime.lastRun };
  else launch = { state: "runnable", workflow: startable };
  return { id, name, owner, runtime, launch };
}

export function resolveObject(o: BocObjectConfig, agents: readonly CatalogAgent[], snapshot: N8nSnapshot | null, path: StartPath, now = Date.now()): ResolvedWorkflow[] {
  const members = team(o, agents);
  return objectWorkflowIds(o, agents).map((id) => {
    // The agent that answers for it: the owner of the automation linking it, or the agent itself.
    const holder = members.find((a) => n8nWorkflowIds(a).includes(id)) ?? agents.find((a) => n8nWorkflowIds(a).includes(id));
    const owner = holder ? (holder.ownedBy ? agents.find((a) => a.id === holder.ownedBy)?.name ?? holder.name : holder.name) : null;
    return resolveWorkflow(id, owner, snapshot, path, READ_ONLY.has(o.kind), now);
  });
}

/** Failed runs the wallboard lists for review: the newest failures of the given workflows, verified data only. */
export function failedRuns(ws: readonly ResolvedWorkflow[], snapshot: N8nSnapshot | null): { workflow: string; run: N8nRun }[] {
  if (snapshot?.state !== "ok") return [];
  return ws.flatMap((w) => (snapshot.workflows.find((x) => x.id === w.id)?.runs ?? []).filter((r) => FAILED.has(r.status)).map((run) => ({ workflow: w.name, run })));
}

/** Config problems, empty when the config is sound: duplicates, unknown agents, bad levels, unknown listed workflows. */
export function validateObjects(objects: readonly BocObjectConfig[], agents: readonly CatalogAgent[], levels = 6): string[] {
  const errors: string[] = [], seen = new Set<string>(), known = new Set(agents.flatMap((a) => n8nWorkflowIds(a)).concat(STARTABLE.map((w) => w.workflowId)));
  for (const o of objects) {
    if (seen.has(o.id)) errors.push(`${o.id}: duplicate id`); seen.add(o.id);
    if (!Number.isInteger(o.level) || o.level < 0 || o.level >= levels) errors.push(`${o.id}: level ${o.level} is not a floor`);
    if (o.kind === "workstation" && o.agents.length > 1) errors.push(`${o.id}: a workstation belongs to at most one agent`);
    if (o.kind !== "workstation" && !o.at) errors.push(`${o.id}: needs a position`);
    for (const a of o.agents) if (!agents.some((x) => x.id === a)) errors.push(`${o.id}: unknown agent ${a}`);
    if (o.workflows !== "owned") for (const w of o.workflows) if (!known.has(w)) errors.push(`${o.id}: workflow ${w} is not linked to any agent or allow-listed`);
    if (o.workflows === "owned" && !o.agents.length) errors.push(`${o.id}: "owned" needs at least one agent`);
    if (o.kind === "boardroom" && !o.mission) errors.push(`${o.id}: a boardroom needs a mission`);
  }
  return errors;
}

/** One idempotency key per confirmed run request: made when the run is reviewed, reused if that request is re-sent,
 *  so a double click or a retry of the same request can't start the workflow twice (the site answers "duplicate"). */
export function runKey(objectId: string, rand: () => string = () => Math.random().toString(36).slice(2, 10)): string {
  return `boc-${objectId}-${Date.now().toString(36)}-${rand()}`.slice(0, 120);
}

export type RunState =
  | { state: "idle" }
  | { state: "invalid"; error: string }
  | { state: "confirming" }
  | { state: "sending" }
  | { state: "accepted"; executionId: string | null; duplicate: boolean }
  | { state: "refused"; error: string }
  | { state: "unknown"; error: string };

/** The panel's run state after the start path answers (or throws, e.g. a timeout). Never invents an execution id. */
export function runStateFrom(answer: { state: "accepted" | "refused" | "unknown"; error?: string; duplicate?: boolean; executionId?: string } | Error): RunState {
  if (answer instanceof Error) return { state: "unknown", error: /timeout|abort/i.test(answer.name + answer.message) ? "No answer in time. The run may or may not have started; check n8n before trying again." : answer.message };
  if (answer.state === "accepted") return { state: "accepted", executionId: answer.executionId ?? null, duplicate: !!answer.duplicate };
  if (answer.state === "refused") return { state: "refused", error: answer.error ?? "The start was refused." };
  return { state: "unknown", error: answer.error ?? "The outcome is unknown. Check n8n before trying again." };
}

/** Where an object stands: its own position, or a workstation's agent's seat (and that seat's level). */
export function objectPlace(o: BocObjectConfig, seats: readonly { agent: { id: string }; seat: { x: number; z: number; level: number } }[]): { level: number; x: number; z: number } | null {
  if (o.at) return { level: o.level, x: o.at[0], z: o.at[1] };
  const s = seats.find((q) => q.agent.id === o.agents[0]);
  return s ? { level: s.seat.level, x: s.seat.x, z: s.seat.z } : null;
}
