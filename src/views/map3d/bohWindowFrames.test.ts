import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { frameLines, windowFrames } from "./bohWindowFrames";

// A 2 x 1.4 wall facing +z, its UVs spanning one texture tile (4 bays across, 4 storeys up), like a curtain face.
const wall = () => new THREE.PlaneGeometry(2, 1.4);

describe("Business Operations HQ window frames", () => {
  it("puts a mullion on every bay line and a fin on every floor line inside a wall face", () => {
    const { bays, floors } = frameLines(wall());
    expect(bays).toHaveLength(3);                       // u = 1/4, 1/2, 3/4; the face's own edges sit at corners
    for (const b of bays) { expect(b.b.y - b.a.y).toBeCloseTo(1.4, 6); expect(b.n.z).toBeCloseTo(1, 6); }
    expect(bays.map((b) => b.a.x).sort((a, b) => a - b).map((x) => +x.toFixed(6))).toEqual([-0.5, 0, 0.5]);
    // Each floor line crosses both triangles of the face: two pieces that together span its width.
    const heights = [...new Set(floors.map((f) => +f.a.y.toFixed(6)))].sort((a, b) => a - b);
    expect(heights).toEqual([-0.35, 0, 0.35]);
    for (const h of heights) expect(floors.filter((f) => Math.abs(f.a.y - h) < 1e-6).reduce((s, f) => s + f.a.distanceTo(f.b), 0)).toBeCloseTo(2, 6);
  });

  it("skips roofs, stands the frames off the glass and lets clicks through to it", () => {
    const roof = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    expect(frameLines(roof)).toEqual({ bays: [], floors: [] });
    const [mullions, fins] = windowFrames(wall(), { mullion: new THREE.MeshBasicMaterial(), fin: new THREE.MeshBasicMaterial() });
    expect(mullions.count).toBe(3); expect(fins.count).toBe(6);
    const m = new THREE.Matrix4(), p = new THREE.Vector3();
    mullions.getMatrixAt(0, m); p.setFromMatrixPosition(m);
    expect(p.z).toBeGreaterThan(0);                      // proud of the glass, toward the viewer
    const hits: THREE.Intersection[] = [];
    mullions.raycast(new THREE.Raycaster(), hits);
    expect(hits).toEqual([]);
  });

  it("puts champagne-bronze fins on every other bay line in place of the mullion, standing well proud", () => {
    const mats = { mullion: new THREE.MeshBasicMaterial(), fin: new THREE.MeshBasicMaterial(), blade: new THREE.MeshBasicMaterial() };
    const [mullions, fins, blades] = windowFrames(wall(), mats);
    expect(mullions.count + blades.count).toBe(3);      // every bay line framed once
    expect(blades.count).toBe(1);                         // u = 1/2 (bay 2 of the tile)
    expect(fins.count).toBe(6);
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    blades.getMatrixAt(0, m); m.decompose(p, q, s);
    expect(p.x).toBeCloseTo(0, 6);
    mullions.getMatrixAt(0, m); const sm = new THREE.Vector3(); m.decompose(new THREE.Vector3(), q, sm);
    expect(s.z).toBeGreaterThan(sm.z * 3);                // much deeper than a mullion
  });
});
