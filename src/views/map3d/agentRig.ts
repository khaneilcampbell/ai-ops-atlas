// Three-free figure sizes, split out of agentFigures.ts so building logic can read them without
// pulling the 3D engine into the app's first download. agentFigures.ts re-exports them.

/** How much larger than figure units the named team is drawn on the map. */
export const FIGURE_SCALE = 1.35;
export const RIG = {
  leg: { h: 0.085, w: 0.028, d: 0.032, x: 0.018 },
  torso: { y0: 0.085, h: 0.1, w: 0.074, d: 0.05 },
  arm: { h: 0.085, w: 0.022, d: 0.026, x: 0.047, y: 0.178 },
  head: { y: 0.222, r: [0.031, 0.035, 0.032] as [number, number, number] },
  /** Top of the head in figure units, for the badge and the activity ring. */
  top: 0.26,
  legSwing: 0.5,
  armSwing: 0.42,
} as const;
