import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { buildFigureRig } from "./figureRig";

(globalThis as { self?: unknown }).self ??= globalThis;

function loadAgent(): Promise<{ scene: THREE.Object3D; clip: THREE.AnimationClip }> {
  const buf = readFileSync("public/models/office/agent.glb");
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return new Promise((ok, no) => new GLTFLoader().parse(ab, "", (g) => ok({ scene: g.scene, clip: g.animations[0] }), no));
}
const box = (o: THREE.Object3D) => { o.updateMatrixWorld(true); return new THREE.Box3().setFromObject(o, true); };

describe("agent figure rig", () => {
  it("stands on the floor at full height and sits with its hips at chair height", async () => {
    const { scene, clip } = await loadAgent();
    expect(clip.name).toMatch(/Sit/);
    const rig = buildFigureRig(scene, clip);
    rig.pose(0, 0);
    const stand = box(rig.object);
    expect(stand.min.y).toBeCloseTo(0, 2);
    expect(stand.max.y).toBeGreaterThan(1.6);
    // Standing arms hang by the body, not out in a T.
    expect(stand.max.x - stand.min.x).toBeLessThan(0.8);
    rig.pose(1, 0);
    const sit = box(rig.object);
    expect(sit.max.y).toBeLessThan(1.4);
    expect(rig.sitShift.hipY).toBeGreaterThan(0.45);
    expect(rig.sitShift.hipY).toBeLessThan(0.7);
    // The walk swing moves the legs apart front to back.
    rig.pose(0, 1);
    const stride = box(rig.object);
    expect(stride.max.z - stride.min.z).toBeGreaterThan(stand.max.z - stand.min.z + 0.15);
  });
});
