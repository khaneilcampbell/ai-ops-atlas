// Atlas Intelligence 2.0, Phase 1c: more ways in to the same Goal Engine. The header search and a
// building's panel hand their words to Mission Control (⌘⇧K); Khaneil reads them in the box and
// presses Send himself. Nothing is planned or sent from here.

export const PLAN_OBJECTIVE_EVENT = "atlas:plan-objective";
let pending: string | null = null;

/** A search that reads like a sentence (three words or more) can be planned as an objective. */
export const looksLikeObjective = (q: string): boolean => q.trim().split(/\s+/).filter(Boolean).length >= 3 && q.trim().length >= 12;

/** The words Mission Control starts with when opened from a building. */
export const buildingObjectiveText = (buildingName: string): string => `For ${buildingName}: `;

/** Open Mission Control in Execute with these words in the box (not sent). */
export function askToPlan(text: string): void {
  pending = text.slice(0, 1500);
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(PLAN_OBJECTIVE_EVENT));
}

/** The words waiting for Mission Control, once. */
export function takePendingObjective(): string | null {
  const t = pending;
  pending = null;
  return t;
}
