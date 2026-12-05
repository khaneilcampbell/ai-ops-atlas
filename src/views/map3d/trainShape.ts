/**
 * The Atlas Loop train's carriage, shared by the outside (HillsCommunity.tsx draws it on the map) and the inside
 * (TrainRide.tsx, "Enter train"). Khaneil, 2026-12-04: "add interior design for train and make it able to see inside
 * like the gold private jet". Outside and inside change together (CLAUDE.md): both read these values, and
 * trainInterior.test.ts fails when the inside stops fitting the outside.
 *
 * Map units, in a carriage's own frame: floor of the group at y 0 (the rail rise plus .1 on the terrace), forward +z
 * (loopPoint yaw), sides +-x.
 */
export const TRAIN_CARRIAGES = 3;
export const CARRIAGE = {
  /** Body width and length (the white shell). */
  width: 0.5,
  length: 1.02,
  /** Body box: centre height and height (below the window band). */
  bodyY: 0,
  bodyH: 0.2,
  /** The upper shell band above the windows. */
  topY: 0.44,
  topH: 0.035,
  /** The window band down each side: centre height, height and length. */
  windowY: 0.2,
  windowH: 0.24,
  windowLen: 0.9,
  /** One door each side, hinged here (z), as wide as the leaf (.18). */
  doorZ: 0.24,
  doorW: 0.18,
  /** The cabin floor inside: the top of the underframe. */
  floorY: -0.05,
  /** Underside of the roof inside (just under the roof cap). */
  ceilingY: 0.43,
} as const;

/** Livery: white shell, the blue line, the window glass and the dark gangway, used outside and in. */
export const TRAIN_COLORS = {
  shell: "#f4f4ef",
  line: "#2d4f6a",
  frame: "#33403f",
  gangway: "#2f3a3c",
  door: "#779b9f",
  glassDay: "#86b0b8",
  glassNight: "#f4dfb1",
} as const;

/** The three carriages' offsets along the track from the middle one, in map units (HillsCommunity carriageSpacing). */
export const carriageOffset = (i: number, spacing: number) => (i - 1) * spacing;
