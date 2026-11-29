import { describe, expect, it } from "vitest";
import { catalog } from "../../catalog";
import { layoutMap } from "../mapLayout";
import { buildScene, FLOOR_H, HQ_STOREY } from "./scene";
import { AGENT_BODY, standingClearHeight } from "./agentBody";
import { FIN_STOREY } from "./financialArchitecture";
import { DOOR_MIN, fitDoor } from "./models";
import { STREET_LIGHT } from "./streetLighting";
import { INTELLIGENCE_HUB } from "./intelligenceHubPlan";
import { PORTFOLIO_SITE } from "./portfolioSitePlan";

/**
 * Khaneil, Nov 29 ("resize all creations in Atlas to match based on the type of object it is", then "keep agents at
 * today's look"): buildings and props against the agent figure, which never changes (1.75 m = AGENT_BODY.standingHeight).
 */
const M = AGENT_BODY.standingHeight / 1.75;
describe("storeys of about 3 m against the agent figure, every tower keeping its height and footprint", () => {
  it("sets the headquarters, Financial District, Intelligence Hub and portfolio site storeys to about 3 m", () => {
    for (const [name, h] of Object.entries({ HQ_STOREY, FIN_STOREY, hub: INTELLIGENCE_HUB.storey, portfolio: PORTFOLIO_SITE.storey })) {
      expect(h / M, name).toBeGreaterThan(2.9); expect(h / M, name).toBeLessThan(3.3);
      expect(h, `${name}: an agent stands under a storey's ceiling with room`).toBeGreaterThan(standingClearHeight * 1.4);
    }
    expect(AGENT_BODY.standingHeight).toBeCloseTo(0.365, 3);
  });
  it("keeps every generic headquarters at its height: fewer, taller storeys", () => {
    for (const g of ["district", "none"] as const) for (const t of buildScene(layoutMap(catalog, [], g)).towers) {
      if (t.customHeight !== undefined) continue;
      expect(t.height / t.floors / M, t.projectId).toBeGreaterThan(2.6); expect(t.height / t.floors / M, t.projectId).toBeLessThan(3.6);
      expect(Math.round(t.height / FLOOR_H), t.projectId).toBeGreaterThan(t.floors);
    }
  });
  it("sizes doors and street lamps to real proportions", () => {
    expect(DOOR_MIN.h / M).toBeCloseTo(2.2, 2); expect(DOOR_MIN.w / M).toBeCloseTo(1.0, 2);
    const d = fitDoor({ p: [0, 0, 0], s: [0.1, 0.1, 0.02] });
    expect(d.s[1]).toBeGreaterThanOrEqual(DOOR_MIN.h); expect(d.s[1]).toBeGreaterThan(standingClearHeight); expect(d.s[0]).toBeGreaterThanOrEqual(DOOR_MIN.w);
    expect(STREET_LIGHT.height / M).toBeGreaterThan(4); expect(STREET_LIGHT.height / M).toBeLessThan(10);
  });
});

import { LAWN_CROWN, LAWN_TREE, laTreeKind, lawnGrowth } from "./laPlanting";
import { avenuePlanting } from "./models";
import { streetLines } from "./streetGraph";
import { distanceToRoad } from "./highway";
import { ROAD_W } from "./roads";
describe("lawn trees about 1.5 times their planted size, never reaching over a street; palms as they were", () => {
  it("grows each lawn tree up to LAWN_TREE, less where its crown would reach the street", () => {
    expect(LAWN_TREE).toBe(1.5); expect(lawnGrowth(0.3, 10)).toBe(1.5); expect(lawnGrowth(0.3, 0)).toBe(1);
    const s = buildScene(layoutMap(catalog, [], "district")), lines = streetLines(s), before = new Map(s.trees.map((t) => [`${t.x},${t.z}`, t]));
    let grown = 0;
    for (const t of avenuePlanting(s)) {
      const was = before.get(`${t.x},${t.z}`); if (!was) continue;
      const k = laTreeKind(t), g = t.s / was.s;
      if (k === "avenue" || k === "fan" || k === "date") { expect(g, "palm").toBeCloseTo(1, 9); continue; }
      if (g > 1.49) grown++;
      const clear = Math.min(...lines.map((l) => distanceToRoad([t.x, t.z], l.map((q) => [q[0], q[2]] as [number, number])))) - ROAD_W / 2;
      if (g > 1 + 1e-9) expect(LAWN_CROWN * t.s, `tree at ${t.x.toFixed(1)},${t.z.toFixed(1)}`).toBeLessThanOrEqual(clear + 1e-6);
    }
    expect(grown).toBeGreaterThan(300);
  });
});
