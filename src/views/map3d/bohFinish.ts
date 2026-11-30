/**
 * Business Operations Center finishes, in one place for the outside and the inside (Khaneil, 2026-11-24: "if I
 * make a change outside or inside the building it's going to reflect on both"). The map model's runtime glass
 * and frames (bohTextures.ts, BusinessHq.tsx) and the interior (office/businessHqInteriorPlan.ts) read these;
 * the Blender build script can't import them, so bohConsistency.test.ts checks it uses the same values.
 * Change a finish here, rebuild the model if the script's copy changed, and both sides follow.
 */
export const BOH_FINISH = {
 /** Warm ivory stone: pylons, bands, fascias, parapets. */
 stone: "#efe3c8",
 /** Champagne bronze: the vertical fins, door frames and transoms. */
 champagne: "#b8975f",
 /** Slim dark-bronze mullions and stack joints of the unitized curtain wall. */
 mullion: "#3d2c1e",
 /** Low-E glass, subtle green-gray (the curtain wall's mid tone). */
 glass: "#a0b3ab",
 /** Gold accents: canopy, rings, emblem. */
 gold: "#c9a45a",
} as const;
