import { useCallback, useEffect, useState } from "react";
import { actForApp, readForApp } from "../data/client";
import { isHostedWeb, isTauri } from "../lib/env";
import type { OwnerVerdict } from "./lifecycle";
import type { DecisionDetail, DecisionView } from "./types";

// Mission Control > Decisions: the browser's view of the decision engine (/api/missions/decisions,
// behind Cloudflare Access). The hosted web page and the Mac app (website sync key, Touch ID before
// anything that decides) read and decide through the same routes. Every verdict, send and check
// is decided by the server; this file only asks and shows the answer.

export type DecisionsState =
  | { state: "loading" }
  | { state: "off"; message: string }
  | { state: "error"; message: string }
  | { state: "ready"; decisions: DecisionView[]; details: Record<string, DecisionDetail> };

async function answerOf(r: Response): Promise<Record<string, unknown> & { message?: string }> {
  return ((await r.json().catch(() => null)) as (Record<string, unknown> & { message?: string }) | null) ?? {};
}

const get = (path: string, fetcher: typeof fetch) =>
  fetcher(`/api/missions/${path}`, { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000) });

/** Open decisions plus the detail (history, actions, checks) of each one that isn't closed long ago. */
export async function fetchDecisions(fetcher: typeof fetch = fetch, hosted = isHostedWeb(), app = isTauri(), ask?: Ask): Promise<DecisionsState> {
  if (app) return fetchDecisionsForApp(ask);
  if (!hosted) return { state: "off", message: "Decisions show on the hosted Atlas page and in the Mac app." };
  const r = await get("decisions", fetcher);
  const body = await answerOf(r);
  if (r.status === 503) return { state: "off", message: body.message ?? "The decision tables aren't set up yet (migration 0017)." };
  if (!r.ok) return { state: "error", message: body.message ?? `The site answered ${r.status}.` };
  if (!Array.isArray(body.decisions)) return { state: "error", message: "The site's answer wasn't a list of decisions." };
  const decisions = body.decisions as DecisionView[];
  const details: Record<string, DecisionDetail> = {};
  for (const d of decisions.slice(0, 8)) {
    const dr = await get(`decisions/${encodeURIComponent(d.id)}`, fetcher);
    const db = await answerOf(dr);
    if (dr.ok && db.decision && Array.isArray(db.events) && Array.isArray(db.actions)) details[d.id] = db as unknown as DecisionDetail;
  }
  return { state: "ready", decisions, details };
}

type Ask = (command: string, args?: Record<string, unknown>) => Promise<unknown>;

/** Deciding, sending and checking: the web page, or the Mac app with its sync key (Touch ID first). */
export const canActOnDecisions = (): boolean => isHostedWeb() || isTauri();

/** The Mac app reads the same decisions and details with its website sync key. */
async function fetchDecisionsForApp(ask?: Ask): Promise<DecisionsState> {
  const list = await readForApp<{ decisions?: unknown; message?: string }>("missions/decisions", ask);
  if (list.state !== "ready") return list;
  if (!Array.isArray(list.value.decisions)) return { state: "error", message: "The site's answer wasn't a list of decisions." };
  const decisions = list.value.decisions as DecisionView[];
  const details: Record<string, DecisionDetail> = {};
  for (const d of decisions.slice(0, 8)) {
    const one = await readForApp<Record<string, unknown>>(`missions/decisions/${d.id}`, ask);
    if (one.state === "ready" && one.value.decision && Array.isArray(one.value.events) && Array.isArray(one.value.actions)) details[d.id] = one.value as unknown as DecisionDetail;
  }
  return { state: "ready", decisions, details };
}

export async function postDecision(path: string, body: unknown, fetcher: typeof fetch = fetch, app = isTauri(), ask?: Ask): Promise<{ ok: boolean; message: string }> {
  if (app) {
    // The Rust shell asks for Touch ID before deciding or sending, then posts with the website sync key.
    const reason = path === "verify" ? "check sent decision actions" : path.endsWith("/send") ? "send an approved action" : "decide a proposal";
    const r = await actForApp(`missions/decisions/${path}`, body ?? {}, reason, undefined, ask);
    const problems = Array.isArray(r.body.problems) ? ` ${(r.body.problems as string[]).join(" ")}` : "";
    return r.ok ? { ok: true, message: r.body.message ?? "Done." } : { ok: false, message: (r.body.message ?? `The site answered ${r.status}.`) + problems };
  }
  const r = await fetcher(`/api/missions/decisions/${path}`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
    signal: AbortSignal.timeout(30_000),
  });
  const a = await answerOf(r);
  const problems = Array.isArray(a.problems) ? ` ${(a.problems as string[]).join(" ")}` : "";
  return r.ok ? { ok: true, message: a.message ?? "Done." } : { ok: false, message: (a.message ?? `The site answered ${r.status}.`) + problems };
}

export interface VerdictBody {
  verdict: OwnerVerdict;
  note?: string;
  conditions?: { note: string; maxCostUsd?: number };
  deferDays?: number;
}

export const decideOn = (id: string, v: VerdictBody, fetcher: typeof fetch = fetch) => postDecision(`${encodeURIComponent(id)}/decide`, v, fetcher);
export const sendOnce = (id: string, key: string, content: string, prBody: string, fetcher: typeof fetch = fetch) =>
  postDecision(`${encodeURIComponent(id)}/actions/${encodeURIComponent(key)}/send`, { content, prBody }, fetcher);
export const checkNow = (fetcher: typeof fetch = fetch) => postDecision("verify", {}, fetcher);

export function useDecisions(): { data: DecisionsState; refresh: () => void } {
  const [data, setData] = useState<DecisionsState>({ state: "loading" });
  const refresh = useCallback(() => {
    fetchDecisions()
      .then(setData)
      .catch((e: unknown) => setData({ state: "error", message: e instanceof Error ? e.message : String(e) }));
  }, []);
  useEffect(refresh, [refresh]);
  return { data, refresh };
}

/** sha-256 of the page, as the server computes it, so the card can say whether it matches. */
export async function pageHash(content: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
