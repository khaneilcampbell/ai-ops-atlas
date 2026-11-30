import * as THREE from "three";

/**
 * Poses for the office's rigged agent figure (public/models/office/agent.glb), the only character asset in Atlas.
 *
 * What is real and what is a stand-in (brief section 5):
 * - Sitting is skeletal: the figure's own GLTF clip (Chair_Sit_Idle), sampled at its first frame, as the offices use it.
 * - Standing and walking are a temporary procedural fallback on the same skeleton: the legs return to the rest pose and
 *   swing about the hip and knee axes the sit clip itself bends them on, the arms hang lower. There is no walk clip in
 *   the repository; when one arrives, `pose` is the one place to play it instead.
 * - Sitting down and standing up blend bone by bone between the two poses while the hips travel into the seat.
 */
export const RIG_NOTE = "Sitting uses the figure's own skeletal sit clip. Walking is a temporary procedural leg swing on the same skeleton (no walk clip in Atlas yet).";

const LEGS = /(UpLeg|Leg|Foot|ToeBase)$/;
const UPLEG = /UpLeg$/;
const KNEE = /(Left|Right)Leg$/;
const ARM = /(Left|Right)Arm$/;
const FOREARM = /ForeArm$/;

interface BoneRig {
  bone: THREE.Bone;
  stand: THREE.Quaternion;
  sit: THREE.Quaternion;
  /** Local axis the sit clip bends this bone about (hip and knee flexion), for the walk swing. */
  flex: THREE.Vector3 | null;
  side: -1 | 0 | 1;
  kind: "upleg" | "knee" | "other";
}

export interface FigureRig {
  /** Put this in the scene: feet on the floor at the origin, standing hips over it, facing +z. */
  object: THREE.Object3D;
  /** Where the hips move when seated, in the figure's own frame (x right, z forward), and their height then. */
  sitShift: { x: number; z: number; hipY: number };
  standHipY: number;
  /** `gait` (stride phase in radians, walk weight 0..1) drives a real walk clip where the model has one. */
  pose(sit: number, swing: number, gait?: { phase: number; amp: number }): void;
  bones: number;
}

const tmpQ = new THREE.Quaternion(), tmpV = new THREE.Vector3();

/** Bend from rest by `scale` times the clip's own bend about the same axis (scale > 1 bends further). */
function scaled(bind: THREE.Quaternion, sit: THREE.Quaternion, scale: number): THREE.Quaternion {
  const d = bind.clone().invert().multiply(sit);
  if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w);
  const angle = 2 * Math.acos(Math.min(1, d.w));
  if (angle < 1e-4) return bind.clone();
  const axis = new THREE.Vector3(d.x, d.y, d.z).normalize();
  return bind.clone().multiply(new THREE.Quaternion().setFromAxisAngle(axis, angle * scale));
}

/**
 * Builds the rig on an already cloned skinned scene. `clip` is the sit clip. The scene's own scale is kept: the
 * model is already person-sized (1.7 m).
 */
export function buildFigureRig(scene: THREE.Object3D, clip: THREE.AnimationClip | undefined): FigureRig {
  const bones: THREE.Bone[] = [];
  scene.traverse((n) => {
    if ((n as THREE.Bone).isBone) bones.push(n as THREE.Bone);
  });
  const hips = bones.find((b) => /hips/i.test(b.name));
  const bind = bones.map((b) => b.quaternion.clone());
  const hipBind = hips?.position.clone() ?? new THREE.Vector3();
  let sit = bind.map((q) => q.clone());
  let hipSit = hipBind.clone();
  if (clip) {
    const mixer = new THREE.AnimationMixer(scene);
    mixer.clipAction(clip).play();
    mixer.setTime(0);
    sit = bones.map((b) => b.quaternion.clone());
    hipSit = hips?.position.clone() ?? hipBind;
    mixer.stopAllAction();
    mixer.uncacheRoot(scene);
  }
  const rig: BoneRig[] = bones.map((bone, i) => {
    const name = bone.name;
    const side = /Left/.test(name) ? 1 : /Right/.test(name) ? -1 : 0;
    let stand = sit[i].clone();
    if (bone === hips) stand = bind[i].clone();
    else if (LEGS.test(name)) stand = bind[i].clone();
    else if (ARM.test(name)) stand = scaled(bind[i], sit[i], 1.5);
    else if (FOREARM.test(name)) stand = scaled(bind[i], sit[i], 0.3);
    const d = bind[i].clone().invert().multiply(sit[i]);
    const flex = UPLEG.test(name) || KNEE.test(name) ? new THREE.Vector3(d.x, d.y, d.z).normalize().multiplyScalar(d.w < 0 ? -1 : 1) : null;
    return { bone, stand, sit: sit[i], flex, side: side as -1 | 0 | 1, kind: UPLEG.test(name) ? "upleg" : KNEE.test(name) ? "knee" : "other" };
  });

  const holder = new THREE.Group();
  holder.add(scene);
  const apply = (s: number, swing: number) => {
    for (const r of rig) {
      r.bone.quaternion.slerpQuaternions(r.stand, r.sit, s);
      if (r.flex && swing !== 0 && s < 1) {
        const w = 1 - s;
        // Left leg forward on a positive swing, right leg on a negative one; the knee bends on the back swing.
        const legSwing = swing * r.side;
        const a = r.kind === "upleg" ? legSwing * 0.42 * w : Math.max(0, -legSwing) * 0.75 * w + Math.abs(swing) * 0.08 * w;
        r.bone.quaternion.multiply(tmpQ.setFromAxisAngle(r.flex, a));
      }
    }
    if (hips) hips.position.lerpVectors(hipBind, hipSit, s);
  };

  // Ground the standing figure at the origin under its hips, facing +z.
  apply(0, 0);
  scene.position.set(0, 0, 0);
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene, true);
  const standHip = hips ? hips.getWorldPosition(new THREE.Vector3()) : box.getCenter(new THREE.Vector3());
  scene.position.set(-standHip.x, -box.min.y, -standHip.z);
  scene.updateMatrixWorld(true);
  const standHipY = hips ? hips.getWorldPosition(tmpV).y : 0.9;
  apply(1, 0);
  scene.updateMatrixWorld(true);
  const sitHip = hips ? hips.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3();
  apply(0, 0);
  return {
    object: holder,
    sitShift: { x: sitHip.x, z: sitHip.z, hipY: sitHip.y },
    standHipY,
    pose: apply,
    bones: bones.length,
  };
}

/** Advance a stride by the distance walked; returns the swing (-1..1). Shared idea with map3d/walkerFigure stepGait. */
export function stride(phase: number, metres: number, stepLength = 0.7): number {
  return phase + (metres / stepLength) * Math.PI;
}
