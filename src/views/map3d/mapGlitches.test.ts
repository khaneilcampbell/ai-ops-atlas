import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { catalog } from "../../catalog";
import { groupLabelAnchor, layoutMap } from "../mapLayout";
import { buildScene } from "./scene";
import { presentBusinessHq } from "./businessHqPlan";

// Khaneil, Nov 29 ("fix"): glitches seen looking across the Circa plaza toward the station.
describe("map glitch fixes (Nov 29)", () => {
  it("puts every group's name behind one of its drawn buildings, never on an empty lot", () => {
    const layout = layoutMap(catalog, [], "district"), scene = presentBusinessHq(buildScene(layout)), drawn = new Set(scene.towers.map((t) => t.projectId));
    for (const n of layout.neighborhoods) {
      const own = layout.districts.filter((d) => d.group === n.key && drawn.has(d.project.id));
      if (!own.length) continue;
      const at = groupLabelAnchor(n, layout.districts, drawn);
      expect(own.some((d) => at.x >= d.ox && at.x <= d.ox + d.size && Math.abs(at.y - d.oy) < 1e-9), n.key).toBe(true);
    }
    // Business Operations: Benjaire's own tower is inside Business Operations Center now, so its old lot doesn't carry the name.
    const bo = layout.neighborhoods.find((n) => n.key === "d:business-operations")!, gone = layout.districts.find((d) => d.group === bo.key && !drawn.has(d.project.id));
    if (gone) { const at = groupLabelAnchor(bo, layout.districts, drawn); expect(at.x >= gone.ox && at.x <= gone.ox + gone.size && at.y === gone.oy).toBe(false); }
  });
  it("never shows the Circa band's lettering backwards: its front face carries the text, its inner face is plain", () => {
    const src = readFileSync("src/views/map3d/CircaTowers.tsx", "utf8");
    expect(src).toMatch(/emissiveMap:texture,emissiveIntensity:\.85,roughness:\.5,side:THREE\.FrontSide/);
    expect(src).toMatch(/ledBack:new THREE\.MeshStandardMaterial\(\{color:A\.ivory,roughness:\.6,side:THREE\.BackSide\}\)/);
    expect(src).not.toMatch(/emissiveMap:texture[^}]*DoubleSide/);
  });
});
