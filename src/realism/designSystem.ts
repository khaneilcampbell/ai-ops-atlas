import { ATLAS_STYLE } from "../views/map3d/atlasStyle";

/**
 * The Atlas Command Center design system (Khaneil, 2026-11-30: "establish the Atlas Command Center as the flagship
 * building for the entire Atlas Realism Engine"). Five surfaces: forest, brass, walnut, graphite and glass, in a
 * sophisticated, restrained mix: graphite structure, walnut warmth, brass only as thin trim, forest-green glass.
 *
 * One source for every side of the building: the map exterior (map3d/Galleria.tsx when the Labs switch is on), the
 * Inside cutaway, and the immersive rooms (Strategy Center, Operations floor) through the material library
 * (materials.ts) and the Blender kit (assets/realism-kit/kit.py uses the same material names). So the outside and
 * the inside can't drift (Khaneil's exterior-and-interior rule, Nov 24).
 */
export const CC_STYLE = {
  /** Forest green: Atlas's own colour, for glass tint, felt and signage grounds. */
  forest: "#1f3b2f",
  forestDeep: "#14261f",
  /** Brushed brass: thin trim, door frames, sign letters. Never whole surfaces. */
  brass: "#b39260",
  /** Walnut: wall panels, ceilings, desk tops, accent panels outside. */
  walnut: "#5a3a24",
  walnutDark: "#3b2618",
  /** Graphite: structure, mullions, column cladding, furniture frames, dark polished floors. */
  graphite: "#2b2e31",
  graphiteLight: "#4a4f53",
  /** Glass: the building's green-gray glazing (shared with the rest of the city), and its warm interior glow. */
  glass: ATLAS_STYLE.glass,
  glassTop: ATLAS_STYLE.glassTop,
  glassFoot: ATLAS_STYLE.glassFoot,
  warm: ATLAS_STYLE.warm,
  /** Warm-white architectural LED (coves, linear lights, facade wash). */
  led: "#ffe2b8",
  /** Pale stone: slab soffits, plaster ceilings. */
  stone: ATLAS_STYLE.ivory,
} as const;
export type CcToken = keyof typeof CC_STYLE;

/** The swatches shown in the design notes, in Khaneil's order. */
export const CC_SWATCHES: { name: string; token: CcToken }[] = [
  { name: "Forest", token: "forest" },
  { name: "Brass", token: "brass" },
  { name: "Walnut", token: "walnut" },
  { name: "Graphite", token: "graphite" },
  { name: "Glass", token: "glass" },
];
