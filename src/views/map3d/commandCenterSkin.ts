import { ATLAS_STYLE as A } from "./atlasStyle";
import { CC_STYLE as C } from "../../realism/designSystem";

/**
 * Atlas Command Center's skin: the colours its exterior (Galleria.tsx) and its interior cutaway (GalleriaInterior.tsx)
 * both read, so a change outside is a change inside (Khaneil's exterior-and-interior rule, Nov 24). `realism` is the
 * Realism Engine flagship look (Labs > Command Center realism, Nov 30): graphite structure and mullions, forest-green
 * glass, dark anodized bronze fins (walnut until the Nov 30 architectural overhaul), thin brass trim and a lit sign. Off, it is the building exactly as it was.
 */
export interface CommandCenterSkin {
  slab: string; roof: string; glassTop: string; glass: string; glassFoot: string; mullion: string; litBand: string;
  fin: string; rib: string; trim: string; trimGlow: string; funnel: string; funnelRib: string;
  /** Interior cutaway: floor plates, the atrium balustrade's rail, the far-side fins. */
  plate: string; rail: string; innerFin: string;
  /** The skylight dome's ribs: a meridian every n points round it, and a ring beam every n rings (0: the foot ring only). */
  domeRibEvery: number; domeRingEvery: number;
  sign: { text: string; color: string; ground: string | null; glowAtNight: boolean };
}

export function commandCenterSkin(realism: boolean, name: string): CommandCenterSkin {
  if (!realism) return {
    slab: A.ivory, roof: A.paving, glassTop: A.glassTop, glass: A.glass, glassFoot: A.glassFoot, mullion: A.mullion, litBand: "#e9d3a6",
    fin: A.bronze, rib: A.bronze, trim: "#fff3d6", trimGlow: "#ffd58a", funnel: A.ivory, funnelRib: A.bronze,
    plate: "#ece5d6", rail: "#c9a35a", innerFin: "#f7f7f0", domeRibEvery: 6, domeRingEvery: 0,
    sign: { text: name.toUpperCase(), color: A.gold, ground: null, glowAtNight: false },
  };
  return {
    slab: C.graphiteLight, roof: "#3a3e41", glassTop: "#7f988e", glass: "#4d675d", glassFoot: C.forestDeep, mullion: C.graphite, litBand: "#efd9ae",
    fin: "#4b3a29", rib: C.graphite, trim: C.brass, trimGlow: C.led, funnel: C.graphiteLight, funnelRib: C.brass,
    // Corridors and gallery walks in pale limestone, as in the Strategy Center references; the rooms keep dark stone.
    plate: "#b3ab9d", rail: C.brass, innerFin: "#4b3a29", domeRibEvery: 3, domeRingEvery: 2,
    sign: { text: name.toUpperCase(), color: C.brass, ground: C.forestDeep, glowAtNight: true },
  };
}
