// Data for Settings → Connections → "ChatGPT advisor" (Journey layout, mockup C picked 2026-12-17):
// three plain answers on top, then numbered steps. The site status comes from /api/context-bridge
// (web, behind Access); the Mac part comes from the Mac app (Rust, Keychain). Both are optional:
// whatever can't be read says so instead of guessing.

import { isHostedWeb, isTauri } from "../lib/env";
import { fetchSite, siteFailure } from "../lib/http";
import { relative } from "../lib/time";

export interface SiteBridgeStatus {
  state: "revoked" | "not_ready" | "connected" | "ready_never_used";
  domains: { id: string; label: string; description: string; enabled: boolean }[];
  lastSuccess: string | null;
  recent: { at: string; method: string; tool: string | null; ok: number; code: string | null }[];
  mac: { devices: { id: string; label: string; createdAt: string; revokedAt: string | null; lastSeenAt: string | null }[]; categories: { id: string; label: string; description: string; enabled: boolean }[] } | null;
  blockers: string[];
  revokedAt: string | null;
}

export interface MacBridgeStatus {
  key_present: boolean;
  approved: string[];
  site: string | null;
  last_push_at: string | null;
  last_error: string | null;
}

export interface Answer {
  q: string;
  a: string;
  tone: "good" | "warn" | "muted";
}

const STATE_CHIP: Record<SiteBridgeStatus["state"], { label: string; tone: Answer["tone"] }> = {
  connected: { label: "Connected", tone: "good" },
  ready_never_used: { label: "Ready, not used yet", tone: "warn" },
  not_ready: { label: "Not set up", tone: "muted" },
  revoked: { label: "Disconnected", tone: "warn" },
};

export const chipOf = (s: SiteBridgeStatus | null) => (s ? STATE_CHIP[s.state] : { label: "Status unknown", tone: "muted" as const });

const isToday = (iso: string, now: number) => now - Date.parse(iso) < 86_400_000;

/** The three answers on top. Never claims more than the status shows. */
export function advisorAnswers(site: SiteBridgeStatus | null, mac: MacBridgeStatus | null, now = Date.now()): Answer[] {
  const connected: Answer = !site
    ? { q: "Is ChatGPT connected?", a: "Can't tell from here. Open Settings on the Atlas site to see.", tone: "muted" }
    : site.state === "connected"
      ? { q: "Is ChatGPT connected?", a: "Yes, read-only, signed in as you", tone: "good" }
      : site.state === "revoked"
        ? { q: "Is ChatGPT connected?", a: "No, you disconnected it. Every call is refused.", tone: "warn" }
        : site.state === "ready_never_used"
          ? { q: "Is ChatGPT connected?", a: "Ready, but ChatGPT hasn't asked anything yet", tone: "warn" }
          : { q: "Is ChatGPT connected?", a: `Not yet: ${site.blockers[0] ?? "setup isn't finished."}`, tone: "muted" };
  const on = site?.domains.filter((d) => d.enabled).map((d) => d.label) ?? [];
  const sees: Answer = !site
    ? { q: "What can it see?", a: "Not known here", tone: "muted" }
    : { q: "What can it see?", a: on.length ? `${on.slice(0, 4).join(", ")}${on.length > 4 ? ` and ${on.length - 4} more` : ""}` : "Nothing: every kind of data is switched off", tone: on.length ? "good" : "muted" };
  const looked = site?.lastSuccess ? relative(site.lastSuccess, now) : site ? "Never" : "Not known here";
  const synced = mac?.last_push_at ? ` · Mac synced ${relative(mac.last_push_at, now)}` : mac?.key_present ? " · Mac not synced yet" : "";
  const last: Answer = { q: "When did it last look?", a: `${looked}${synced}`, tone: site?.lastSuccess ? "good" : "muted" };
  return [connected, sees, last];
}

/** "14 questions today, 0 refused" from the recent audit rows (tool calls only). */
export function logSummary(site: SiteBridgeStatus | null, now = Date.now()): string {
  if (!site) return "The log is on the Atlas site";
  const calls = site.recent.filter((r) => r.method === "tools/call" && isToday(r.at, now));
  const refused = calls.filter((r) => !r.ok).length;
  if (!calls.length) return "No questions today";
  return `${calls.length}${site.recent.length >= 25 ? "+" : ""} question${calls.length === 1 ? "" : "s"} today, ${refused} refused`;
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

async function post(body: Record<string, unknown>): Promise<SiteBridgeStatus> {
  // Changes go to the owner-only settings route (Access + same-site checked on the site).
  const r = await fetch("/api/context-bridge", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(await siteFailure(r));
  return (await r.json()) as SiteBridgeStatus;
}

export const advisorSite = {
  available: isHostedWeb,
  async status(): Promise<SiteBridgeStatus> {
    const r = await fetchSite("/api/context-bridge");
    if (!r.ok) throw new Error(await siteFailure(r));
    return (await r.json()) as SiteBridgeStatus;
  },
  setDomains: (domains: string[]) => post({ domains }),
  disconnect: () => post({ revoke: true }),
  reconnect: () => post({ restore: true }),
  setMacCategory: (id: string, on: boolean) => post({ macCategories: { [id]: on } }),
  revokeDevice: (id: string) => post({ revokeDevice: id }),
  async newDevice(label: string): Promise<string> {
    const r = await fetch("/api/context-bridge", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ registerDevice: label }) });
    if (!r.ok) throw new Error(await siteFailure(r));
    return ((await r.json()) as { device: { key: string } }).device.key;
  },
};

/** What the Mac sends for each approved category. Only categories with a real source here. */
export async function buildMacSnapshot(): Promise<Record<string, Record<string, unknown>>> {
  const out: Record<string, Record<string, unknown>> = {};
  try {
    const { getVersion } = await import("@tauri-apps/api/app");
    out.app_build = { version: await getVersion() };
  } catch {
    /* no version: nothing sent for it */
  }
  return out;
}

/** Categories the Mac app can fill today. The others show "not sent from this Mac yet". */
export const MAC_SENDS = ["app_build"];

export const advisorMac = {
  available: isTauri,
  status: () => call<MacBridgeStatus>("context_snapshot_status"),
  setKey: (key: string) => call<MacBridgeStatus>("context_snapshot_set_key", { key }),
  approve: (category: string, on: boolean) => call<MacBridgeStatus>("context_snapshot_approve", { category, on }),
  clear: () => call<MacBridgeStatus>("context_snapshot_clear"),
  push: async () => call<MacBridgeStatus>("context_snapshot_push", { categories: await buildMacSnapshot() }),
};
