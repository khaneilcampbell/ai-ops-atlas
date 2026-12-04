import { useCallback, useEffect, useState } from "react";
import { isHostedWeb, isTauri } from "../lib/env";
import { validSnapshot, type SheetSnapshot } from "./sheet";

// Agents > Sheet reads the site's newest copy of the Atlas Agent Registry sheet. The web page asks its
// own site (/api/registry/sheet, behind Cloudflare Access); the Mac app asks the same site through its
// Rust shell with the website sync key (live_registry_sheet). Neither ever talks to Google.

export type SheetState =
  | { state: "loading" }
  | { state: "off"; message: string }
  | { state: "empty"; message: string }
  | { state: "error"; message: string }
  | { state: "ready"; snapshot: SheetSnapshot & { receivedAt: string } };

const EVERY_MS = 5 * 60_000;
const EMPTY = "The site has no copy of the sheet yet. It arrives after the next registry run in n8n (every 4 hours, or press Refresh registry sheet).";

/** Turns the site's answer into what the tab shows. Anything malformed counts as no copy. */
export function stateOf(body: unknown): SheetState {
  const b = body as { configured?: unknown; snapshot?: unknown } | null;
  if (!b || typeof b !== "object") return { state: "error", message: "The site's answer wasn't readable." };
  if (b.configured === false) return { state: "empty", message: "The site's database isn't connected yet (LIVE binding missing)." };
  const s = b.snapshot as (SheetSnapshot & { receivedAt?: unknown }) | null;
  if (!s || !validSnapshot(s)) return { state: "empty", message: EMPTY };
  return { state: "ready", snapshot: { ...s, receivedAt: typeof s.receivedAt === "string" ? s.receivedAt : s.sentAt } };
}

async function invokeCommand(command: string): Promise<unknown> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke(command);
}

export async function fetchSheet(fetcher: typeof fetch = fetch, ask: (command: string) => Promise<unknown> = invokeCommand): Promise<SheetState> {
  try {
    if (isTauri()) {
      const value = await ask("live_registry_sheet");
      if (value == null) return { state: "off", message: "The Mac app reads the sheet copy through website sync. Turn it on in Settings → Website sync." };
      return stateOf(value);
    }
    if (!isHostedWeb()) return { state: "off", message: "The sheet copy is read by the hosted Atlas page and the Mac app, not this preview." };
    const r = await fetcher("/api/registry/sheet", { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000) });
    const body = (await r.json().catch(() => null)) as { message?: string } | null;
    if (!r.ok) return { state: "error", message: body?.message ?? `The site answered ${r.status}.` };
    return stateOf(body);
  } catch (e) {
    return { state: "error", message: e instanceof Error && e.name === "TimeoutError" ? "The site didn't answer within 15 seconds." : e instanceof Error ? e.message : String(e) };
  }
}

/** Reads the copy on open, every five minutes while visible, and when asked (after a refresh). */
export function useRegistrySheet(): { data: SheetState; reload: () => void } {
  const [data, setData] = useState<SheetState>({ state: "loading" });
  const reload = useCallback(() => {
    void fetchSheet().then(setData);
  }, []);
  useEffect(() => {
    reload();
    if (!isHostedWeb() && !isTauri()) return;
    const t = setInterval(() => document.visibilityState === "visible" && reload(), EVERY_MS);
    return () => clearInterval(t);
  }, [reload]);
  return { data, reload };
}
