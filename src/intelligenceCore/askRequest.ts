import { useSyncExternalStore } from "react";

// Opening Mission Control (the ⌘⇧K conversation) from anywhere, optionally with words already typed
// (the Ask box on the Overview, design v2, 2026-12-21). The words go to the same natural-language
// planner in Execute mode, which drafts a plan for Khaneil to send and then approve; nothing here
// runs, sends or approves anything.

export interface AskRequest {
  open: boolean;
  /** Words typed in the Ask box, planned once when the palette opens. */
  text: string | null;
  /** Changes on every request, so the same words asked twice plan twice. */
  seq: number;
}

let state: AskRequest = { open: false, text: null, seq: 0 };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function openMissionControl(text?: string) {
  const t = text?.replace(/\s+/g, " ").trim() || null;
  state = { open: true, text: t, seq: state.seq + 1 };
  emit();
}

export function closeMissionControl() {
  state = { ...state, open: false, text: null };
  emit();
}

export function toggleMissionControl() {
  if (state.open) closeMissionControl();
  else openMissionControl();
}

export function useAskRequest(): AskRequest {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

export const askRequest = (): AskRequest => state;

/** For tests. */
export function resetAskRequest() {
  state = { open: false, text: null, seq: 0 };
  emit();
}
