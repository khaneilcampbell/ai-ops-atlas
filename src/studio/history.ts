// Atlas Studio undo and redo (ATLAS-STUDIO-001 Phase 8). Plain data, no React, so every editor
// (navigation now; city, dashboards and pages later) shares one tested mechanism.
//
// Continuous gestures (a drag, typing a label) pass the same `group` key: steps with that key inside
// GROUP_WINDOW_MS fold into one undo step, so moving something through 100 positions undoes in one go.

export const GROUP_WINDOW_MS = 1500;
export const MAX_STEPS = 100;

export interface Step<T> {
  before: T;
  after: T;
  summary: string;
  at: number;
  group?: string;
}

export interface History<T> {
  present: T;
  past: Step<T>[];
  future: Step<T>[];
}

export const startHistory = <T>(present: T): History<T> => ({ present, past: [], future: [] });

/** Records a change. A change equal to the present (by `same`) is ignored. Clears redo. */
export function record<T>(h: History<T>, after: T, summary: string, opts: { group?: string; now?: number; same?: (a: T, b: T) => boolean } = {}): History<T> {
  const same = opts.same ?? ((a: T, b: T) => JSON.stringify(a) === JSON.stringify(b));
  if (same(h.present, after)) return h;
  const now = opts.now ?? Date.now();
  const last = h.past[h.past.length - 1];
  if (opts.group && last && last.group === opts.group && now - last.at <= GROUP_WINDOW_MS) {
    const merged: Step<T> = { ...last, after, summary, at: now };
    // A gesture that ends where it started leaves nothing to undo.
    const past = same(merged.before, after) ? h.past.slice(0, -1) : [...h.past.slice(0, -1), merged];
    return { present: after, past, future: [] };
  }
  const past = [...h.past, { before: h.present, after, summary, at: now, group: opts.group }].slice(-MAX_STEPS);
  return { present: after, past, future: [] };
}

export const canUndo = <T>(h: History<T>) => h.past.length > 0;
export const canRedo = <T>(h: History<T>) => h.future.length > 0;

export function undo<T>(h: History<T>): History<T> {
  const step = h.past[h.past.length - 1];
  if (!step) return h;
  return { present: step.before, past: h.past.slice(0, -1), future: [step, ...h.future] };
}

export function redo<T>(h: History<T>): History<T> {
  const [step, ...future] = h.future;
  if (!step) return h;
  return { present: step.after, past: [...h.past, step], future };
}
