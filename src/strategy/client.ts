import type { ObjectiveSave } from "../objectives/persist";
import { useCallback, useEffect, useState } from "react";
import { invokeCommand } from "../data/client";
import type { DataOverview } from "../data/records";
import { isHostedWeb, isTauri } from "../lib/env";
import type { DecisionInput, OutcomeInput, PendingApprovalRow, StoredDecisionRow } from "./decisions";
import type { ConfirmInput, MeasurementInput, StatusAction, StoredGoalRow, StoredMeasurementRow, WordingInput } from "./stored";

// What the database holds about Khaneil's Life Strategy goals, and his changes to them. The web page
// asks its own site (/api/data/strategy, behind Cloudflare Access); the Mac app reads the same rows
// from the Task Center overview it already fetches with the website sync key, read-only. Only the
// signed-in web page confirms, changes or measures a goal.

export type StoredStrategyState =
  | { state: "loading" }
  | { state: "off"; message: string }
  | { state: "error"; message: string }
  | { state: "ready"; goals: StoredGoalRow[]; measurements: StoredMeasurementRow[]; approvals?: PendingApprovalRow[]; decisions?: StoredDecisionRow[] | null; objectives?: StoredGoalRow[] };

/** Writes are Khaneil's own, so only the signed-in web page makes them. */
export const canEditStrategy = (): boolean => isHostedWeb();

const message = (e: unknown) => (e instanceof Error && e.name === "TimeoutError" ? "The site didn't answer within 15 seconds." : e instanceof Error ? e.message : String(e));

export async function fetchStoredStrategy(fetcher: typeof fetch = fetch, ask: (command: string) => Promise<unknown> = invokeCommand): Promise<StoredStrategyState> {
  try {
    if (isTauri()) {
      const o = (await ask("live_data_overview")) as DataOverview | null;
      if (o == null) return { state: "off", message: "Turn on website sync in Settings to see confirmed objectives." };
      return o.strategy ? { state: "ready", ...o.strategy } : { state: "off", message: "The database isn't ready to store objectives yet." };
    }
    if (!isHostedWeb()) return { state: "off", message: "Confirmed objectives come from the database, read by the hosted Atlas page and the Mac app." };
    const r = await fetcher("/api/data/strategy", { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000) });
    const body = ((await r.json().catch(() => null)) ?? {}) as { goals?: StoredGoalRow[]; measurements?: StoredMeasurementRow[]; approvals?: PendingApprovalRow[]; decisions?: StoredDecisionRow[] | null; objectives?: StoredGoalRow[]; message?: string };
    if (!r.ok) return { state: r.status === 503 ? "off" : "error", message: body.message ?? `The site answered ${r.status}.` };
    return { state: "ready", goals: body.goals ?? [], measurements: body.measurements ?? [], approvals: body.approvals ?? [], decisions: body.decisions ?? null, objectives: body.objectives ?? [] };
  } catch (e) {
    return { state: "error", message: message(e) };
  }
}

export function useStoredStrategy(): { stored: StoredStrategyState; refresh: () => void } {
  const [stored, setStored] = useState<StoredStrategyState>({ state: "loading" });
  const refresh = useCallback(() => {
    void fetchStoredStrategy().then(setStored);
  }, []);
  useEffect(refresh, [refresh]);
  return { stored, refresh };
}

async function post(path: string, body: unknown, key: string, fetcher: typeof fetch): Promise<{ ok: boolean; message: string }> {
  try {
    const r = await fetcher(`/api/data/strategy/${path}`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json", "idempotency-key": key },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const answer = ((await r.json().catch(() => null)) ?? {}) as { message?: string };
    return r.ok ? { ok: true, message: "Saved." } : { ok: false, message: answer.message ?? `The site answered ${r.status}.` };
  } catch (e) {
    return { ok: false, message: message(e) };
  }
}

/** A key per distinct request, so a double click counts once but a corrected retry goes through. */
const keyOf = (prefix: string, body: unknown) => `${prefix}-${Array.from(JSON.stringify(body)).reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36)}`.slice(0, 120);

export const confirmGoal = (code: string, input: Partial<ConfirmInput>, fetcher: typeof fetch = fetch) => post(`${encodeURIComponent(code)}/confirm`, input, keyOf(`confirm-${code}`, input), fetcher);
export const rewordGoal = (code: string, input: WordingInput, fetcher: typeof fetch = fetch) => post(`${encodeURIComponent(code)}/wording`, input, keyOf(`wording-${code}`, input), fetcher);
export const changeGoalStatus = (code: string, status: StatusAction, fetcher: typeof fetch = fetch) => post(`${encodeURIComponent(code)}/status`, { status }, `status-${code}-${status}-${Date.now()}`, fetcher);
export const recordMeasurement = (code: string, input: MeasurementInput, fetcher: typeof fetch = fetch) => post(`${encodeURIComponent(code)}/measurements`, input, keyOf(`measure-${code}`, input), fetcher);
export const journalDecision = (input: DecisionInput, fetcher: typeof fetch = fetch) => post("decisions", input, keyOf("decision", input), fetcher);
export const journalOutcome = (id: string, input: OutcomeInput, fetcher: typeof fetch = fetch) => post(`decisions/${encodeURIComponent(id)}/outcome`, input, keyOf(`outcome-${id}`, input), fetcher);

/** Atlas Intelligence 2.0 Phase 1b: save a Mission Control objective as a proposed OBJ-### goal. */
export const saveObjectiveGoal = (input: ObjectiveSave, fetcher: typeof fetch = fetch) => post("objectives", input, `objective-${input.fingerprint}`, fetcher);
