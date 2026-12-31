import { useCallback, useEffect, useState } from "react";
import { readForApp } from "../data/client";
import { isHostedWeb, isTauri } from "../lib/env";
import type { ServiceLimitsAnswer } from "./serviceLimits";

// Reads the Service limits card's figures (src/infra/serviceLimits.ts) from the site or, in the Mac app,
// through its sync key. Once when the card mounts and on Refresh: no timer.

export type ServiceLimitsState = { state: "loading" } | { state: "off"; message: string } | { state: "error"; message: string } | { state: "ready"; value: ServiceLimitsAnswer };

type Ask = (command: string, args?: Record<string, unknown>) => Promise<unknown>;

/** GET /api/data/limits on the web page, or the same answer through the Mac app's sync key. */
export async function fetchServiceLimits(fetcher: typeof fetch = fetch, app = isTauri(), ask?: Ask): Promise<ServiceLimitsState> {
  if (app) return readForApp<ServiceLimitsAnswer>("limits", ask);
  if (!isHostedWeb()) return { state: "off", message: "Service limits show on the hosted Atlas page and in the Mac app." };
  const r = await fetcher("/api/data/limits", { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(20_000) });
  const body = (await r.json().catch(() => ({}))) as { message?: string; readAt?: unknown };
  if (r.status === 503) return { state: "off", message: body.message ?? "The database isn't reachable." };
  if (!r.ok) return { state: "error", message: body.message ?? `The site answered ${r.status}.` };
  if (typeof body.readAt !== "string") return { state: "error", message: "The site's answer wasn't the service limits." };
  return { state: "ready", value: body as unknown as ServiceLimitsAnswer };
}

/** Reads once on mount and when `refresh` is called. Deliberately no interval. */
export function useServiceLimits(): { data: ServiceLimitsState; refresh: () => void } {
  const [data, setData] = useState<ServiceLimitsState>({ state: "loading" });
  const refresh = useCallback(() => {
    setData({ state: "loading" });
    fetchServiceLimits()
      .then(setData)
      .catch((e: unknown) => setData({ state: "error", message: e instanceof Error ? e.message : "The site couldn't be read." }));
  }, []);
  useEffect(() => refresh(), [refresh]);
  return { data, refresh };
}
