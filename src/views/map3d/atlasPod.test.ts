import { describe, expect, it } from "vitest";
import { AGENT_BODY } from "./agentBody";
import { ATLAS_POD } from "./atlasPod";
import { MODELS, SCALE, atlasPodGlass } from "./vehicleModels";

// Outside and inside of the Atlas car together (Khaneil, 2026-12-04: "see them through the car windows"): the glass
// cabin drawn on the map and the agent seated in it read one shape, so the rider always fits and always shows.
describe("Atlas car with a glass cabin", () => {
  const P = ATLAS_POD, parts = MODELS.atlas.parts;

  it("seats a rider who fits under the roof and between the side windows", () => {
    const head = AGENT_BODY.seatedHeight * P.figure, room = (P.roof - P.seatTop) * SCALE;
    expect(head + 0.01).toBeLessThan(room);
    expect(AGENT_BODY.shoulderWidth * P.figure).toBeLessThan(2 * P.halfWidth * SCALE);
    expect(P.seatX).toBeGreaterThan(P.back);
    expect(P.seatX).toBeLessThan(P.front);
  });

  it("puts the rider's head in the window band, so it shows through the glass", () => {
    const headTop = P.seatTop + (AGENT_BODY.seatedHeight * P.figure) / SCALE;
    expect(P.seatTop).toBeGreaterThanOrEqual(P.belt);
    expect(headTop).toBeGreaterThan(P.belt + 0.03);
    expect(headTop).toBeLessThan(P.roof);
  });

  it("glazes the roof and every side of the cabin between the pillars: nothing opaque blocks the window band", () => {
    const glass = atlasPodGlass();
    expect(glass).toHaveLength(5);
    // A glass roof: the map looks down on the cars, so the rider shows from above too.
    const roof = glass[0];
    expect(roof.at[1]).toBeGreaterThanOrEqual(P.roof);
    expect(parts.some((p) => p.at[1] >= P.roof && p.size[0] > 0.05 && p.size[2] > 0.05)).toBe(false);
    for (const g of glass.slice(1)) {
      expect(g.at[1]).toBe(P.belt);
      expect(g.at[1] + g.size[1]).toBeCloseTo(P.roof);
    }
    // Opaque parts in the window band are only the thin corner pillars and the seats below the head.
    const inBand = parts.filter((p) => p.at[1] < P.roof && p.at[1] + p.size[1] > P.belt + 0.03 && p.at[1] >= P.belt);
    for (const p of inBand) expect(Math.min(p.size[0], p.size[2])).toBeLessThanOrEqual(0.008);
  });

  it("keeps everything inside below the rider's shoulders, so the rider shows from every side", () => {
    const shoulder = P.seatTop + (AGENT_BODY.seatedHeight * P.figure * 0.6) / SCALE;
    const inside = parts.filter((p) => p.at[1] >= P.belt && p.at[1] < P.roof && Math.abs(p.at[2]) < P.halfWidth - 0.006 && p.at[0] > P.back + 0.006 && p.at[0] < P.front - 0.001);
    expect(inside.length).toBeGreaterThan(0);
    for (const p of inside) expect(p.at[1] + p.size[1]).toBeLessThan(shoulder);
  });
});
