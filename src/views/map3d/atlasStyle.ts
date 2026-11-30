import { BOH_FINISH } from "./bohFinish";

/**
 * Atlas's shared architectural palette (Khaneil, Nov 28: "all buildings share a cohesive architectural language":
 * ivory stone or precast frames, deep green-gray reflective glazing, restrained bronze fins and trim, planted terraces,
 * warm interior and entrance light). Business Operations Center's finishes (bohFinish.ts) are its source; every building
 * reads its frames, glass tones, metals, planting and glow from here instead of its own copies, so the island reads as
 * one city while each building keeps its own shape. Interiors read the same tokens (the exterior-and-interior rule).
 */
export const ATLAS_STYLE = {
  /** Ivory stone and precast: frames, bands, parapets, podium walls. */
  stone: BOH_FINISH.stone,
  /** A lighter ivory for slabs, canopies and soffits. */
  ivory: "#efe6d2",
  /** Champagne bronze: fins, trims, door frames. */
  bronze: BOH_FINISH.champagne,
  /** Darker bronze for metal frames and mullions. */
  mullion: BOH_FINISH.mullion,
  /** Gold accents: emblems, crowns, canopies' edges. */
  gold: BOH_FINISH.gold,
  /** Deep green-gray glass: its mid tone, the top of a pane and its foot (for window textures). */
  glass: BOH_FINISH.glass,
  glassTop: "#86a197",
  glassFoot: "#2b423c",
  /** Dark glazing (lobbies, shopfronts) and its warm glow after dark. */
  glassDark: "#33463f",
  /** Warm interior and entrance light (emissive). */
  warm: "#ffd89a",
  /** Planted terraces, shrubs and flowering trees. */
  planter: "#5b8a4c",
  shrub: "#4a7a3e",
  bloom: "#b48bc9",
  /** Roofs and paving. */
  roof: "#a39d90",
  paving: "#e3dccb",
} as const;
export type AtlasToken = keyof typeof ATLAS_STYLE;
