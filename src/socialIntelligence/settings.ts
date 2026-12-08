import { useSyncExternalStore } from "react";
import { load, save } from "../lib/storage";
import { DEFAULT_POLICY, readPolicy, type IntelligencePolicy } from "./policy";

/**
 * City Intelligence settings on this device (key "atlas:city-intelligence", version 1). They can only lower what the
 * code allows (policy.ts SERVER_CEILING): picking Research mode here does not switch model levels on. The server will
 * apply the same `effectivePolicy` to the real ledger when Phase 3 moves sessions there.
 */
const KEY = "atlas:city-intelligence";
interface Saved {
  version: 1;
  policy: IntelligencePolicy;
}

export function readSaved(raw: unknown): IntelligencePolicy {
  const v = raw && typeof raw === "object" ? (raw as Partial<Saved>) : {};
  return readPolicy(v.version === 1 ? v.policy : null);
}

let current = readSaved(load<unknown>(KEY, null));
const watchers = new Set<() => void>();

export function setCityIntelligence(next: Partial<IntelligencePolicy>) {
  current = readPolicy({ ...current, ...next });
  save(KEY, { version: 1, policy: current } satisfies Saved);
  watchers.forEach((w) => w());
}

export function resetCityIntelligence() {
  setCityIntelligence(DEFAULT_POLICY);
}

export function useCityIntelligence(): IntelligencePolicy {
  return useSyncExternalStore(
    (w) => {
      watchers.add(w);
      return () => watchers.delete(w);
    },
    () => current,
    () => current,
  );
}
