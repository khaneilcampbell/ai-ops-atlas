import { useSyncExternalStore } from "react";

// A ready-made mission picked outside the New mission form (the chips under the Ask box on the
// Overview, design v2, 2026-12-21). The form takes it the next time it shows and fills itself, exactly
// as tapping the same gold chip inside the form does. Nothing is created until Khaneil presses
// "Plan mission" there, and the engine still waits for approval.

let pending: string | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function requestReadyMade(template: string) {
  pending = template;
  emit();
}

/** The form calls this once it has filled itself, so the pick isn't applied twice. */
export function takeReadyMade(): string | null {
  const t = pending;
  pending = null;
  if (t) emit();
  return t;
}

export function useReadyMadeRequest(): string | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => pending,
  );
}
