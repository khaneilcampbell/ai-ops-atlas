// Ground heights shared by the scene and the building plans. Kept apart from scene.ts so a plan
// that only needs a height doesn't import the whole scene (which imports every plan back).

/** Height of a district terrace above the meadow, and how far it overhangs its lot. */
export const TERRACE_H = 0.6;
export const TERRACE_M = 0.35;
/** The sea sits this far below the meadow; the cliffs fill the gap. */
export const WATER_Y = -1.4;
export const LAND_BOTTOM = -1.8;
