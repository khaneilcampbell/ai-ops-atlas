import { useSyncExternalStore } from "react";
import { canRunMissions } from "../missions/client";
import type { MissionView } from "../missions/types";
import { EXEC_KEY, followMission, loadRequests, newRequest, saveRequests, transition, type ExecutiveRequest } from "./executive";
import type { OperationalState } from "./types";
import { STANDALONE_REASON } from "../strategy/goalLink";

// Executive Intelligence requests on this device, newest first, with their audit trail. A mission
// sent from here is also recorded by the missions engine in PostgreSQL with its own history, which
// is the authoritative audit of everything that runs.

const read = () => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage.getItem(EXEC_KEY);
  } catch {
    return null;
  }
};
const write = (v: string) => {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(EXEC_KEY, v);
  } catch {
    /* storage blocked: kept for this window only */
  }
};

let requests: ExecutiveRequest[] = loadRequests(read);
const subs = new Set<() => void>();
function set(next: ExecutiveRequest[]) {
  requests = next;
  write(saveRequests(next));
  subs.forEach((f) => f());
}
const replace = (r: ExecutiveRequest) => set(requests.map((x) => (x.id === r.id ? r : x)));

export const useExecutiveRequests = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => requests,
    () => requests,
  );

export function ask(text: string, state: OperationalState, now = Date.now()): ExecutiveRequest {
  const r = newRequest(text, state, now);
  set([r, ...requests]);
  return r;
}

/** Khaneil chose to send the mission: it now waits for the engine's own approval. */
export function markAwaiting(r: ExecutiveRequest): ExecutiveRequest {
  const next = transition(r, "AWAITING_APPROVAL", "Khaneil", "Khaneil chose to send the plan to the missions engine.", new Date().toISOString());
  replace(next);
  return next;
}

export function cancel(r: ExecutiveRequest, note = "Cancelled by Khaneil.") {
  replace(transition(r, "CANCELLED", "Khaneil", note, new Date().toISOString()));
}

/**
 * Sends the plan's objective to the missions engine as a dry-run mission. The engine re-plans it
 * itself (the same deterministic planner), files the plan approval in the Task Center and records
 * every step. Atlas never approves on Khaneil's behalf.
 */
export async function sendToMissions(r: ExecutiveRequest, fetcher: typeof fetch = fetch): Promise<{ ok: boolean; message: string }> {
  if (!r.plan.mission) return { ok: false, message: "This request has no mission to send." };
  if (!canRunMissions()) return { ok: false, message: "Missions are sent from the hosted web page." };
  let cur = r.state === "PLANNED" ? markAwaiting(r) : r;
  try {
    const res = await fetcher("/api/missions/missions", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ objective: r.plan.mission.objective, title: r.plan.mission.title, mode: "dry_run", budgetUsd: r.plan.mission.budgetUsd, noGoalReason: STANDALONE_REASON.executive }),
      signal: AbortSignal.timeout(30_000),
    });
    const body = ((await res.json().catch(() => null)) ?? {}) as { mission?: MissionView; message?: string };
    if (!res.ok || !body.mission) return { ok: false, message: body.message ?? `The site answered ${res.status}.` };
    cur = transition(cur, "DISPATCHED", "Atlas", `Mission ${body.mission.code} created; it waits for Khaneil's approval in the Task Center.`, new Date().toISOString(), { missionId: body.mission.id });
    replace(cur);
    return { ok: true, message: `Mission ${body.mission.code} created. Approve its plan in the Task Center to start it.` };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

/** Follow each sent mission's state from the Core's missions read. */
export function syncWithMissions(states: ReadonlyMap<string, string>) {
  const at = new Date().toISOString();
  let changed = false;
  const next = requests.map((r) => {
    const f = r.missionId ? followMission(r, states.get(r.missionId) ?? null, at) : r;
    if (f !== r) changed = true;
    return f;
  });
  if (changed) set(next);
}
