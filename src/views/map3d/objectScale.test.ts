import { describe, expect, it } from "vitest";
import { catalog } from "../../catalog";
import { layoutMap } from "../mapLayout";
import { buildScene, FLOOR_H, HQ_STOREY } from "./scene";
import { AGENT_BODY, standingClearHeight } from "./agentBody";
import { FIN_STOREY } from "./financialArchitecture";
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
});
