/**
 * The Atlas car (Khaneil, 2026-12-04: "make it where I can see them through the car windows"): a pod with a tall glass
 * cabin, so the agent riding in it shows through the windows. One shape read by both sides: the outside (these parts,
 * the glass panes in living.tsx) and the rider seated inside (routinePose.ts carRiderPose). Model units, like the parts.
 */
export const ATLAS_POD = {
  /** Lower body: bottom and top. */
  sill: 0.014,
  belt: 0.054,
  /** Cabin: front and back faces (x), half width (z), roof underside. */
  front: 0.056,
  back: -0.078,
  halfWidth: 0.049,
  roof: 0.142,
  /** Rear bench, where the rider sits: centre x, cushion top. */
  seatX: -0.038,
  seatTop: 0.066,
  /** The rider's figure scale against a walker's (fits seated under the roof, agentBody.ts seatedHeight). */
  figure: 0.5,
  color: "#c9a35a",
  glass: "#a9cdd3",
} as const;
