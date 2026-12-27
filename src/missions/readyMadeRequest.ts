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

// A goal picked outside the New mission form (Compass › Objectives "Plan a mission for this goal",
// UX-003A design A, 2026-12-24). The form takes it the next time it shows and picks that goal, so
// Khaneil only writes what he wants. Same rules as above: nothing is created until he presses Plan.
let pendingGoal: string | null = null;
const goalListeners = new Set<() => void>();
const emitGoal = () => goalListeners.forEach((l) => l());

export function requestGoalMission(goalCode: string) {
  pendingGoal = goalCode;
  emitGoal();
}

/** The form calls this once it has picked the goal, so the pick isn't applied twice. */
export function takeGoalMission(): string | null {
  const g = pendingGoal;
  pendingGoal = null;
  if (g) emitGoal();
  return g;
}

export function useGoalMissionRequest(): string | null {
  return useSyncExternalStore(
    (l) => {
      goalListeners.add(l);
      return () => goalListeners.delete(l);
    },
    () => pendingGoal,
  );
}
