import { readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NINA_OFFICE, officeScale } from "./officeLayout";
import { STUDIO_STATIONS } from "./studio";

const SCRIPT = readFileSync("assets/nina-office/build_nina_office.py", "utf8");
const GLB = `public/${NINA_OFFICE.model}`;
const gltf = () => {
  const b = readFileSync(GLB);
  return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString("utf8")) as { nodes: { name: string; translation?: number[]; mesh?: number }[]; meshes: unknown[] };
};

describe("Nina's private office model", () => {
  it("mirrors the Blender script: footprint, screen size and one screen per studio station", () => {
    const [w, d] = /W, D, H = ([\d.]+), ([\d.]+)/.exec(SCRIPT)!.slice(1).map(Number);
    expect([w, d]).toEqual([NINA_OFFICE.w, NINA_OFFICE.d]);
    expect(/SCREEN_W, SCREEN_H = ([\d.]+), ([\d.]+)/.exec(SCRIPT)!.slice(1).map(Number)).toEqual([NINA_OFFICE.screen.w, NINA_OFFICE.screen.h]);
    const xs = [...(/SCREENS = \[(.*)\]/.exec(SCRIPT)![1].matchAll(/\((-?[\d.]+), ([\d.]+)\)/g))].map((m) => [Number(m[1]), Number(m[2])]);
    expect(xs).toEqual(NINA_OFFICE.screens.map((s) => [s.x, s.y]));
    expect(NINA_OFFICE.screens.length).toBe(STUDIO_STATIONS.length);
  });

  it("has its glass entrance on the lobby side, facing the lift, with the way in clear of furniture", () => {
    const [x, w, h] = /DOOR_X, DOOR_W, DOOR_H = (-?[\d.]+), ([\d.]+), ([\d.]+)/.exec(SCRIPT)!.slice(1).map(Number);
    expect([x, w, h]).toEqual([NINA_OFFICE.door.x, NINA_OFFICE.door.w, NINA_OFFICE.door.h]);
    // The front wall is the floor's lobby side (+z in Atlas, -Y in Blender), where the lift lands at x = 0.
    expect(SCRIPT).toMatch(/FRONT_Y = -D \/ 2 \+ 0\.03/);
    expect(NINA_OFFICE.door.z).toBeCloseTo(NINA_OFFICE.d / 2 - 0.03, 5);
    expect(SCRIPT).toMatch(/box\(f"ENV_door_leaf_\{sx\}".*"glass"\)/);
    // Nothing stands in the walk from the doors to the desk: no furniture centre within 1 m of x = 0 in front of y = -1.
    for (const m of SCRIPT.matchAll(/box\("(?:MID|BG)_[^"]*", \((-?[\d.]+), (-?[\d.]+)/g)) {
      const [px, py] = [Number(m[1]), Number(m[2])];
      expect(Math.abs(px) < 1 && py < -1, m[0]).toBe(false);
    }
    expect(/cyl\("MID_meet_top", \((-?[\d.]+)/.exec(SCRIPT)![1]).toBe("-2.5");
  });

  it("the exported model has the screen frames where Atlas draws the live screens", () => {
    const frames = gltf().nodes.filter((n) => n.name.startsWith("SCREEN_")).sort((a, b) => a.name.localeCompare(b.name));
    expect(frames.length).toBe(NINA_OFFICE.screens.length);
    frames.forEach((f, i) => {
      const [x, y, z] = f.translation!;
      expect(x).toBeCloseTo(NINA_OFFICE.screens[i].x, 3);
      expect(y).toBeCloseTo(NINA_OFFICE.screens[i].y, 3);
      // The frame is 4 cm deep; Atlas's screen sits on its front face.
      expect(z + 0.02).toBeCloseTo(NINA_OFFICE.screens[i].z, 3);
    });
  });

  it("stays inside the interior budget: one mesh per material and a small file", () => {
    expect(gltf().meshes.length).toBeLessThanOrEqual(20);
    expect(statSync(GLB).size).toBeLessThan(300_000);
  });

  it("fits inside the floor without stretching", () => {
    expect(officeScale(8.6, 6.6)).toBeCloseTo(1, 5);
    expect(officeScale(16, 6.6)).toBeCloseTo(1, 5);
    expect(officeScale(4.6, 12)).toBeCloseTo(0.5, 5);
  });
});
