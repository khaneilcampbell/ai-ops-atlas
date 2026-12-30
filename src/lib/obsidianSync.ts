import { useCallback, useEffect, useRef, useState } from "react";
import { isTauri } from "./env";
import { relative } from "./time";

// Obsidian vault refresh (KNOW-001, Library header option B picked by Khaneil 2026-12-30).
// The Mac app asks macOS to start the vault's own daily sync job now (src-tauri/src/vault_sync.rs).
// It never runs the sync script itself, never touches the vault, holds no key and changes no
// permission. The web build has no way to start it, so it shows nothing.

/** What the Mac app reads from the daily job's log and setup. Field names match vault_sync.rs. */
export type VaultSyncStatus = {
  installed: boolean;
  running: boolean;
  lastStarted: string | null;
  lastExit: number | null;
  changedNotes: number | null;
  problem: string | null;
  logUpdatedMs: number | null;
  vault: string | null;
  dailyAt: string | null;
};

/** How often to look again while a run is going. */
export const RUNNING_POLL_MS = 5_000;
/** Stop looking after this long; the job's own log keeps the result. */
export const RUNNING_POLL_LIMIT_MS = 5 * 60_000;

export const obsidianSync = {
  available: () => isTauri(),
  async status(): Promise<VaultSyncStatus> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<VaultSyncStatus>("vault_sync_status");
  },
  async refresh(): Promise<VaultSyncStatus> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<VaultSyncStatus>("vault_sync_refresh");
  },
};

/** "6:00 AM" from "06:00". */
export function clockLabel(hhmm: string | null): string | null {
  const m = hhmm?.match(/^(\d{2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
}

/** The one line under the Library title. Plain words; nothing claimed that the log doesn't say. */
export function vaultLine(s: VaultSyncStatus | null, now = Date.now()): string {
  if (!s) return "Obsidian vault: checking…";
  if (!s.installed) return "Obsidian vault: daily sync not set up on this Mac (see Settings)";
  if (s.running) return "Obsidian vault refreshing… about a minute";
  if (s.lastExit === null || s.logUpdatedMs === null) return "Obsidian vault: no sync recorded yet";
  const when = relative(new Date(s.logUpdatedMs).toISOString(), now);
  if (s.lastExit !== 0) return `Obsidian vault: last sync ${when} didn't finish${s.problem ? ` (${s.problem})` : ""}`;
  const notes = s.changedNotes === null ? "" : ` · ${s.changedNotes} ${s.changedNotes === 1 ? "note" : "notes"} changed`;
  return `Obsidian vault synced ${when}${notes}`;
}

/** Reads the status on mount, refreshes on demand, and follows a run until it finishes. */
export function useVaultSync() {
  const [status, setStatus] = useState<VaultSyncStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const started = useRef<number | null>(null);
  const available = obsidianSync.available();

  const look = useCallback(async () => {
    try {
      setStatus(await obsidianSync.status());
    } catch {
      // An older app build without the command: show nothing rather than a wrong state.
      setStatus(null);
    }
  }, []);

  useEffect(() => {
    if (available) void look();
  }, [available, look]);

  useEffect(() => {
    if (!status?.running) return;
    const t = setInterval(() => {
      if (started.current !== null && Date.now() - started.current > RUNNING_POLL_LIMIT_MS) {
        clearInterval(t);
        return;
      }
      void look();
    }, RUNNING_POLL_MS);
    return () => clearInterval(t);
  }, [status?.running, look]);

  const refresh = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      started.current = Date.now();
      setStatus(await obsidianSync.refresh());
    } catch (e) {
      setError(String(e));
      void look();
    } finally {
      setBusy(false);
    }
  }, [look]);

  return { available, status, error, busy, refresh };
}
