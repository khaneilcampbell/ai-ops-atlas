import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { buildClipRig, hasClipSet } from "./clipRig";

/** A tiny Mixamo-like skeleton: hips over one leg bone, 1 m hips, plus a skinned box so bounds exist. */
function figure() {
  const hips = new THREE.Bone(); hips.name = "mixamorigHips"; hips.position.set(0, 1, 0);
  const leg = new THREE.Bone(); leg.name = "mixamorigLeftUpLeg"; leg.position.set(0.1, -0.1, 0); hips.add(leg);
  const geo = new THREE.BoxGeometry(0.4, 1.8, 0.3); geo.translate(0, 0.9, 0);
  const n = geo.attributes.position.count;
  geo.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(new Array(n * 4).fill(0), 4));
  geo.setAttribute("skinWeight", new THREE.Float32BufferAttribute(Array.from({ length: n * 4 }, (_, i) => (i % 4 === 0 ? 1 : 0)), 4));
  const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshBasicMaterial());
  const root = new THREE.Group(); root.add(hips, mesh); root.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton([hips, leg]));
  return { root, hips, leg };
}
const q = (deg: number) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (deg * Math.PI) / 180).toArray();
const clips = () => [
  new THREE.AnimationClip("idle", 1, [new THREE.QuaternionKeyframeTrack("mixamorigLeftUpLeg.quaternion", [0, 1], [...q(0), ...q(0)])]),
  new THREE.AnimationClip("walk", 1, [
    new THREE.QuaternionKeyframeTrack("mixamorigLeftUpLeg.quaternion", [0, 0.5, 1], [...q(-30), ...q(30), ...q(-30)]),
    // A walk that drifts forward must stay in place.
    new THREE.VectorKeyframeTrack("mixamorigHips.position", [0, 1], [0, 1, 0, 0, 1, 0.8]),
  ]),
  new THREE.AnimationClip("sit", 1, [
    new THREE.QuaternionKeyframeTrack("mixamorigLeftUpLeg.quaternion", [0, 1], [...q(-90), ...q(-90)]),
    new THREE.VectorKeyframeTrack("mixamorigHips.position", [0, 1], [0, 0.5, -0.2, 0, 0.5, -0.2]),
  ]),
];

describe("clipRig", () => {
  it("needs walk, idle and sit clips", () => {
    expect(hasClipSet(clips())).toBe(true);
    expect(hasClipSet(clips().slice(1))).toBe(false);
  });

  it("stands on the floor, sits with the seated clip's hips and walks in place by stride", () => {
    const { root, hips, leg } = figure();
    const rig = buildClipRig(root, clips());
    expect(rig.standHipY).toBeCloseTo(1, 2);
    expect(rig.sitShift.hipY).toBeCloseTo(0.5, 2);
    expect(rig.sitShift.z).toBeCloseTo(-0.2, 2);
    rig.pose(1, 0);
    expect(new THREE.Euler().setFromQuaternion(leg.quaternion).x).toBeCloseTo(-Math.PI / 2, 2);
    rig.pose(0, 0, { phase: Math.PI, amp: 1 });
    expect(new THREE.Euler().setFromQuaternion(leg.quaternion).x).toBeCloseTo(Math.PI / 6, 2);
    expect(hips.position.z).toBeCloseTo(0, 5);
    rig.pose(0, 0, { phase: Math.PI, amp: 0 });
    expect(new THREE.Euler().setFromQuaternion(leg.quaternion).x).toBeCloseTo(0, 3);
  });
});
