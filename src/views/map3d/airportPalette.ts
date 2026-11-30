import { ATLAS_STYLE as A } from "./atlasStyle";

/** Atlas HQ's colours, used by the airport so the two landmarks read as one family (Khaneil, 2026-10-31).
 * Nov 29 (shared Atlas style across the city): the shared palette's green-gray glass, ivory metal, bronze-gold trim and
 * warm-gray roofs, instead of the old blue glass and cool white. Layout and night glow are unchanged. */
export const ATLAS_HQ_COLORS = {
  /** Green-gray glass, from light to deep. */
  glassLight: A.glassTop,
  glass: A.glass,
  glassDeep: A.glassFoot,
  /** Podium rib glass. */
  rib: A.glassTop,
  /** Gold wing and trim. */
  gold: A.gold,
  goldDeep: A.bronze,
  /** Ivory metal for shells, canopies and fins. */
  white: A.ivory,
  whiteBright: "#f6efdf",
  fin: A.stone,
  /** Plinths and paving slabs. */
  slab: A.paving,
  roof: A.roof,
} as const;
