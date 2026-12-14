import { useEffect, useSyncExternalStore } from "react";
import type { EntityKind } from "./types";

// AGDC-001 change notices (docs/data-consistency.md §3): after a write succeeds, the client that made
// it announces which kinds of record changed, and every store that shows those kinds reads its source
// again. Other open Atlas windows on this device hear it through a BroadcastChannel. A notice carries
// kinds only, never record content, so nothing private crosses windows or modules this way.
//
// A notice is a hint to re-read, never data: a lost or repeated notice only means one refresh more or
// less, and the next timed read still catches up.

type Listener = (kinds: ReadonlySet<EntityKind>) => void;

const CHANNEL = "atlas:changes";
const listeners = new Set<Listener>();
let channel: BroadcastChannel | null | undefined;

/** The newest notice this window heard, for the consistency monitor's "Sync" answer. */
export interface LastChange {
  at: number;
  kinds: readonly EntityKind[];
}
let last: LastChange | null = null;
const lastWatchers = new Set<() => void>();

function deliver(kinds: readonly EntityKind[]) {
  const set = new Set(kinds);
  last = { at: Date.now(), kinds: [...set] };
  for (const w of [...lastWatchers]) w();
  for (const l of [...listeners]) l(set);
}

function open(): BroadcastChannel | null {
  if (channel !== undefined) return channel;
  channel = typeof BroadcastChannel === "function" ? new BroadcastChannel(CHANNEL) : null;
  if (channel)
    channel.onmessage = (e: MessageEvent) => {
      const kinds = (e.data as { kinds?: unknown })?.kinds;
      if (Array.isArray(kinds) && kinds.every((k) => typeof k === "string")) deliver(kinds as EntityKind[]);
    };
  return channel;
}

/** Tell this window and other Atlas windows that records of these kinds just changed. `local` keeps
 *  it to this window: used for notices from the live feed, which every window reads for itself. */
export function announceChange(kinds: readonly EntityKind[], opts: { local?: boolean } = {}): void {
  if (!kinds.length) return;
  deliver(kinds);
  if (!opts.local) open()?.postMessage({ kinds: [...kinds] });
}

/** Calls `fn` whenever any of `kinds` changes, here or in another Atlas window. Returns the unsubscribe. */
export function onChange(kinds: readonly EntityKind[], fn: () => void): () => void {
  open();
  const l: Listener = (changed) => {
    if (kinds.some((k) => changed.has(k))) fn();
  };
  listeners.add(l);
  return () => listeners.delete(l);
}

/** React glue: re-read through `refresh` when any of `kinds` changes, while mounted and `enabled`. */
export function useRefreshOnChange(kinds: readonly EntityKind[], refresh: () => void, enabled = true): void {
  const key = kinds.join(",");
  useEffect(() => (enabled ? onChange(key.split(",") as EntityKind[], refresh) : undefined), [key, refresh, enabled]);
}

/** The newest change notice heard here or from another window, or null before any. */
export function lastChange(): LastChange | null {
  return last;
}

/** React glue for lastChange(): re-renders when a notice arrives. */
export function useLastChange(): LastChange | null {
  return useSyncExternalStore(
    (w) => {
      lastWatchers.add(w);
      return () => lastWatchers.delete(w);
    },
    lastChange,
    lastChange,
  );
}

/** Test hook: forget listeners and the channel. */
export function resetChangesForTest(): void {
  listeners.clear();
  lastWatchers.clear();
  last = null;
  channel?.close();
  channel = undefined;
}
