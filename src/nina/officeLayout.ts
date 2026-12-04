// Nina Petrova's private office on the Website Operations Studio floor (Khaneil, 2026-12-04: "make it like a
// corporate office just for her"). The room is one Blender model built in Higgsfield 3D Jutsu by
// assets/nina-office/build_nina_office.py and served as public/models/nina-office/office.glb. Atlas draws
// the five capability stations live on the media wall's screens, so these numbers mirror the script's
// SCREENS (officeLayout.test.ts reads both and fails if they drift). Atlas axes: x right, y up, -z back.

export const NINA_OFFICE = {
  /** Under BASE_URL. */
  model: "models/nina-office/office.glb",
  /** The room's footprint in the model, metres (script W, D). */
  w: 8,
  d: 6,
  /** Screen centres on the media wall, front face of each frame (script SCREENS, WALL_Y). */
  screens: [-2.6, -1.3, 0, 1.3, 2.6].map((x) => ({ x, y: 1.62, z: -2.84 })),
  screen: { w: 1.16, h: 0.68 },
  /** The glass entrance door in the front bay of the glass wall on the right (script DOOR_Y, DOOR_W, DOOR_H). */
  door: { x: 4, z: 1.83, w: 0.88, h: 2.2 },
} as const;

/** The room scaled to fit inside a floor of w by d with a margin, never stretched. */
export const officeScale = (w: number, d: number, margin = 0.6): number => Math.max(0.1, Math.min((w - margin) / NINA_OFFICE.w, (d - margin) / NINA_OFFICE.d));
