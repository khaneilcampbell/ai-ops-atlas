import { useCallback, useEffect, useState } from "react";
import { announceChange, useRefreshOnChange } from "../entities/changes";
import { invokeCommand } from "../data/client";
import { isHostedWeb, isTauri } from "../lib/env";
import type { DataOverview, ObjectiveGoalRow } from "../data/records";
import type { ActivationInput } from "./objectiveActivation";

// Which Benjaire objectives are stored in the database, and activating one. The web page asks its own
// site (/api/data/objectives, behind Cloudflare Access); the Mac app reads them from the Task Center
// overview it already fetches with the website sync key, read-only. Only the web page activates.

export type ObjectiveGoalsState =
  | { state: "loading" }
  | { state: "off"; message: string }
  | { state: "error"; message: string }
  | { state: "ready"; rows: ObjectiveGoalRow[] };

/** Activating writes a goal as Khaneil, so only the signed-in web page can do it. */
export const canActivate = (): boolean => isHostedWeb();

const message = (e: unknown) => (e instanceof Error && e.name === "TimeoutError" ? "The site didn't answer within 15 seconds." : e instanceof Error ? e.message : String(e));

export async function fetchObjectiveGoals(fetcher: typeof fetch = fetch, ask: (command: string) => Promise<unknown> = invokeCommand): Promise<ObjectiveGoalsState> {
  try {
    if (isTauri()) {
      const o = (await ask("live_data_overview")) as DataOverview | null;
      if (o == null) return { state: "off", message: "Turn on website sync in Settings to see which objectives are active." };
      return o.objectives ? { state: "ready", rows: o.objectives } : { state: "off", message: "The database isn't ready to store objectives yet." };
    }
    if (!isHostedWeb()) return { state: "off", message: "Objective status comes from the database, read by the hosted Atlas page and the Mac app." };
    const r = await fetcher("/api/data/objectives", { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000) });
    const body = ((await r.json().catch(() => null)) ?? {}) as { goals?: ObjectiveGoalRow[]; message?: string };
    if (!r.ok) return { state: r.status === 503 ? "off" : "error", message: body.message ?? `The site answered ${r.status}.` };
    return { state: "ready", rows: body.goals ?? [] };
  } catch (e) {
    return { state: "error", message: message(e) };
  }
}

export function useObjectiveGoals(): { goals: ObjectiveGoalsState; refresh: () => void } {
  const [goals, setGoals] = useState<ObjectiveGoalsState>({ state: "loading" });
  const refresh = useCallback(() => {
    void fetchObjectiveGoals().then(setGoals);
  }, []);
  useEffect(refresh, [refresh]);
  useRefreshOnChange(["objective", "goal", "mission"], refresh);
  return { goals, refresh };
}

/** Stores the objective as an active goal. The key makes a double click count once. */
export async function activate(code: string, input: ActivationInput, fetcher: typeof fetch = fetch): Promise<{ ok: boolean; message: string }> {
  try {
    const r = await fetcher(`/api/data/objectives/${encodeURIComponent(code)}/activate`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json", "idempotency-key": `activate-${code}-${input.targetDate}-${Math.round(input.budgetUsd * 100)}` },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(15_000),
    });
    const body = ((await r.json().catch(() => null)) ?? {}) as { message?: string };
    if (r.ok) announceChange(["objective", "goal"]);
    return r.ok ? { ok: true, message: `${code} is active.` } : { ok: false, message: body.message ?? `The site answered ${r.status}.` };
  } catch (e) {
    return { ok: false, message: message(e) };
  }
}
